// ============================================================
// TruckLog Mobile — Record Repository
// CRUD operations for the records table
// ============================================================

import { type SQLiteDatabase } from "expo-sqlite";
import { type Record as TruckRecord, type RecordFormData } from "../schema";

/**
 * Safe integer parser — throws if value is not a valid number.
 * Defense-in-depth: UI validation should catch this first.
 */
function safeParseInt(value: string, fieldName: string): number {
  const trimmed = value.trim();
  const n = Number(trimmed);
  if (trimmed === "" || isNaN(n) || !Number.isFinite(n)) {
    throw new Error(`${fieldName}: valor numérico inválido ("${trimmed}")`);
  }
  return Math.floor(n);
}

/**
 * Create a new record linked to an active shift.
 * Uses a transaction to guarantee atomicity between:
 *   1. INSERT into records
 *   2. UPDATE shifts record_count
 * If either fails, both are rolled back.
 */
export async function createRecord(
  db: SQLiteDatabase,
  operatorName: string,
  ownerId: number,
  shiftId: number,
  data: RecordFormData,
  status: "pending" | "sent" = "pending",
  timestamp?: string
): Promise<TruckRecord> {
  let insertedId: number = 0;
  const ts = timestamp ?? new Date().toISOString();

  await db.withTransactionAsync(async () => {
    // Step 1: Insert the record
    const result = await db.runAsync(
      `INSERT INTO records (
        operator_name, timestamp, company, transport, plate, driver_lastname,
        container_type, container_qty, waste_type, remito_no,
        weight_in, observations, status, owner_id, shift_id, is_synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        operatorName,
        ts,
        data.company.trim(),
        data.transport.trim(),
        data.plate.trim().toUpperCase(),
        data.driver_lastname.trim(),
        data.container_type.trim(),
        safeParseInt(data.container_qty, "Cantidad de contenedores"),
        data.waste_type.trim(),
        data.remito_no.trim(),
        safeParseInt(data.weight_in, "Peso de ingreso"),
        data.observations.trim(),
        status,
        ownerId,
        shiftId,
      ]
    );
    insertedId = result.lastInsertRowId;

    // Step 2: Atomically increment the shift's record_count (inside same transaction)
    await db.runAsync(
      "UPDATE shifts SET record_count = record_count + 1 WHERE id = ?",
      [shiftId]
    );
  });

  const record = await db.getFirstAsync<TruckRecord>(
    "SELECT * FROM records WHERE id = ?",
    [insertedId]
  );

  return record!;
}

/**
 * Get all records for an owner, sorted by timestamp descending
 */
export async function getRecords(
  db: SQLiteDatabase,
  ownerId: number,
  limit: number = 50,
  offset: number = 0
): Promise<TruckRecord[]> {
  return await db.getAllAsync<TruckRecord>(
    "SELECT * FROM records WHERE owner_id = ? ORDER BY timestamp DESC LIMIT ? OFFSET ?",
    [ownerId, limit, offset]
  );
}

/**
 * Get all records linked to a specific shift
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
 * Get legacy records without a shift (pre-shift era)
 */
export async function getLegacyRecords(
  db: SQLiteDatabase,
  ownerId: number,
  limit: number = 200
): Promise<TruckRecord[]> {
  return await db.getAllAsync<TruckRecord>(
    "SELECT * FROM records WHERE owner_id = ? AND shift_id IS NULL ORDER BY timestamp DESC LIMIT ?",
    [ownerId, limit]
  );
}

/**
 * Get a single record by ID
 */
export async function getRecordById(
  db: SQLiteDatabase,
  recordId: number
): Promise<TruckRecord | null> {
  return await db.getFirstAsync<TruckRecord>(
    "SELECT * FROM records WHERE id = ?",
    [recordId]
  );
}

/**
 * Update a record's status
 */
export async function updateRecordStatus(
  db: SQLiteDatabase,
  recordId: number,
  status: "pending" | "sent"
): Promise<void> {
  await db.runAsync("UPDATE records SET status = ? WHERE id = ?", [
    status,
    recordId,
  ]);
}

/**
 * Get record count by status
 */
export async function getRecordCountByStatus(
  db: SQLiteDatabase,
  ownerId: number
): Promise<{ pending: number; sent: number }> {
  const pending = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM records WHERE owner_id = ? AND status = 'pending'",
    [ownerId]
  );
  const sent = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM records WHERE owner_id = ? AND status = 'sent'",
    [ownerId]
  );

  return {
    pending: pending?.count ?? 0,
    sent: sent?.count ?? 0,
  };
}

// ── Supabase Sync Helpers ──

/**
 * Get all records that haven't been synced to Supabase yet.
 * Only returns records whose parent shift already has a remote_id
 * (hierarchy rule: shift must exist in cloud before its records).
 */
export async function getUnsyncedRecords(
  db: SQLiteDatabase,
  ownerId: number
): Promise<TruckRecord[]> {
  return await db.getAllAsync<TruckRecord>(
    `SELECT r.* FROM records r
     INNER JOIN shifts s ON r.shift_id = s.id
     WHERE r.owner_id = ? AND r.is_synced = 0 AND s.remote_id IS NOT NULL
     ORDER BY r.timestamp ASC`,
    [ownerId]
  );
}

/**
 * Mark a record as synced with its Supabase UUID.
 */
export async function markRecordSynced(
  db: SQLiteDatabase,
  recordId: number,
  remoteId: string
): Promise<void> {
  await db.runAsync(
    "UPDATE records SET is_synced = 1, remote_id = ? WHERE id = ?",
    [remoteId, recordId]
  );
}
