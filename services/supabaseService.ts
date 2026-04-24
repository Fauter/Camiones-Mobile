// ============================================================
// TruckLog Mobile — Supabase Service
// Push (upload) & Pull (recovery) via Supabase REST API.
// No SDK — uses raw fetch for minimal bundle size.
// All functions are crash-safe: never throw, always return
// a result or null on failure.
//
// DEBUG MODE: Aggressive logging enabled for sync debugging.
// ============================================================

import { type User, type Shift, type Record as TruckRecord } from "@/db/schema";

// ── Supabase Credentials (Production JWT) ──
const SUPABASE_URL = "https://qudvelllwcojxonbtcse.supabase.co";
const SUPABASE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF1ZHZlbGxsd2NvanhvbmJ0Y3NlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY4MjE5NTEsImV4cCI6MjA5MjM5Nzk1MX0.xURsypIWlyBsg00zXcRnTzZ2URsknF_A_EmmMorvDC8";

/** Standard headers for every Supabase REST call. */
function buildHeaders(): Record<string, string> {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
}

// ── Types for pulled data ──

export interface RemoteUser {
  id: string; // Supabase UUID
  local_id: number;
  type: string;
  name: string;
  lastname: string;
  email: string;
  username: string;
  password: string;
  owner_remote_id: string | null;
  created_at: string;
}

export interface RemoteShift {
  id: string;
  local_id: number;
  operator_local_id: number;
  operator_remote_id: string | null;
  operator_name: string;
  start_timestamp: string;
  end_timestamp: string | null;
  status: string;
  owner_local_id: number;
  owner_remote_id: string | null;
  record_count: number;
}

export interface RemoteRecord {
  id: string;
  local_id: number;
  operator_name: string;
  timestamp: string;
  company: string;
  transport: string;
  plate: string;
  driver_lastname: string;
  container_type: string;
  container_qty: number;
  waste_type: string;
  remito_no: string;
  weight_in: number;
  observations: string;
  status: string;
  owner_local_id: number;
  owner_remote_id: string | null;
  shift_local_id: number | null;
  shift_remote_id: string | null;
}

// ════════════════════════════════════════════════════════════
// CONNECTIVITY TEST
// ════════════════════════════════════════════════════════════

/**
 * Quick test that Supabase credentials are valid.
 * Makes a lightweight HEAD-style GET. Returns true if 2xx.
 */
