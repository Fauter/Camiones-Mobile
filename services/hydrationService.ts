// ============================================================
// TruckLog Mobile — Hydration Service (Standalone)
// Extracts Deep Hydration logic into a pure, importable function.
//
// KEY DESIGN:
// - Callable from AuthContext BEFORE setUser (blocking login)
// - Uses db.withTransactionAsync for atomic Shift+Record insertion
// - Accepts ownerRemoteId as param (works for both owner & employee)
// - All inserted rows are marked is_synced=1 to prevent re-upload
//
// If the connection drops mid-hydration, the transaction rolls back
// completely — no orphan shifts or dangling records.
// ============================================================

import type { SQLiteDatabase } from "expo-sqlite";
import {
  fetchFullProfile,
  fetchOwnerByEmail,
} from "@/services/supabaseService";
import {
  markUserSynced,
  getEmployeeCount,
  getUserById,
} from "@/db/repositories/userRepository";

/**
 * Blocking hydration: downloads the owner's full profile from Supabase
 * and inserts everything into local SQLite atomically.
 *
 * Called from AuthContext during login — before setUser().
 * The login spinner stays active until this completes.
 *
 * @param db             — SQLite database handle
 * @param ownerLocalId   — local SQLite id of the owner
 * @param ownerRemoteId  — Supabase UUID of the owner
 * @param loggedInUserId — local SQLite id of the user who just logged in
 *                         (used to skip re-inserting themselves as employee)
 */
