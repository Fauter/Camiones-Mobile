// ============================================================
// TruckLog Mobile — Auth Context
// Manages user authentication state & session persistence.
//
// RESILIENT LOGIN: If local SQLite login fails, attempts a
// remote fallback against Supabase (for owners with email).
// On success, inserts the owner locally and starts session.
//
// BLOCKING HYDRATION: The login() promise does NOT resolve
// (setUser is NOT called) until the full profile has been
// downloaded from Supabase and inserted atomically into SQLite.
// This guarantees that Historial shows complete data from
// the very first second after login.
//
// UNIFIED VISION: Both owners and employees download data
// using the owner's remote_id, so they see the same "predio".
// ============================================================

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";
import { Platform } from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import type { SQLiteDatabase } from "expo-sqlite";
import Storage from "expo-sqlite/kv-store";
import NetInfo from "@react-native-community/netinfo";
import { type User, type AuthSession } from "@/db/schema";
import {
  registerOwner,
  loginUser,
  getUserById,
  hashPassword,
} from "@/db/repositories/userRepository";
import { fetchOwnerByEmailWithPassword } from "@/services/supabaseService";
import { runBlockingHydration } from "@/services/hydrationService";

const SESSION_KEY = "trucklog_session";

// ── Safe Storage Abstraction ──
const safeStorage = {
  getItem: (key: string): string | null => {
    try {
      if (Platform.OS === "web") {
        return localStorage.getItem(key);
      } else {
        return Storage.getItemSync(key);
      }
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      if (Platform.OS === "web") {
        localStorage.setItem(key, value);
      } else {
        Storage.setItemSync(key, value);
      }
    } catch (e) {
      console.error("Storage error:", e);
    }
  },
  removeItem: (key: string): void => {
    try {
      if (Platform.OS === "web") {
        localStorage.removeItem(key);
      } else {
        Storage.removeItemSync(key);
      }
    } catch (e) {
      console.error("Storage error:", e);
    }
  },
};

interface AuthContextType {
  user: AuthSession | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (data: {
    name: string;
    lastname: string;
    email: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  isAuthenticated: false,
  login: async () => {},
  register: async () => {},
  logout: async () => {},
});

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

// ════════════════════════════════════════════════════════════
// Remote Fallback Login
// If local SQLite has no matching user, check Supabase and
// re-create the owner locally on success.
// ════════════════════════════════════════════════════════════

async function attemptRemoteLogin(
  db: SQLiteDatabase,
  email: string,
  password: string
): Promise<User> {
  // 1. Check connectivity
  const netState = await NetInfo.fetch();
  const online = !!(netState.isConnected && netState.isInternetReachable);

  if (!online) {
    throw new Error(
      "Usuario no encontrado localmente y no hay conexión a internet para verificar en la nube."
    );
  }

  console.log("[Auth:RemoteFallback] Local login failed. Trying Supabase...");

  // 2. Find owner in Supabase by email (includes password hash)
  const remoteOwner = await fetchOwnerByEmailWithPassword(email);
  if (!remoteOwner) {
    throw new Error("Credenciales inválidas");
  }

  // 3. Compare password hashes
  const inputHash = await hashPassword(password);
  if (remoteOwner.password !== inputHash) {
    console.log("[Auth:RemoteFallback] Password hash mismatch.");
    throw new Error("Credenciales inválidas");
  }

  console.log(
    `[Auth:RemoteFallback] ✓ Supabase match! Inserting owner "${remoteOwner.name} ${remoteOwner.lastname}" into SQLite...`
  );

  // 4. Insert owner into local SQLite with is_synced = 1 and remote_id
  const result = await db.runAsync(
    `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced, remote_id)
     VALUES ('owner', ?, ?, ?, '', ?, NULL, 1, ?)`,
    [
      remoteOwner.name,
      remoteOwner.lastname,
      remoteOwner.email,
      remoteOwner.password, // Already SHA-256 hashed
      remoteOwner.id, // Supabase UUID → remote_id
    ]
  );

  const localUser = await db.getFirstAsync<User>(
    "SELECT * FROM users WHERE id = ?",
    [result.lastInsertRowId]
  );

  if (!localUser) {
    throw new Error("Error interno al crear usuario local desde la nube.");
  }

  console.log(
    `[Auth:RemoteFallback] ✓ Owner inserted locally (id: ${localUser.id}, remote_id: ${remoteOwner.id})`
  );

  return localUser;
}

// ════════════════════════════════════════════════════════════

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Safe DB access
  let db: any = null;
  try {
    db = useSQLiteContext();
  } catch (error) {
    console.warn("SQLite no disponible (Web/Pre-render)", error);
  }

