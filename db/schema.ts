// ============================================================
// TruckLog Mobile — Database Schema & TypeScript Types
// ============================================================

export interface User {
  id: number;
  type: "owner" | "employee";
  name: string;
  lastname: string;
  email: string;
  username: string;
  password: string; // SHA-256 hashed
  owner_id: number | null; // FK to owner (for employees)
  created_at: string;
  is_synced: number; // 0 = pending, 1 = synced to Supabase
  remote_id: string | null; // UUID from Supabase
}

export interface Record {
  id: number;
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
  status: "pending" | "sent";
  owner_id: number;
  shift_id: number | null; // FK to shifts table (null for legacy records)
  is_synced: number; // 0 = pending, 1 = synced to Supabase
  remote_id: string | null; // UUID from Supabase
}

export interface Shift {
  id: number;
  operator_id: number;
  operator_name: string;
  start_timestamp: string;
  end_timestamp: string | null;
  status: "open" | "closed" | "pending_send";
  owner_id: number;
  record_count: number; // cached count for display
  is_synced: number; // 0 = pending, 1 = synced to Supabase
  remote_id: string | null; // UUID from Supabase
}

export interface Settings {
  id: number;
  owner_id: number;
  report_email: string;
  theme: "light" | "dark" | "system";
  is_synced: number; // 0 = pending, 1 = synced to Supabase
  remote_id: string | null; // UUID from Supabase
}

// Type for auth session stored in KV
export interface AuthSession {
  userId: number;
  userType: "owner" | "employee";
  name: string;
  lastname: string;
  ownerId: number; // the actual owner id (for employees, their owner's id)
}

// Type for the new record form
export interface RecordFormData {
  company: string;
  transport: string;
  plate: string;
  driver_lastname: string;
  container_type: string;
  container_qty: string;
  waste_type: string;
  remito_no: string;
  weight_in: string;
  observations: string;
}
