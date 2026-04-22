// ============================================================
// TruckLog Mobile — Auth Context
// Manages user authentication state & session persistence.
// On owner login, triggers a background Pull from Supabase
// to recover employees on fresh/reinstalled devices.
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
import { type User, type AuthSession } from "@/db/schema";
import {
  registerOwner,
  loginUser,
  getUserById,
  getEmployeeCount,
  markUserSynced,
} from "@/db/repositories/userRepository";
import {
  fetchOwnerByEmail,
  fetchEmployeesByOwner,
} from "@/services/supabaseService";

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
// Background Pull: Recover employees from Supabase on login
// Runs silently — never blocks or alerts the user.
// ════════════════════════════════════════════════════════════

async function attemptOwnerPull(db: SQLiteDatabase, owner: User): Promise<void> {
  try {
    // Only pull for owners with an email
    if (owner.type !== "owner" || !owner.email) return;

    // Check if local employees already exist
    const empCount = await getEmployeeCount(db, owner.id);
    if (empCount > 0) return; // Already has employees, skip

    console.log("[AuthContext:Pull] No local employees found. Attempting Supabase recovery...");

    // Find owner in Supabase by email
    const remoteOwner = await fetchOwnerByEmail(owner.email);
    if (!remoteOwner) {
      console.log("[AuthContext:Pull] Owner not found in Supabase. Skipping pull.");
      return;
    }

    // Save owner's remote_id locally if not set
    if (!owner.remote_id) {
      await markUserSynced(db, owner.id, remoteOwner.id);
    }

    // Pull employees from Supabase
    const remoteEmployees = await fetchEmployeesByOwner(remoteOwner.id);
    if (remoteEmployees.length === 0) {
      console.log("[AuthContext:Pull] No employees found in Supabase.");
      return;
    }

    let insertedCount = 0;
    for (const emp of remoteEmployees) {
      try {
        // Skip if username already exists locally (dedup)
        const existing = await db.getFirstAsync<{ id: number }>(
          "SELECT id FROM users WHERE LOWER(username) = ? AND owner_id = ?",
          [emp.username.toLowerCase(), owner.id]
        );
        if (existing) continue;

        // Insert with is_synced = 1 and remote_id to prevent re-upload
        const result = await db.runAsync(
          `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced, remote_id)
           VALUES ('employee', ?, ?, '', ?, ?, ?, 1, ?)`,
          [
            emp.name,
            emp.lastname,
            emp.username,
            emp.password, // Already SHA-256 hashed
            owner.id,
            emp.id, // Supabase UUID → remote_id
          ]
        );

        if (result.lastInsertRowId) insertedCount++;
      } catch (error) {
        console.error(`[AuthContext:Pull] Error inserting employee "${emp.username}":`, error);
      }
    }

    if (insertedCount > 0) {
      console.log(
        `[AuthContext:Pull] ✓ Recovered ${insertedCount} employee(s) from Supabase.`
      );
    }
  } catch (error) {
    console.error("[AuthContext:Pull] Error:", error);
    // Silently fail — never block the login flow
  }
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

            // Fire background pull for owners on session restore
            if (dbUser.type === "owner") {
              attemptOwnerPull(db, dbUser).catch(() => {});
            }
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
        const dbUser = await loginUser(db, identifier, password);
        session = {
          userId: dbUser.id,
          userType: dbUser.type,
          name: dbUser.name,
          lastname: dbUser.lastname,
          ownerId: dbUser.type === "owner" ? dbUser.id : dbUser.owner_id!,
        };

        // Fire background pull for owners (non-blocking, fire-and-forget)
        if (dbUser.type === "owner") {
          attemptOwnerPull(db, dbUser).catch(() => {});
        }
      }

      safeStorage.setItem(SESSION_KEY, JSON.stringify(session));
      setUser(session);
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
