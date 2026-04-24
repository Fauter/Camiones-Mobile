// ============================================================
// TruckLog Mobile — Settings Repository
// CRUD operations for the settings table
// ============================================================

import { type SQLiteDatabase } from "expo-sqlite";
import { type Settings } from "../schema";

/**
 * Get or create settings for an owner
 */
export async function getSettings(
  db: SQLiteDatabase,
  ownerId: number
): Promise<Settings> {
  let settings = await db.getFirstAsync<Settings>(
    "SELECT * FROM settings WHERE owner_id = ?",
    [ownerId]
  );

  if (!settings) {
    await db.runAsync(
      "INSERT INTO settings (owner_id, report_email, theme) VALUES (?, 'reportessanlorenzo@gmail.com', 'dark')",
      [ownerId]
    );
    settings = await db.getFirstAsync<Settings>(
      "SELECT * FROM settings WHERE owner_id = ?",
      [ownerId]
    );
  }

  return settings!;
}

/**
 * Update report email
 */
export async function updateReportEmail(
  db: SQLiteDatabase,
  ownerId: number,
  email: string
): Promise<void> {
  // Ensure settings row exists
  await getSettings(db, ownerId);

  await db.runAsync(
    "UPDATE settings SET report_email = ?, is_synced = 0 WHERE owner_id = ?",
    [email.trim().toLowerCase(), ownerId]
  );
}

/**
 * Update theme preference
 */
export async function updateTheme(
  db: SQLiteDatabase,
  ownerId: number,
  theme: "light" | "dark" | "system"
): Promise<void> {
  // Ensure settings row exists
  await getSettings(db, ownerId);

  await db.runAsync("UPDATE settings SET theme = ?, is_synced = 0 WHERE owner_id = ?", [
    theme,
    ownerId,
  ]);
}

// ── Supabase Sync Helpers ──

/**
 * Get the settings row that hasn't been synced to Supabase.
 */
export async function getUnsyncedSettings(
  db: SQLiteDatabase,
  ownerId: number
): Promise<Settings | null> {
  return await db.getFirstAsync<Settings>(
    "SELECT * FROM settings WHERE owner_id = ? AND is_synced = 0",
    [ownerId]
  );
}

/**
 * Mark settings as synced with its Supabase UUID.
 */
export async function markSettingsSynced(
  db: SQLiteDatabase,
  ownerId: number,
  remoteId: string
): Promise<void> {
  await db.runAsync(
    "UPDATE settings SET is_synced = 1, remote_id = ? WHERE owner_id = ?",
    [remoteId, ownerId]
  );
}
