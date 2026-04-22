// ============================================================
// TruckLog Mobile — Sync Engine (Integral)
// Phase 1: Email sweep — send pending shift reports via Brevo
// Phase 2: Cloud sweep — mirror data to Supabase (hierarchical)
// Phase 3: Initial Pull — recover employees on fresh devices
//
// All sync operations are silent, non-blocking, and crash-safe.
//
// DEBUG MODE: Aggressive logging for sync troubleshooting.
// ============================================================

import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
} from "react";
import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { useSQLiteContext } from "expo-sqlite";
import { useAuth } from "@/contexts/AuthContext";

// ── Repositories ──
import {
  getPendingSendShifts,
  getRecordsByShift,
  markShiftSent,
  getUnsyncedClosedShifts,
  markShiftSynced,
} from "@/db/repositories/shiftRepository";
import {
  getUnsyncedRecords,
  markRecordSynced,
} from "@/db/repositories/recordRepository";
import {
  getUnsyncedUsers,
  markUserSynced,
  getUserById,
  getEmployeeCount,
} from "@/db/repositories/userRepository";

// ── Services ──
import { sendShiftReport } from "@/services/emailService";
import {
  pushUser,
  pushShift,
  pushRecord,
  fetchOwnerByEmail,
  fetchEmployeesByOwner,
  testSupabaseConnection,
} from "@/services/supabaseService";

import type { Shift } from "@/db/schema";

// ── Constants ──
const CLOUD_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// ── Context Type ──
interface SyncContextType {
  /** true when the sync engine is actively processing */
  isSyncing: boolean;
  /** Number of items synced in the last sweep */
  lastSyncCount: number;
  /** true if device is online */
  isOnline: boolean;
  /** Manually trigger a full sync sweep */
  syncNow: () => Promise<void>;
}

const SyncContext = createContext<SyncContextType>({
  isSyncing: false,
  lastSyncCount: 0,
  isOnline: false,
  syncNow: async () => {},
});

