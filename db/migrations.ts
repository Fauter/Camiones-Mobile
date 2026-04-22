// ============================================================
// TruckLog Mobile — Database Migrations
// Uses PRAGMA user_version pattern from expo-sqlite docs
// ============================================================

import { type SQLiteDatabase } from "expo-sqlite";

const DATABASE_VERSION = 4;

export async function migrateDbIfNeeded(db: SQLiteDatabase) {
  const result = await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version"
  );
  let currentDbVersion = result?.user_version ?? 0;

  if (currentDbVersion >= DATABASE_VERSION) {
    return;
  }

  if (currentDbVersion === 0) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL CHECK(type IN ('owner', 'employee')),
        name TEXT NOT NULL,
        lastname TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        username TEXT NOT NULL DEFAULT '',
        password TEXT NOT NULL,
        owner_id INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operator_name TEXT NOT NULL,
        timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        company TEXT NOT NULL DEFAULT '',
        transport TEXT NOT NULL DEFAULT '',
        plate TEXT NOT NULL DEFAULT '',
        driver_lastname TEXT NOT NULL DEFAULT '',
        container_type TEXT NOT NULL DEFAULT '',
        container_qty INTEGER NOT NULL DEFAULT 0,
        waste_type TEXT NOT NULL DEFAULT '',
        remito_no TEXT NOT NULL DEFAULT '',
        weight_in REAL NOT NULL DEFAULT 0,
        observations TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'sent')),
        owner_id INTEGER NOT NULL,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner_id INTEGER NOT NULL UNIQUE,
        report_email TEXT NOT NULL DEFAULT '',
        theme TEXT NOT NULL DEFAULT 'dark' CHECK(theme IN ('light', 'dark', 'system')),
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_records_owner ON records(owner_id);
      CREATE INDEX IF NOT EXISTS idx_records_status ON records(status);
      CREATE INDEX IF NOT EXISTS idx_records_timestamp ON records(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    `);

    currentDbVersion = 1;
  }

  // Migration v2: Add performance indexes for Historial queries
  if (currentDbVersion === 1) {
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS idx_records_owner_status ON records(owner_id, status);
      CREATE INDEX IF NOT EXISTS idx_records_owner_timestamp ON records(owner_id, timestamp DESC);
    `);
    currentDbVersion = 2;
  }

  // Migration v3: Shift system — group records by work sessions
  if (currentDbVersion === 2) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS shifts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        operator_id INTEGER NOT NULL,
        operator_name TEXT NOT NULL,
        start_timestamp TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
        end_timestamp TEXT,
        status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed', 'pending_send')),
        owner_id INTEGER NOT NULL,
        record_count INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (operator_id) REFERENCES users(id) ON DELETE CASCADE
      );

      ALTER TABLE records ADD COLUMN shift_id INTEGER DEFAULT NULL REFERENCES shifts(id);

      CREATE INDEX IF NOT EXISTS idx_shifts_owner ON shifts(owner_id);
      CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status);
      CREATE INDEX IF NOT EXISTS idx_shifts_operator ON shifts(operator_id, status);
      CREATE INDEX IF NOT EXISTS idx_records_shift ON records(shift_id);
    `);
    currentDbVersion = 3;
  }

  // Migration v4: Supabase cloud sync columns for all tables
  if (currentDbVersion === 3) {
    await db.execAsync(`
      ALTER TABLE users ADD COLUMN is_synced INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN remote_id TEXT DEFAULT NULL;

      ALTER TABLE shifts ADD COLUMN is_synced INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE shifts ADD COLUMN remote_id TEXT DEFAULT NULL;

      ALTER TABLE records ADD COLUMN is_synced INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE records ADD COLUMN remote_id TEXT DEFAULT NULL;

      ALTER TABLE settings ADD COLUMN is_synced INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE settings ADD COLUMN remote_id TEXT DEFAULT NULL;

      CREATE INDEX IF NOT EXISTS idx_users_synced ON users(is_synced);
      CREATE INDEX IF NOT EXISTS idx_shifts_synced ON shifts(is_synced);
      CREATE INDEX IF NOT EXISTS idx_records_synced ON records(is_synced);
      CREATE INDEX IF NOT EXISTS idx_settings_synced ON settings(is_synced);
    `);
    currentDbVersion = 4;
  }

  // Future migrations:
  // if (currentDbVersion === 4) { ... currentDbVersion = 5; }

  await db.execAsync(`PRAGMA user_version = ${DATABASE_VERSION}`);
}