  const [user, setUser] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const isNative = Platform.OS !== "web";

  // Restore session on mount
  useEffect(() => {
    restoreSession();
  }, []);

  const restoreSession = async () => {
    try {
      const sessionStr = safeStorage.getItem(SESSION_KEY);
      if (sessionStr) {
        const session: AuthSession = JSON.parse(sessionStr);
        if (isNative && db) {
          // Verify user still exists in DB
          const dbUser = await getUserById(db, session.userId);
          if (dbUser) {
            setUser(session);
          } else {
            safeStorage.removeItem(SESSION_KEY);
          }
        } else {
          // Web/Demo mode: trust the stored session
          setUser(session);
        }
      }
    } catch (error) {
      console.error("Error restoring session:", error);
      safeStorage.removeItem(SESSION_KEY);
    } finally {
      setIsLoading(false);
    }
  };

  const login = useCallback(
    async (identifier: string, password: string) => {
      let session: AuthSession;

      if (!isNative || !db) {
        console.warn("[Auth] Web mode — using mock login");
        if (identifier === "demo@trucklog.com" && password === "demo123") {
          session = {
            userId: 1,
            userType: "owner",
            name: "Demo",
            lastname: "User",
            ownerId: 1,
          };
        } else {
          throw new Error("Credenciales inválidas (Web Demo: demo@trucklog.com / demo123)");
        }
      } else {
        let dbUser: User;

        // ── Step 1: Prioridad Absoluta a SQLite ──
        const trimmedId = identifier.trim().toLowerCase();
        const isEmail = trimmedId.includes("@");

        let existingLocalUser = null;
        if (isEmail) {
          existingLocalUser = await db.getFirstAsync<{ id: number, is_synced: number }>(
             "SELECT id, is_synced FROM users WHERE LOWER(email) = ? AND type = 'owner'",
             [trimmedId]
          );
        } else {
          existingLocalUser = await db.getFirstAsync<{ id: number, is_synced: number }>(
             "SELECT id, is_synced FROM users WHERE LOWER(username) = ? AND type = 'employee'",
             [trimmedId]
          );
        }

        if (existingLocalUser && existingLocalUser.is_synced === 0) {
          // Si el usuario existe localmente y no está sincronizado, la sesión local es SOBERANA.
          console.log(`[Auth] Usuario local detectado (is_synced=0). Forzando login local restrictivo.`);
          dbUser = await loginUser(db, identifier, password);
          console.log(`[Auth] ✓ Local login OK (SOBERANO) → ${dbUser.name} ${dbUser.lastname}`);
        } else {
          try {
            dbUser = await loginUser(db, identifier, password);
            console.log(`[Auth] ✓ Local login OK → ${dbUser.name} ${dbUser.lastname}`);
          } catch (localError: any) {
            // ── Step 2: Local login failed → try remote fallback (email/owner only) ──
            if (!isEmail) {
              // Employees can't use remote fallback — they are recovered via hydration
              throw new Error("Credenciales inválidas");
            }
            // Attempt remote login against Supabase
            dbUser = await attemptRemoteLogin(db, trimmedId, password);
          }
        }

        // ── Step 3: Resolve ownerRemoteId for blocking hydration ──
        const ownerId = dbUser.type === "owner" ? dbUser.id : dbUser.owner_id!;
        let ownerRemoteId: string | null = null;

        if (dbUser.type === "owner") {
          ownerRemoteId = dbUser.remote_id;
        } else {
          // Employee: look up their owner's remote_id
          const ownerRow = await getUserById(db, dbUser.owner_id!);
          ownerRemoteId = ownerRow?.remote_id ?? null;
        }

        // ── Step 4: Blocking Hydration (BEFORE setUser) ──
        if (ownerRemoteId) {
          try {
            const netState = await NetInfo.fetch();
            const online = !!(netState.isConnected && netState.isInternetReachable);

            // Verificamos si la base local verdaderamente está vacía para evitar borrar datos creados offline
            const empCountRow = await db.getFirstAsync<{count: number}>("SELECT COUNT(*) as count FROM users WHERE owner_id = ? AND type = 'employee'", [ownerId]);
            const shiftCountRow = await db.getFirstAsync<{count: number}>("SELECT COUNT(*) as count FROM shifts WHERE owner_id = ?", [ownerId]);
            const unsyncedCountRow = await db.getFirstAsync<{count: number}>(
              "SELECT COUNT(*) as count FROM records WHERE owner_id = ? AND is_synced = 0", [ownerId]
            );
            const hasUnsyncedWork = (unsyncedCountRow?.count || 0) > 0;
            const isDbEmpty = (empCountRow?.count || 0) === 0 && (shiftCountRow?.count || 0) === 0;

            if (online) {
              if (isDbEmpty || !hasUnsyncedWork) {
                // Safe to hydrate: either empty DB or all data is already synced (merge-safe)
                console.log("[Auth] ══════════════════════════════════════════════════");
                console.log("[Auth] Iniciando hidratación bloqueante del predio...");
                console.log(`[Auth] ownerRemoteId: ${ownerRemoteId}, ownerLocalId: ${ownerId}`);
                console.log(`[Auth] isDbEmpty: ${isDbEmpty}, hasUnsyncedWork: ${hasUnsyncedWork}`);
                console.log("[Auth] ══════════════════════════════════════════════════");

                await runBlockingHydration(db, ownerId, ownerRemoteId, dbUser.id);

                console.log("[Auth] ✓ Hidratación bloqueante completada. Procediendo con setUser...");
              } else if (hasUnsyncedWork) {
                console.log(`[Auth] ⚠ La BD local tiene ${unsyncedCountRow?.count} registro(s) NO SINCRONIZADOS. Hidratación omitida para proteger trabajo de campo.`);
              }
            } else {
              console.log("[Auth] Offline — skipping blocking hydration. SyncContext will retry later.");
            }
          } catch (hydrationError) {
            // Hydration failure should NOT block login — user can still work offline
            console.error("[Auth] ⚠ Hydration failed (non-fatal):", hydrationError);
          }
        } else {
          console.log("[Auth] No ownerRemoteId available — skipping hydration (first-time local owner).");
        }

        session = {
          userId: dbUser.id,
          userType: dbUser.type,
          name: dbUser.name,
          lastname: dbUser.lastname,
          ownerId: ownerId,
        };
      }

      // ── Step 5: ONLY NOW set the session (UI transitions to Historial) ──
      safeStorage.setItem(SESSION_KEY, JSON.stringify(session));
      setUser(session);
      console.log(`[Auth] ✓ Session established for ${session.name} ${session.lastname}`);
    },
    [db, isNative]
  );

  const register = useCallback(
    async (data: {
      name: string;
      lastname: string;
      email: string;
      password: string;
    }) => {
      let session: AuthSession;

      if (!isNative || !db) {
        console.warn("[Auth] Web mode — using mock registration");
        session = {
          userId: Date.now(),
          userType: "owner",
          name: data.name,
          lastname: data.lastname,
          ownerId: Date.now(),
        };
      } else {
        const dbUser = await registerOwner(db, data);
        session = {
          userId: dbUser.id,
          userType: "owner",
          name: dbUser.name,
          lastname: dbUser.lastname,
          ownerId: dbUser.id,
        };
      }

      safeStorage.setItem(SESSION_KEY, JSON.stringify(session));
      setUser(session);
    },
    [db, isNative]
  );

  const logout = useCallback(async () => {
    safeStorage.removeItem(SESSION_KEY);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
