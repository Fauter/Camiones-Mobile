// ============================================================
// TruckLog Mobile — Shift Repository
// CRUD operations for the shifts table
// ============================================================

import { type SQLiteDatabase } from "expo-sqlite";
import { type Shift, type Record as TruckRecord } from "../schema";

/**
 * Start a new shift for an operator.
 * Ensures no other open shift exists for this operator (atomic guard).
 */
export async function startShift(
  db: SQLiteDatabase,
  operatorId: number,
  operatorName: string,
  ownerId: number,
  startTimestamp: string
): Promise<Shift> {
  // Guard: prevent duplicate open shifts
  const existing = await db.getFirstAsync<Shift>(
    "SELECT * FROM shifts WHERE operator_id = ? AND status = 'open'",
    [operatorId]
  );

  if (existing) {
    return existing; // Return the already-open shift
  }

  const result = await db.runAsync(
    `INSERT INTO shifts (operator_id, operator_name, owner_id, start_timestamp, is_synced)
     VALUES (?, ?, ?, ?, 0)`,
    [operatorId, operatorName, ownerId, startTimestamp]
  );

  const shift = await db.getFirstAsync<Shift>(
    "SELECT * FROM shifts WHERE id = ?",
    [result.lastInsertRowId]
  );

  return shift!;
}

/**
 * Close an active shift: set end_timestamp and status.
 * record_count is already kept in sync by createRecord (incremented on each insert).
 */
export async function closeShift(
  db: SQLiteDatabase,
  shiftId: number,
  endTimestamp: string
): Promise<Shift> {
  await db.runAsync(
    `UPDATE shifts
     SET end_timestamp = ?,
         status = 'closed'
     WHERE id = ?`,
    [endTimestamp, shiftId]
  );

  const shift = await db.getFirstAsync<Shift>(
    "SELECT * FROM shifts WHERE id = ?",
    [shiftId]
  );

  return shift!;
}

/**
 * Mark a shift as pending_send (offline close).
 */
export async function markShiftPendingSend(
  db: SQLiteDatabase,
  shiftId: number
): Promise<void> {
  await db.runAsync(
    "UPDATE shifts SET status = 'pending_send' WHERE id = ?",
    [shiftId]
  );
}

/**
 * Mark a shift as closed (after successful send by SyncEngine).
 */
export async function markShiftSent(
  db: SQLiteDatabase,
  shiftId: number
): Promise<void> {
  await db.runAsync(
    "UPDATE shifts SET status = 'closed' WHERE id = ?",
    [shiftId]
  );
}

/**
 * Get the currently active (open) shift for an operator.
 */
export async function getActiveShift(
  db: SQLiteDatabase,
  operatorId: number
): Promise<Shift | null> {
  return await db.getFirstAsync<Shift>(
    "SELECT * FROM shifts WHERE operator_id = ? AND status = 'open'",
    [operatorId]
  );
}

/**
 * Get all shifts for an owner.
 * Open (active) shifts always appear first, then all others sorted
 * by start_timestamp descending (newest first).
 */
export async function getShiftsByOwner(
  db: SQLiteDatabase,
  ownerId: number,
  limit: number = 100
): Promise<Shift[]> {
  return await db.getAllAsync<Shift>(
    `SELECT * FROM shifts
     WHERE owner_id = ?
     ORDER BY
       CASE WHEN status = 'open' THEN 0 ELSE 1 END ASC,
       start_timestamp DESC
     LIMIT ?`,
    [ownerId, limit]
  );
}

/**
 * Get all records linked to a specific shift.
 */
export async function getRecordsByShift(
  db: SQLiteDatabase,
  shiftId: number
): Promise<TruckRecord[]> {
  return await db.getAllAsync<TruckRecord>(
    "SELECT * FROM records WHERE shift_id = ? ORDER BY timestamp ASC",
    [shiftId]
  );
}

/**
 * Get all shifts that failed to send (pending_send) for a given owner.
 */
export async function getPendingSendShifts(
  db: SQLiteDatabase,
  ownerId: number
): Promise<Shift[]> {
  return await db.getAllAsync<Shift>(
    "SELECT * FROM shifts WHERE owner_id = ? AND status = 'pending_send' ORDER BY start_timestamp ASC",
    [ownerId]
  );
}

// ── Supabase Sync Helpers ──

/**
 * Get all closed/pending_send shifts that haven't been synced to Supabase.
 * Only syncs shifts whose operator already has a remote_id (hierarchy rule).
 */
export async function getUnsyncedClosedShifts(
  db: SQLiteDatabase,
  ownerId: number
): Promise<Shift[]> {
  return await db.getAllAsync<Shift>(
    `SELECT s.* FROM shifts s
     INNER JOIN users u ON s.operator_id = u.id
     WHERE s.owner_id = ? AND s.is_synced = 0
       AND s.status IN ('closed', 'pending_send')
       AND u.remote_id IS NOT NULL
     ORDER BY s.start_timestamp ASC`,
    [ownerId]
  );
}

/**
 * Mark a shift as synced with its Supabase UUID.
 */
export async function markShiftSynced(
  db: SQLiteDatabase,
  shiftId: number,
  remoteId: string
): Promise<void> {
  await db.runAsync(
    "UPDATE shifts SET is_synced = 1, remote_id = ? WHERE id = ?",
    [remoteId, shiftId]
  );
}