export async function testSupabaseConnection(): Promise<boolean> {
  try {
    console.log("[Supabase:DEBUG] Testing connection...");
    console.log(`[Supabase:DEBUG] URL: ${SUPABASE_URL}/rest/v1/users?limit=0`);
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/users?limit=0`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );
    console.log(`[Supabase:DEBUG] Connection test status: ${response.status}`);
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      console.error(`[Supabase:DEBUG] Connection test FAILED body: ${body}`);
    }
    return response.ok;
  } catch (error) {
    console.error("[Supabase:DEBUG] Connection test EXCEPTION:", error);
    return false;
  }
}

// ════════════════════════════════════════════════════════════
// PUSH (Upload to Supabase)
// ════════════════════════════════════════════════════════════

/**
 * Push a user (owner or employee) to Supabase.
 * @param user        — local User row
 * @param ownerRemoteId — Supabase UUID of the owner (null for owners themselves)
 * @returns The Supabase UUID on success, null on failure.
 */
export async function pushUser(
  user: User,
  ownerRemoteId: string | null
): Promise<string | null> {
  const payload = {
    local_id: user.id,
    type: user.type,
    name: user.name,
    lastname: user.lastname,
    email: user.email,
    username: user.username,
    password: user.password,
    owner_remote_id: ownerRemoteId,
    created_at: user.created_at,
  };

  console.log(`[Supabase:DEBUG] ── pushUser START ──`);
  console.log(`[Supabase:DEBUG] User: "${user.name} ${user.lastname}" (ID: ${user.id}, type: ${user.type})`);
  console.log(`[Supabase:DEBUG] owner_remote_id: ${ownerRemoteId}`);
  console.log(`[Supabase:DEBUG] Payload:`, JSON.stringify(payload));

  try {
    const url = `${SUPABASE_URL}/rest/v1/users`;
    console.log(`[Supabase:DEBUG] POST → ${url}`);

    const response = await fetch(url, {
      method: "POST",
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    console.log(`[Supabase:DEBUG] pushUser response status: ${response.status}`);
    console.log(`[Supabase:DEBUG] pushUser response body: ${responseText}`);

    if (response.status === 201) {
      try {
        const data = JSON.parse(responseText);
        const remoteId =
          Array.isArray(data) && data.length > 0 ? data[0].id : null;
        if (remoteId) {
          console.log(
            `[Supabase] ✓ User "${user.name} ${user.lastname}" pushed → ${remoteId}`
          );
        }
        return remoteId;
      } catch (parseErr) {
        console.error("[Supabase:DEBUG] Failed to parse 201 response:", parseErr);
        return null;
      }
    }

    // 409 = conflict (duplicate) — try to recover the existing UUID
    if (response.status === 409) {
      console.log(
        `[Supabase:DEBUG] User "${user.name}" → 409 Conflict. Recovering existing UUID...`
      );
      return await findExistingUser(user);
    }

    console.warn(
      `[Supabase] ✗ pushUser FAILED (${response.status}): ${responseText}`
    );
    return null;
  } catch (error) {
    console.error("[Supabase] pushUser NETWORK ERROR:", error);
    return null;
  }
}

/**
 * Push a closed shift to Supabase.
 * @param shift             — local Shift row
 * @param operatorRemoteId  — Supabase UUID of the operator (user)
 * @param ownerRemoteId     — Supabase UUID of the owner
 * @returns The Supabase UUID on success, null on failure.
 */
export async function pushShift(
  shift: Shift,
  operatorRemoteId: string | null,
  ownerRemoteId: string | null
): Promise<string | null> {
  const payload = {
    local_id: shift.id,
    operator_local_id: shift.operator_id,
    operator_remote_id: operatorRemoteId,
    operator_name: shift.operator_name,
    start_timestamp: shift.start_timestamp,
    end_timestamp: shift.end_timestamp,
    status: shift.status,
    owner_local_id: shift.owner_id,
    owner_remote_id: ownerRemoteId,
    record_count: shift.record_count,
  };

  console.log(`[Supabase:DEBUG] ── pushShift START ──`);
  console.log(`[Supabase:DEBUG] Shift #${shift.id} (operator: ${shift.operator_name})`);
  console.log(`[Supabase:DEBUG] operator_remote_id: ${operatorRemoteId}`);
  console.log(`[Supabase:DEBUG] owner_remote_id: ${ownerRemoteId}`);
  console.log(`[Supabase:DEBUG] Payload:`, JSON.stringify(payload));

  try {
    const url = `${SUPABASE_URL}/rest/v1/shifts`;
    const response = await fetch(url, {
      method: "POST",
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    console.log(`[Supabase:DEBUG] pushShift response status: ${response.status}`);
    console.log(`[Supabase:DEBUG] pushShift response body: ${responseText}`);

    if (response.status === 201) {
      try {
        const data = JSON.parse(responseText);
        const remoteId =
          Array.isArray(data) && data.length > 0 ? data[0].id : null;
        if (remoteId) {
          console.log(
            `[Supabase] ✓ Shift #${shift.id} pushed → ${remoteId}`
          );
        }
        return remoteId;
      } catch {
        return null;
      }
    }

    console.warn(
      `[Supabase] ✗ pushShift #${shift.id} FAILED (${response.status}): ${responseText}`
    );
    return null;
  } catch (error) {
    console.error("[Supabase] pushShift NETWORK ERROR:", error);
    return null;
  }
}

/**
 * Push a truck record to Supabase.
 * @param record         — local Record row
 * @param shiftRemoteId  — Supabase UUID of the parent shift
 * @returns The Supabase UUID on success, null on failure.
 */
export async function pushRecord(
  record: TruckRecord,
  shiftRemoteId: string | null,
  ownerRemoteId: string | null
): Promise<string | null> {
  const payload = {
    local_id: record.id,
    operator_name: record.operator_name,
    timestamp: record.timestamp,
    company: record.company,
    transport: record.transport,
    plate: record.plate,
    driver_lastname: record.driver_lastname,
    container_type: record.container_type,
    container_qty: record.container_qty,
    waste_type: record.waste_type,
    remito_no: record.remito_no,
    weight_in: record.weight_in,
    observations: record.observations,
    status: record.status,
    owner_local_id: record.owner_id,
    owner_remote_id: ownerRemoteId,
    shift_local_id: record.shift_id,
    shift_remote_id: shiftRemoteId,
  };

  console.log(`[Supabase:DEBUG] ── pushRecord START ──`);
  console.log(`[Supabase:DEBUG] Record #${record.id} (plate: ${record.plate})`);
  console.log(`[Supabase:DEBUG] shift_remote_id: ${shiftRemoteId}`);
  console.log(`[Supabase:DEBUG] Payload:`, JSON.stringify(payload));

  try {
    const url = `${SUPABASE_URL}/rest/v1/records`;
    const response = await fetch(url, {
      method: "POST",
      headers: buildHeaders(),
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    console.log(`[Supabase:DEBUG] pushRecord response status: ${response.status}`);
    console.log(`[Supabase:DEBUG] pushRecord response body: ${responseText}`);

    if (response.status === 201) {
      try {
        const data = JSON.parse(responseText);
        const remoteId =
          Array.isArray(data) && data.length > 0 ? data[0].id : null;
        if (remoteId) {
          console.log(
            `[Supabase] ✓ Record #${record.id} (${record.plate}) pushed → ${remoteId}`
          );
        }
        return remoteId;
      } catch {
        return null;
      }
    }

    console.warn(
      `[Supabase] ✗ pushRecord #${record.id} FAILED (${response.status}): ${responseText}`
    );
    return null;
  } catch (error) {
    console.error("[Supabase] pushRecord NETWORK ERROR:", error);
    return null;
  }
}

// ════════════════════════════════════════════════════════════
// PULL (Download from Supabase — Recovery)
// ════════════════════════════════════════════════════════════

/**
 * Find an owner in Supabase by email.
 * Used for cross-device recovery: a new device looks up the
 * owner's cloud UUID to then pull their employees.
 */
export async function fetchOwnerByEmail(
  email: string
): Promise<RemoteUser | null> {
  try {
    const encoded = encodeURIComponent(email.toLowerCase().trim());
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/users?email=eq.${encoded}&type=eq.owner&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      const data: RemoteUser[] = await response.json();
      return data.length > 0 ? data[0] : null;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Attempt to find an existing user in Supabase by email (owner) or username (employee).
 * Used for 409 conflict recovery.
 */
async function findExistingUser(user: User): Promise<string | null> {
  try {
    const filter =
      user.type === "owner"
        ? `email=eq.${encodeURIComponent(user.email)}&type=eq.owner`
        : `username=eq.${encodeURIComponent(user.username)}&type=eq.employee`;

    const url = `${SUPABASE_URL}/rest/v1/users?${filter}&limit=1`;
    console.log(`[Supabase:DEBUG] findExistingUser GET → ${url}`);

    const response = await fetch(url, {
      method: "GET",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
    });

    if (response.ok) {
      const data: RemoteUser[] = await response.json();
      const foundId = data.length > 0 ? data[0].id : null;
      console.log(`[Supabase:DEBUG] findExistingUser result: ${foundId ?? "NOT FOUND"}`);
      return foundId;
    }

    console.warn(`[Supabase:DEBUG] findExistingUser failed (${response.status})`);
    return null;
  } catch (error) {
    console.error("[Supabase:DEBUG] findExistingUser error:", error);
    return null;
  }
}

/**
 * Get all employees belonging to an owner from Supabase.
 * Used for initial pull when a device has no local employees.
 */
export async function fetchEmployeesByOwner(
  ownerRemoteId: string
): Promise<RemoteUser[]> {
  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/users?owner_remote_id=eq.${ownerRemoteId}&type=eq.employee&order=name.asc`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      return await response.json();
    }

    return [];
  } catch {
    return [];
  }
}

/**
 * Get all historical shifts for an owner from Supabase.
 * Used for data recovery on a new device.
 */
export async function fetchShiftsByOwner(
  ownerRemoteId: string
): Promise<RemoteShift[]> {
  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/shifts?owner_remote_id=eq.${ownerRemoteId}&order=start_timestamp.desc&limit=500`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      return await response.json();
    }

    return [];
  } catch {
    return [];
  }
}

// ════════════════════════════════════════════════════════════
// DEEP HYDRATION — Full Profile Recovery
// ════════════════════════════════════════════════════════════

/**
 * Fetch an owner from Supabase by email **including password hash**.
 * Used for remote fallback login when SQLite has no local data.
 * Returns the full owner row (with password) for credential validation.
 */
export async function fetchOwnerByEmailWithPassword(
  email: string
): Promise<RemoteUser | null> {
  try {
    const encoded = encodeURIComponent(email.toLowerCase().trim());
    console.log(`[Supabase:Pull] fetchOwnerByEmailWithPassword → email: ${email}`);

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/users?email=eq.${encoded}&type=eq.owner&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      const data: RemoteUser[] = await response.json();
      if (data.length > 0) {
        console.log(`[Supabase:Pull] ✓ Found owner "${data[0].name} ${data[0].lastname}" (remote_id: ${data[0].id})`);
        return data[0];
      }
      console.log(`[Supabase:Pull] ✗ No owner found with email: ${email}`);
      return null;
    }

    console.warn(`[Supabase:Pull] fetchOwnerByEmailWithPassword failed (${response.status})`);
    return null;
  } catch (error) {
    console.error("[Supabase:Pull] fetchOwnerByEmailWithPassword error:", error);
    return null;
  }
}

/** Settings row shape returned by Supabase */
export interface RemoteSettings {
  id: string;
  owner_remote_id: string;
  report_email: string;
  theme: string;
}

/**
 * Fetch settings for an owner from Supabase.
 * Used during Deep Hydration to recover report_email and theme.
 */
export async function fetchSettingsByOwner(
  ownerRemoteId: string
): Promise<RemoteSettings | null> {
  try {
    console.log(`[Supabase:Pull] fetchSettingsByOwner → ownerRemoteId: ${ownerRemoteId}`);

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/settings?owner_remote_id=eq.${ownerRemoteId}&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      const data: RemoteSettings[] = await response.json();
      if (data.length > 0) {
        console.log(`[Supabase:Pull] ✓ Found settings (report_email: ${data[0].report_email})`);
        return data[0];
      }
      console.log(`[Supabase:Pull] No settings found for owner ${ownerRemoteId}`);
      return null;
    }

    console.warn(`[Supabase:Pull] fetchSettingsByOwner failed (${response.status})`);
    return null;
  } catch (error) {
    console.error("[Supabase:Pull] fetchSettingsByOwner error:", error);
    return null;
  }
}

/**
 * Get all records belonging to an owner from Supabase.
 * Uses a dual strategy:
 *   1. Direct filter by owner_remote_id
 *   2. Fallback: if direct returns 0 and shiftRemoteIds are provided,
 *      fetch records by shift_remote_id IN (...)
 * This handles the case where records exist in the cloud with owner_remote_id: null.
 */
export async function fetchRecordsByOwner(
  ownerRemoteId: string,
  shiftRemoteIds?: string[]
): Promise<RemoteRecord[]> {
  try {
    console.log(`[Supabase:Pull] fetchRecordsByOwner → ownerRemoteId: ${ownerRemoteId}`);

    // ── Attempt 1: Direct filter by owner_remote_id ──
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/records?select=*&owner_remote_id=eq.${ownerRemoteId}&order=timestamp.desc&limit=500`,
      {
        method: "GET",
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      }
    );

    if (response.ok) {
      const directRecords: RemoteRecord[] = await response.json();
      console.log(`[Supabase:Pull] Direct owner filter → ${directRecords.length} record(s)`);

      if (directRecords.length > 0 || !shiftRemoteIds?.length) {
        return directRecords;
      }
    } else {
      console.warn(`[Supabase:Pull] Direct owner filter failed (${response.status})`);
    }

    // ── Attempt 2: Fallback by shift_remote_id IN (...) ──
    if (shiftRemoteIds && shiftRemoteIds.length > 0) {
      console.warn(
        `[Supabase:Pull] owner_remote_id filter returned 0 records. Trying shift-based fallback (${shiftRemoteIds.length} shifts)...`
      );
      return await fetchRecordsByShifts(shiftRemoteIds);
    }

    return [];
  } catch (error) {
    console.error("[Supabase:Pull] fetchRecordsByOwner error:", error);
    return [];
  }
}

/**
 * Fetch records by their parent shift UUIDs using PostgREST `in` operator.
 * Used as fallback when owner_remote_id is null on cloud records.
 * Processes in batches of 30 to avoid URL length limits.
 */
async function fetchRecordsByShifts(
  shiftRemoteIds: string[]
): Promise<RemoteRecord[]> {
  const allRecords: RemoteRecord[] = [];
  const BATCH_SIZE = 30;

  try {
    for (let i = 0; i < shiftRemoteIds.length; i += BATCH_SIZE) {
      const batch = shiftRemoteIds.slice(i, i + BATCH_SIZE);
      const quotedIds = batch.map(id => `"${id}"`).join(",");
      const filter = `shift_remote_id=in.(${quotedIds})`;

      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/records?select=*&${filter}&order=timestamp.desc&limit=500`,
        {
          method: "GET",
          headers: {
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
          },
        }
      );

      if (response.ok) {
        const batchRecords: RemoteRecord[] = await response.json();
        allRecords.push(...batchRecords);
        console.log(
          `[Supabase:Pull] Shift-fallback batch ${Math.floor(i / BATCH_SIZE) + 1}: ${batchRecords.length} record(s)`
        );
      } else {
        console.warn(`[Supabase:Pull] Shift-fallback batch failed (${response.status})`);
      }
    }

    console.log(`[Supabase:Pull] ✓ Fetched ${allRecords.length} record(s) via shift fallback`);
    return allRecords;
  } catch (error) {
    console.error("[Supabase:Pull] fetchRecordsByShifts error:", error);
    return allRecords;
  }
}

/** Full profile payload returned by fetchFullProfile */
export interface FullProfile {
  employees: RemoteUser[];
  settings: RemoteSettings | null;
  shifts: RemoteShift[];
  records: RemoteRecord[];
}

/**
 * Download the owner's full profile from Supabase.
 * Used by Deep Hydration to restore employees, settings, shifts, and records.
 *
 * SEQUENCING: Shifts are fetched first (in parallel with employees/settings),
 * then their IDs are passed to fetchRecordsByOwner for the shift-based fallback.
 * This ensures records with owner_remote_id: null are still recoverable.
 */
export async function fetchFullProfile(
  ownerRemoteId: string
): Promise<FullProfile> {
  console.log(`[Supabase:Pull] ── fetchFullProfile START (ownerRemoteId: ${ownerRemoteId}) ──`);

  // Phase A: Fetch employees, settings, and shifts in parallel
  const [employees, settings, shifts] = await Promise.all([
    fetchEmployeesByOwner(ownerRemoteId),
    fetchSettingsByOwner(ownerRemoteId),
    fetchShiftsByOwner(ownerRemoteId),
  ]);

  // Phase B: Fetch records with shift-based fallback
  const shiftRemoteIds = shifts.map(s => s.id);
  const records = await fetchRecordsByOwner(ownerRemoteId, shiftRemoteIds);

  console.log(
    `[Supabase:Pull] ── fetchFullProfile DONE → ${employees.length} employees, ` +
    `settings: ${settings ? "YES" : "NO"}, ${shifts.length} shifts, ${records.length} records ──`
  );

  return { employees, settings, shifts, records };
}

// ════════════════════════════════════════════════════════════
// PUSH: Settings Mirroring
// ════════════════════════════════════════════════════════════

/**
 * Push (or upsert) settings to Supabase.
 * Uses `Prefer: resolution=merge-duplicates` so that if a row
 * for this owner already exists, it updates instead of failing.
 * @param settings       — local Settings row
 * @param ownerRemoteId  — Supabase UUID of the owner
 * @returns The Supabase UUID on success, null on failure.
 */
export async function pushSettings(
  settings: { id: number; owner_id: number; report_email: string; theme: string },
  ownerRemoteId: string
): Promise<string | null> {
  const payload = {
    owner_local_id: settings.owner_id,
    owner_remote_id: ownerRemoteId,
    report_email: settings.report_email,
    theme: settings.theme,
  };

  console.log(`[Supabase:DEBUG] ── pushSettings START ──`);
  console.log(`[Supabase:DEBUG] owner_remote_id: ${ownerRemoteId}`);
  console.log(`[Supabase:DEBUG] Payload:`, JSON.stringify(payload));

  try {
    const url = `${SUPABASE_URL}/rest/v1/settings`;
    const response = await fetch(url, {
      method: "POST",
      headers: {
        ...buildHeaders(),
        Prefer: "return=representation,resolution=merge-duplicates",
      },
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    console.log(`[Supabase:DEBUG] pushSettings response status: ${response.status}`);
    console.log(`[Supabase:DEBUG] pushSettings response body: ${responseText}`);

    if (response.status === 200 || response.status === 201) {
      try {
        const data = JSON.parse(responseText);
        const remoteId =
          Array.isArray(data) && data.length > 0 ? data[0].id : null;
        if (remoteId) {
          console.log(
            `[Supabase] ✓ Settings pushed/updated → ${remoteId}`
          );
        }
        return remoteId;
      } catch (parseErr) {
        console.error("[Supabase:DEBUG] Failed to parse settings response:", parseErr);
        return null;
      }
    }

    console.warn(
      `[Supabase] ✗ pushSettings FAILED (${response.status}): ${responseText}`
    );
    return null;
  } catch (error) {
    console.error("[Supabase] pushSettings NETWORK ERROR:", error);
    return null;
  }
}

// ════════════════════════════════════════════════════════════
// CLOUD REPAIR: Patch orphan records with missing owner
// ════════════════════════════════════════════════════════════

/**
 * Patch a single record in Supabase to assign its owner_remote_id.
 * Used as fire-and-forget repair during sync sweeps to heal
 * records that were pushed without an owner reference.
 *
 * @param recordRemoteId  — Supabase UUID of the record to patch
 * @param ownerRemoteId   — Supabase UUID of the owner to assign
 * @returns true on success, false on failure
 */
export async function patchRecordOwner(
  recordRemoteId: string,
  ownerRemoteId: string
): Promise<boolean> {
  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/records?id=eq.${recordRemoteId}`,
      {
        method: "PATCH",
        headers: buildHeaders(),
        body: JSON.stringify({ owner_remote_id: ownerRemoteId }),
      }
    );

    if (response.ok) {
      console.log(`[Supabase:Repair] ✓ Patched record ${recordRemoteId} → owner ${ownerRemoteId}`);
      return true;
    }

    console.warn(`[Supabase:Repair] ✗ Patch failed for record ${recordRemoteId} (${response.status})`);
    return false;
  } catch (error) {
    console.error(`[Supabase:Repair] Patch error for record ${recordRemoteId}:`, error);
    return false;
  }
}