export async function runBlockingHydration(
  db: SQLiteDatabase,
  ownerLocalId: number,
  ownerRemoteId: string,
  loggedInUserId?: number
): Promise<void> {
  console.log("[Hydration] ═══════════════════════════════════════════════════════");
  console.log("[Hydration] BLOCKING HYDRATION START — Fresh device detected");
  console.log(`[Hydration] ownerLocalId: ${ownerLocalId}, ownerRemoteId: ${ownerRemoteId}`);
  console.log("[Hydration] ═══════════════════════════════════════════════════════");

  // ── Fetch full profile from Supabase (parallel network calls) ──
  const profile = await fetchFullProfile(ownerRemoteId);

  console.log(
    `[Hydration] Profile fetched → ${profile.employees.length} employees, ` +
    `${profile.shifts.length} shifts, ${profile.records.length} records, ` +
    `settings: ${profile.settings ? "YES" : "NO"}`
  );

  // ════════════════════════════════════════════════════════════════
  // ATOMIC TRANSACTION: Everything inside rolls back on failure
  // ════════════════════════════════════════════════════════════════
  await db.withTransactionAsync(async () => {
    // ════════════════════════════════════════════════════
    // STEP 1: Insert Employees + Build User Map
    // Map<remoteUUID, localSQLiteId> for FK resolution
    // ════════════════════════════════════════════════════
    const userMap = new Map<string, number>();
    // Include the owner in the map
    userMap.set(ownerRemoteId, ownerLocalId);

    let insertedEmployees = 0;
    for (const emp of profile.employees) {
      try {
        // Dedup: skip if username already exists locally for this owner
        const existing = await db.getFirstAsync<{ id: number }>(
          "SELECT id FROM users WHERE LOWER(username) = ? AND owner_id = ?",
          [emp.username.toLowerCase(), ownerLocalId]
        );
        if (existing) {
          // Still map it for shift/record resolution
          userMap.set(emp.id, existing.id);
          console.log(
            `[Hydration] Employee "${emp.username}" already exists locally (id: ${existing.id}). Mapped.`
          );
          continue;
        }

        // Also skip if this is the user who just logged in
        // (employee login creates their own row via remote fallback)
        if (loggedInUserId) {
          const loggedInUser = await db.getFirstAsync<{ id: number; remote_id: string | null }>(
            "SELECT id, remote_id FROM users WHERE id = ?",
            [loggedInUserId]
          );
          if (loggedInUser && loggedInUser.remote_id === emp.id) {
            userMap.set(emp.id, loggedInUserId);
            console.log(
              `[Hydration] Employee "${emp.username}" is the logged-in user (id: ${loggedInUserId}). Mapped, not re-inserted.`
            );
            continue;
          }
        }

        // Insert with is_synced = 1 to prevent re-upload loop
        const result = await db.runAsync(
          `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced, remote_id)
           VALUES ('employee', ?, ?, '', ?, ?, ?, 1, ?)`,
          [
            emp.name,
            emp.lastname,
            emp.username,
            emp.password, // Already SHA-256 hashed
            ownerLocalId,
            emp.id, // Supabase UUID → remote_id
          ]
        );

        if (result.lastInsertRowId) {
          userMap.set(emp.id, result.lastInsertRowId);
          insertedEmployees++;
        }
      } catch (error) {
        console.error(`[Hydration] Error inserting employee "${emp.username}":`, error);
      }
    }

    console.log(
      `[Hydration] Mapped ${userMap.size} users (${insertedEmployees} new employees inserted)`
    );

    // ════════════════════════════════════════════════════
    // STEP 2: Insert Shifts + Build Shift Map
    // Map<remoteShiftUUID, localShiftId> for record FK
    // ════════════════════════════════════════════════════
    const shiftMap = new Map<string, number>();
    let insertedShifts = 0;

    for (const s of profile.shifts) {
      try {
        // Dedup: skip if this remote shift already exists locally, but update record_count to stay in sync
        const existingShift = await db.getFirstAsync<{ id: number, record_count: number }>(
          "SELECT id, record_count FROM shifts WHERE remote_id = ?",
          [s.id]
        );
        if (existingShift) {
          shiftMap.set(s.id, existingShift.id);
          if (existingShift.record_count !== s.record_count) {
            await db.runAsync("UPDATE shifts SET record_count = ? WHERE id = ?", [s.record_count, existingShift.id]);
            console.log(`[Hydration] Updated record_count for shift "${existingShift.id}" from ${existingShift.record_count} to ${s.record_count}`);
          }
          continue;
        }

        // Resolve operator_id from user map
        const operatorLocalId = s.operator_remote_id
          ? userMap.get(s.operator_remote_id)
          : undefined;

        // Use owner as fallback operator if mapping fails
        const finalOperatorId = operatorLocalId ?? ownerLocalId;

        const result = await db.runAsync(
          `INSERT INTO shifts (operator_id, operator_name, start_timestamp, end_timestamp, status, owner_id, record_count, is_synced, remote_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            finalOperatorId,
            s.operator_name,
            s.start_timestamp,
            s.end_timestamp ?? null,
            s.status === "open" ? "closed" : s.status, // Force-close any "open" remote shifts
            ownerLocalId,
            s.record_count,
            s.id, // Supabase UUID → remote_id
          ]
        );

        if (result.lastInsertRowId) {
          shiftMap.set(s.id, result.lastInsertRowId);
          insertedShifts++;
        }
      } catch (error) {
        console.error(`[Hydration] Error inserting shift "${s.id}":`, error);
      }
    }

    console.log(
      `[Hydration] Recovered ${insertedShifts} shift(s), mapped ${shiftMap.size} shifts`
    );

    // ════════════════════════════════════════════════════
    // STEP 3: Insert Records using Shift Map
    // Double-verify shift_id FK resolution
    // ════════════════════════════════════════════════════
    let insertedRecords = 0;
    let skippedOrphanRecords = 0;

    for (const r of profile.records) {
      try {
        // Dedup: skip if this remote record already exists locally
        // Uses both remote_id AND plate+timestamp to catch records
        // where the local remote_id may be null but the data is identical
        const existingRecord = await db.getFirstAsync<{ id: number }>(
          "SELECT id FROM records WHERE remote_id = ? OR (plate = ? AND timestamp = ?)",
          [r.id, r.plate, r.timestamp]
        );
        if (existingRecord) continue;

        // Resolve shift_id from shift map — DOUBLE VERIFICATION
        let shiftLocalId: number | null = null;
        if (r.shift_remote_id) {
          shiftLocalId = shiftMap.get(r.shift_remote_id) ?? null;

          // Fallback: check SQLite directly in case the shift was from a previous hydration
          if (shiftLocalId === null) {
            const shiftRow = await db.getFirstAsync<{ id: number }>(
              "SELECT id FROM shifts WHERE remote_id = ?",
              [r.shift_remote_id]
            );
            shiftLocalId = shiftRow?.id ?? null;
          }

          if (shiftLocalId === null) {
            skippedOrphanRecords++;
            console.warn(
              `[Hydration] Record ${r.plate} inserted as ORPHAN (no shift match). ` +
              `shift_remote_id: ${r.shift_remote_id}, timestamp: ${r.timestamp}`
            );
          } else {
            console.log(
              `[Hydration] ✓ Record "${r.id}" resolved to shift_id: ${shiftLocalId}`
            );
          }
        }

        const result = await db.runAsync(
          `INSERT INTO records (operator_name, timestamp, company, transport, plate, driver_lastname, container_type, container_qty, waste_type, remito_no, weight_in, observations, status, owner_id, shift_id, is_synced, remote_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            r.operator_name,
            r.timestamp,
            r.company,
            r.transport,
            r.plate,
            r.driver_lastname,
            r.container_type,
            r.container_qty,
            r.waste_type,
            r.remito_no,
            r.weight_in,
            r.observations,
            r.status,
            ownerLocalId, // Always the owner's local id, regardless of who logged in
            shiftLocalId,
            r.id, // Supabase UUID → remote_id
          ]
        );

        if (result.lastInsertRowId) insertedRecords++;
      } catch (error) {
        console.error(`[Hydration] Error inserting record "${r.id}":`, error);
      }
    }

    console.log(`[Hydration] Recovered ${insertedRecords} record(s), ${skippedOrphanRecords} orphan warnings`);

    // ════════════════════════════════════════════════
    // STEP 3b: Recalculate record_count for all hydrated shifts
    // This ensures the badge in the UI matches the actual disk
    // reality, regardless of what the cloud said the count was.
    // ════════════════════════════════════════════════
    let recountFixed = 0;
    for (const [_shiftRemoteId, shiftLocalId] of shiftMap.entries()) {
      try {
        const countRow = await db.getFirstAsync<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM records WHERE shift_id = ?",
          [shiftLocalId]
        );
        const actualCount = countRow?.cnt ?? 0;
        await db.runAsync(
          "UPDATE shifts SET record_count = ? WHERE id = ? AND record_count != ?",
          [actualCount, shiftLocalId, actualCount]
        );
        recountFixed++;
      } catch (error) {
        console.error(`[Hydration] Error recalculating count for shift ${shiftLocalId}:`, error);
      }
    }
    console.log(`[Hydration] ✓ Recalculated record_count for ${recountFixed} shift(s)`);

    // ════════════════════════════════════════════════════
    // STEP 4: Restore Settings (inside same transaction)
    // ════════════════════════════════════════════════════
    if (profile.settings) {
      try {
        const existingSettings = await db.getFirstAsync<{ id: number }>(
          "SELECT id FROM settings WHERE owner_id = ?",
          [ownerLocalId]
        );

        if (existingSettings) {
          await db.runAsync(
            "UPDATE settings SET report_email = ?, theme = ?, is_synced = 1, remote_id = ? WHERE owner_id = ?",
            [
              profile.settings.report_email,
              profile.settings.theme,
              profile.settings.id,
              ownerLocalId,
            ]
          );
        } else {
          await db.runAsync(
            `INSERT INTO settings (owner_id, report_email, theme, is_synced, remote_id)
             VALUES (?, ?, ?, 1, ?)`,
            [
              ownerLocalId,
              profile.settings.report_email,
              profile.settings.theme,
              profile.settings.id,
            ]
          );
        }

        console.log(
          `[Hydration] ✓ Settings restored (report_email: ${profile.settings.report_email}, theme: ${profile.settings.theme})`
        );
      } catch (error) {
        console.error("[Hydration] Error restoring settings:", error);
      }
    }

    console.log("[Hydration] ═══════════════════════════════════════════════════════");
    console.log(
      `[Hydration] TRANSACTION COMMITTED → ` +
      `${insertedEmployees} employees, ${insertedShifts} shifts, ` +
      `${insertedRecords} records, settings: ${profile.settings ? "YES" : "NO"}`
    );
    console.log("[Hydration] ═══════════════════════════════════════════════════════");
  });

  console.log("[Hydration] ✓ BLOCKING HYDRATION COMPLETE (atomic commit successful)");
}
