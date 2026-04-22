// ============================================================
// TruckLog Mobile — User Repository
// CRUD operations for the users table
// ============================================================

import { type SQLiteDatabase } from "expo-sqlite";
import * as Crypto from "expo-crypto";
import { type User } from "../schema";

/**
 * Hash a password using SHA-256 via expo-crypto
 */
export async function hashPassword(password: string): Promise<string> {
  return await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    password
  );
}

/**
 * Register a new owner account
 */
export async function registerOwner(
  db: SQLiteDatabase,
  data: {
    name: string;
    lastname: string;
    email: string;
    password: string;
  }
): Promise<User> {
  const hashedPassword = await hashPassword(data.password);

  // Check if email already exists
  const existing = await db.getFirstAsync<User>(
    "SELECT * FROM users WHERE email = ? AND type = 'owner'",
    [data.email.toLowerCase().trim()]
  );

  if (existing) {
    throw new Error("Ya existe una cuenta con este email");
  }

  const result = await db.runAsync(
    `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced)
     VALUES ('owner', ?, ?, ?, '', ?, NULL, 0)`,
    [
      data.name.trim(),
      data.lastname.trim(),
      data.email.toLowerCase().trim(),
      hashedPassword,
    ]
  );

  const user = await db.getFirstAsync<User>(
    "SELECT * FROM users WHERE id = ?",
    [result.lastInsertRowId]
  );

  return user!;
}

/**
 * Login with email (for owners) or username (for employees)
 */
export async function loginUser(
  db: SQLiteDatabase,
  identifier: string,
  password: string
): Promise<User> {
  const hashedPassword = await hashPassword(password);
  const trimmedIdentifier = identifier.trim().toLowerCase();

  // Determine if it's an email or username
  const isEmail = trimmedIdentifier.includes("@");

  let user: User | null;

  if (isEmail) {
    user = await db.getFirstAsync<User>(
      "SELECT * FROM users WHERE LOWER(email) = ? AND password = ? AND type = 'owner'",
      [trimmedIdentifier, hashedPassword]
    );
  } else {
    user = await db.getFirstAsync<User>(
      "SELECT * FROM users WHERE LOWER(username) = ? AND password = ?  AND type = 'employee'",
      [trimmedIdentifier, hashedPassword]
    );
  }

  if (!user) {
    throw new Error("Credenciales inválidas");
  }

  return user;
}

/**
 * Create an employee (by owner)
 */
export async function createEmployee(
  db: SQLiteDatabase,
  ownerId: number,
  data: {
    name: string;
    lastname: string;
    username: string;
    password: string;
  }
): Promise<User> {
  const hashedPassword = await hashPassword(data.password);

  // Check if username already exists for this owner
  const existing = await db.getFirstAsync<User>(
    "SELECT * FROM users WHERE LOWER(username) = ? AND owner_id = ?",
    [data.username.toLowerCase().trim(), ownerId]
  );

  if (existing) {
    throw new Error("Ya existe un empleado con este nombre de usuario");
  }

  const result = await db.runAsync(
    `INSERT INTO users (type, name, lastname, email, username, password, owner_id, is_synced)
     VALUES ('employee', ?, ?, '', ?, ?, ?, 0)`,
    [
      data.name.trim(),
      data.lastname.trim(),
      data.username.toLowerCase().trim(),
      hashedPassword,
      ownerId,
    ]
  );

  const user = await db.getFirstAsync<User>(
    "SELECT * FROM users WHERE id = ?",
    [result.lastInsertRowId]
  );

  return user!;
}

/**
 * Get all employees for an owner
 */
export async function getEmployees(
  db: SQLiteDatabase,
  ownerId: number
): Promise<User[]> {
  return await db.getAllAsync<User>(
    "SELECT * FROM users WHERE owner_id = ? AND type = 'employee' ORDER BY name ASC",
    [ownerId]
  );
}

/**
 * Delete an employee
 */
export async function deleteEmployee(
  db: SQLiteDatabase,
  employeeId: number,
  ownerId: number
): Promise<void> {
  await db.runAsync(
    "DELETE FROM users WHERE id = ? AND owner_id = ? AND type = 'employee'",
    [employeeId, ownerId]
  );
}

/**
 * Get a user by ID
 */
export async function getUserById(
  db: SQLiteDatabase,
  userId: number
): Promise<User | null> {
  return await db.getFirstAsync<User>("SELECT * FROM users WHERE id = ?", [
    userId,
  ]);
}

// ── Supabase Sync Helpers ──

/**
 * Get all users that haven't been synced to Supabase yet.
 * Includes owners and their employees.
 */
export async function getUnsyncedUsers(
  db: SQLiteDatabase,
  ownerId: number
): Promise<User[]> {
  return await db.getAllAsync<User>(
    `SELECT * FROM users
     WHERE (id = ? OR owner_id = ?) AND is_synced = 0
     ORDER BY type DESC, id ASC`,
    [ownerId, ownerId]
  );
}

/**
 * Mark a user as synced with its Supabase UUID.
 */
export async function markUserSynced(
  db: SQLiteDatabase,
  userId: number,
  remoteId: string
): Promise<void> {
  await db.runAsync(
    "UPDATE users SET is_synced = 1, remote_id = ? WHERE id = ?",
    [remoteId, userId]
  );
}

/**
 * Get the count of employees for an owner (used for Pull detection).
 */
export async function getEmployeeCount(
  db: SQLiteDatabase,
  ownerId: number
): Promise<number> {
  const result = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) as count FROM users WHERE owner_id = ? AND type = 'employee'",
    [ownerId]
  );
  return result?.count ?? 0;
}