export function useSync() {
  return useContext(SyncContext);
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncCount, setLastSyncCount] = useState(0);
  const [isOnline, setIsOnline] = useState(false);
  const wasOfflineRef = useRef(true);
  const syncLockRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isOnlineRef = useRef(false);
  const pullAttemptedRef = useRef(false);

  // Keep ref in sync with state (for interval callbacks)
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  // Reset pull flag when user changes
  useEffect(() => {
    pullAttemptedRef.current = false;
  }, [user?.userId]);

  // ════════════════════════════════════════════════════════
  // IMPERATIVE CONNECTIVITY CHECK
  // ════════════════════════════════════════════════════════

  const checkConnectivity = useCallback(async (): Promise<boolean> => {
    try {
      const state = await NetInfo.fetch();
      const online = !!(state.isConnected && state.isInternetReachable);
      console.log(
        `[SyncEngine:DEBUG] Connectivity check → isConnected: ${state.isConnected}, isInternetReachable: ${state.isInternetReachable}, result: ${online}`
      );
      // Update state/ref if stale
      setIsOnline(online);
      isOnlineRef.current = online;
      return online;
    } catch (error) {
      console.error("[SyncEngine:DEBUG] Connectivity check error:", error);
      return false;
    }
  }, []);

  // ════════════════════════════════════════════════════════
  // PHASE 1: Email Sweep (existing functionality)
  // Sends pending_send shift reports via Brevo.
  // ════════════════════════════════════════════════════════

  const sweepPendingEmails = useCallback(async (): Promise<number> => {
    if (!user) return 0;
    let sentCount = 0;

    try {
      const pendingShifts = await getPendingSendShifts(db, user.ownerId);
      if (pendingShifts.length === 0) {
        console.log("[SyncEngine:Email] No pending shifts to email.");
        return 0;
      }

      console.log(
        `[SyncEngine:Email] Sweeping ${pendingShifts.length} pending shift(s)...`
      );

      for (const shift of pendingShifts) {
        try {
          const records = await getRecordsByShift(db, shift.id);
          // Silent mode: no sharing fallback in background
          const result = await sendShiftReport(db, shift, records, user.ownerId, false);

          if (result.emailSent) {
            await markShiftSent(db, shift.id);
            sentCount++;
            console.log(
              `[SyncEngine:Email] ✓ Sent shift #${shift.id} (${records.length} records)`
            );
          } else {
            console.log(
              `[SyncEngine:Email] ✗ Shift #${shift.id} email failed, will retry: ${result.message}`
            );
          }
        } catch (error) {
          console.error(
            `[SyncEngine:Email] Error processing shift #${shift.id}:`,
            error
          );
          // Continue to next shift — don't break the sweep
        }
      }
    } catch (error) {
      console.error("[SyncEngine:Email] Sweep error:", error);
    }

    if (sentCount > 0) {
      console.log(
        `[SyncEngine:Email] Sweep done: ${sentCount} shift(s) emailed.`
      );
    }
    return sentCount;
  }, [db, user]);

  // ════════════════════════════════════════════════════════
  // PHASE 2: Cloud Sweep (hierarchical Supabase mirroring)
  // Strict order: 1° Owner → 2° Employees → 3° Shifts → 4° Records
  // ════════════════════════════════════════════════════════

  const sweepCloud = useCallback(async (): Promise<number> => {
    if (!user) {
      console.log("[SyncEngine:Cloud] No user session. Skipping.");
      return 0;
    }

    // ── Imperative connectivity check ──
    const online = await checkConnectivity();
    if (!online) {
      console.log("[SyncEngine:Cloud] Device is OFFLINE. Skipping cloud sweep.");
      return 0;
    }

    let cloudCount = 0;

    try {
      // ── Quick connection test on first run ──
      const connected = await testSupabaseConnection();
      if (!connected) {
        console.error("[SyncEngine:Cloud] ✗ Supabase connection test FAILED. Check URL/Key.");
        return 0;
      }
      console.log("[SyncEngine:Cloud] ✓ Supabase connection test PASSED.");

      // ── Phase 2a: Sync Users (owners first, then employees) ──
      const unsyncedUsers = await getUnsyncedUsers(db, user.ownerId);
      console.log(
        `[SyncEngine:Cloud] ── USERS ── Found ${unsyncedUsers.length} unsynced user(s) for ownerId=${user.ownerId}`
      );

      for (const u of unsyncedUsers) {
        try {
          console.log(
            `[SyncEngine:Cloud] Processing user #${u.id}: "${u.name} ${u.lastname}" (type: ${u.type}, is_synced: ${u.is_synced}, remote_id: ${u.remote_id})`
          );

          // Idempotency: if remote_id already exists, just mark synced
          if (u.remote_id) {
            console.log(`[SyncEngine:Cloud] User #${u.id} already has remote_id=${u.remote_id}. Marking synced.`);
            await markUserSynced(db, u.id, u.remote_id);
            cloudCount++;
            continue;
          }

          // Resolve owner_remote_id for employees
          let ownerRemoteId: string | null = null;
          if (u.type === "employee" && u.owner_id) {
            const owner = await getUserById(db, u.owner_id);
            ownerRemoteId = owner?.remote_id ?? null;
            if (!ownerRemoteId) {
              console.log(
                `[SyncEngine:Cloud] ⏭ Skipping employee #${u.id} — owner #${u.owner_id} not synced yet (no remote_id).`
              );
              continue;
            }
            console.log(
              `[SyncEngine:Cloud] Employee #${u.id} → owner_remote_id: ${ownerRemoteId}`
            );
          } else if (u.type === "owner") {
            console.log(
              `[SyncEngine:Cloud] Owner #${u.id} → will push with owner_remote_id: null`
            );
          }

          const remoteId = await pushUser(u, ownerRemoteId);
          if (remoteId) {
            await markUserSynced(db, u.id, remoteId);
            cloudCount++;
            console.log(`[SyncEngine:Cloud] ✓ User #${u.id} synced → ${remoteId}`);
          } else {
            console.warn(`[SyncEngine:Cloud] ✗ User #${u.id} push returned null.`);
          }
        } catch (error) {
          console.error(`[SyncEngine:Cloud] Error syncing user #${u.id}:`, error);
        }
      }

      // ── Phase 2b: Sync Closed Shifts ──
      const unsyncedShifts = await getUnsyncedClosedShifts(db, user.ownerId);
      console.log(
        `[SyncEngine:Cloud] ── SHIFTS ── Found ${unsyncedShifts.length} unsynced closed shift(s)`
      );

      for (const s of unsyncedShifts) {
        try {
          if (s.remote_id) {
            console.log(`[SyncEngine:Cloud] Shift #${s.id} already has remote_id. Marking synced.`);
            await markShiftSynced(db, s.id, s.remote_id);
            cloudCount++;
            continue;
          }

          // Look up operator and owner remote_ids
          const operator = await getUserById(db, s.operator_id);
          const owner = await getUserById(db, user.ownerId);

          console.log(
            `[SyncEngine:Cloud] Shift #${s.id} → operator_remote_id: ${operator?.remote_id}, owner_remote_id: ${owner?.remote_id}`
          );

          const remoteId = await pushShift(
            s,
            operator?.remote_id ?? null,
            owner?.remote_id ?? null
          );
          if (remoteId) {
            await markShiftSynced(db, s.id, remoteId);
            cloudCount++;
            console.log(`[SyncEngine:Cloud] ✓ Shift #${s.id} synced → ${remoteId}`);
          } else {
            console.warn(`[SyncEngine:Cloud] ✗ Shift #${s.id} push returned null.`);
          }
        } catch (error) {
          console.error(`[SyncEngine:Cloud] Error syncing shift #${s.id}:`, error);
        }
      }

      // ── Phase 2c: Sync Records (only those with synced parent shifts) ──
      const unsyncedRecords = await getUnsyncedRecords(db, user.ownerId);
      console.log(
        `[SyncEngine:Cloud] ── RECORDS ── Found ${unsyncedRecords.length} unsynced record(s) (with synced shift parents)`
      );

      for (const r of unsyncedRecords) {
        try {
          if (r.remote_id) {
            await markRecordSynced(db, r.id, r.remote_id);
            cloudCount++;
            continue;
          }

          // Look up shift remote_id
          let shiftRemoteId: string | null = null;
          if (r.shift_id) {
            const shiftRow = await db.getFirstAsync<Shift>(
              "SELECT remote_id FROM shifts WHERE id = ?",
              [r.shift_id]
            );
            shiftRemoteId = shiftRow?.remote_id ?? null;
          }

          const remoteId = await pushRecord(r, shiftRemoteId);
          if (remoteId) {
            await markRecordSynced(db, r.id, remoteId);
            cloudCount++;
          }
        } catch (error) {
          console.error(`[SyncEngine:Cloud] Error syncing record #${r.id}:`, error);
        }
      }
    } catch (error) {
      console.error("[SyncEngine:Cloud] Sweep error:", error);
    }

    console.log(
      `[SyncEngine:Cloud] ══ Sweep complete: ${cloudCount} item(s) synced to Supabase ══`
    );
    return cloudCount;
  }, [db, user, checkConnectivity]);

  // ════════════════════════════════════════════════════════
  // PHASE 3: Initial Pull (one-time recovery for fresh devices)
  // If an owner logs in and has 0 local employees, attempt
  // to pull from Supabase using their email as the key.
  // ════════════════════════════════════════════════════════

  const attemptInitialPull = useCallback(async () => {
    if (!user || pullAttemptedRef.current) return;
    pullAttemptedRef.current = true;

    try {
      // Only owners trigger a pull
      if (user.userType !== "owner") return;

      // Check if local employees exist
      const empCount = await getEmployeeCount(db, user.ownerId);
      if (empCount > 0) return; // Already has employees, skip

      // Look up the owner in Supabase by their email
      const ownerRow = await getUserById(db, user.ownerId);
      if (!ownerRow || !ownerRow.email) return;

      console.log("[SyncEngine:Pull] Fresh device detected. Attempting employee recovery...");

      const remoteOwner = await fetchOwnerByEmail(ownerRow.email);
      if (!remoteOwner) {
        console.log("[SyncEngine:Pull] Owner not found in Supabase. Nothing to pull.");
        return;
      }

      // Save owner's remote_id locally if not set
      if (!ownerRow.remote_id) {
        await markUserSynced(db, ownerRow.id, remoteOwner.id);
      }

      // Pull employees
      const remoteEmployees = await fetchEmployeesByOwner(remoteOwner.id);
      if (remoteEmployees.length === 0) {
        console.log("[SyncEngine:Pull] No employees found in Supabase.");
        return;
      }

      let insertedCount = 0;
      for (const emp of remoteEmployees) {
        try {
          // Check if this employee username already exists locally
          const existing = await db.getFirstAsync<{ id: number }>(
            "SELECT id FROM users WHERE LOWER(username) = ? AND owner_id = ?",
            [emp.username.toLowerCase(), user.ownerId]
          );
          if (existing) continue; // Already exists locally

          // Insert employee into local SQLite
          const result = await db.runAsync(
            `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced, remote_id)
             VALUES ('employee', ?, ?, '', ?, ?, ?, 1, ?)`,
            [
              emp.name,
              emp.lastname,
              emp.username,
              emp.password, // Already hashed
              user.ownerId,
              emp.id, // Supabase UUID as remote_id
            ]
          );

          if (result.lastInsertRowId) insertedCount++;
        } catch (error) {
          console.error(`[SyncEngine:Pull] Error inserting employee "${emp.username}":`, error);
        }
      }

      if (insertedCount > 0) {
        console.log(
          `[SyncEngine:Pull] ✓ Recovered ${insertedCount} employee(s) from Supabase.`
        );
      }
    } catch (error) {
      console.error("[SyncEngine:Pull] Error:", error);
    }
  }, [db, user]);

  // ════════════════════════════════════════════════════════
  // ORCHESTRATOR: Full Sweep
  // ════════════════════════════════════════════════════════

  const fullSweep = useCallback(async () => {
    if (!user) {
      console.log("[SyncEngine] fullSweep: No user session. Aborting.");
      return;
    }
    if (syncLockRef.current) {
      console.log("[SyncEngine] fullSweep: Lock is held. Skipping (another sweep in progress).");
      return;
    }
    syncLockRef.current = true;
    setIsSyncing(true);

    console.log("[SyncEngine] ══════════════════════════════════════════");
    console.log("[SyncEngine] FULL SWEEP START");
    console.log(`[SyncEngine] User: ${user.name} ${user.lastname} (ownerId: ${user.ownerId})`);
    console.log("[SyncEngine] ══════════════════════════════════════════");

    let totalCount = 0;
    try {
      // Imperative connectivity check
      const online = await checkConnectivity();
      console.log(`[SyncEngine] Internet status: ${online ? "ONLINE ✓" : "OFFLINE ✗"}`);

      // Initial pull (runs only once per session)
      if (online) {
        await attemptInitialPull();
      }

      // Email sweep (needs internet)
      if (online) {
        const emailCount = await sweepPendingEmails();
        totalCount += emailCount;
      }

      // Cloud sweep (has its own connectivity check internally)
      const cloudCount = await sweepCloud();
      totalCount += cloudCount;
    } catch (error) {
      console.error("[SyncEngine] Full sweep error:", error);
    } finally {
      console.log(`[SyncEngine] FULL SWEEP DONE — ${totalCount} total item(s) processed.`);
      setLastSyncCount(totalCount);
      setIsSyncing(false);
      syncLockRef.current = false;
    }
  }, [user, sweepPendingEmails, sweepCloud, attemptInitialPull, checkConnectivity]);

  // ── NetInfo listener: detect offline → online transitions ──
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const currentlyOnline = !!(
        state.isConnected && state.isInternetReachable
      );
      setIsOnline(currentlyOnline);
      isOnlineRef.current = currentlyOnline;

      console.log(
        `[SyncEngine:NetInfo] Status change → online: ${currentlyOnline}, wasOffline: ${wasOfflineRef.current}`
      );

      // Trigger full sweep on offline → online transition
      if (currentlyOnline && wasOfflineRef.current && user) {
        console.log(
          "[SyncEngine] 🔄 Online detected (was offline). Starting full sweep..."
        );
        fullSweep();
      }

      wasOfflineRef.current = !currentlyOnline;
    });

    return () => unsubscribe();
  }, [user, fullSweep]);

  // ── Periodic cloud sync (every 5 minutes) ──
  useEffect(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (user) {
      intervalRef.current = setInterval(() => {
        if (isOnlineRef.current && !syncLockRef.current) {
          console.log("[SyncEngine] ⏰ Periodic cloud sweep...");
          sweepCloud().catch(() => {});
        }
      }, CLOUD_SYNC_INTERVAL_MS);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [user, sweepCloud]);

  // ── Initial sweep on mount (UNCONDITIONAL — fixes stale ref bug) ──
  useEffect(() => {
    if (user) {
      console.log(
        "[SyncEngine] 🚀 Initial mount sweep scheduled (3s delay)..."
      );
      const timer = setTimeout(() => {
        console.log("[SyncEngine] 🚀 Initial mount sweep FIRING NOW.");
        fullSweep();
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // Note: fullSweep intentionally excluded to avoid re-triggering on every callback refresh

  // ── Public sync trigger ──
  const syncNow = useCallback(async () => {
    console.log("[SyncEngine] syncNow() called manually.");
    await fullSweep();
  }, [fullSweep]);

  return (
    <SyncContext.Provider
      value={{ isSyncing, lastSyncCount, isOnline, syncNow }}
    >
      {children}
    </SyncContext.Provider>
  );
}
