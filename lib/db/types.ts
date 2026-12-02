import type { Assignment, Brand, BrandProcess, Employee, Entry, Holiday, Leave, MonthKey, Pod, Process } from "../engine/types";

export type RosterStatus = "DRAFT" | "PUBLISHED";

export interface RosterRow {
  id: string;
  month: MonthKey;
  status: RosterStatus;
  version: number;
  generated_at: string;
  updated_at: string;
  published_at: string | null;
  publish_note: string;
}

export interface EntryRow extends Entry {
  roster_id: string;
}

export interface ChangeRow {
  id: string;
  roster_id: string;
  at: string;
  kind: string;
  summary: string;
  details: Record<string, unknown>;
  hard_before: number;
  hard_after: number;
  after_publish: boolean;
}

/** Table name → row type. Rows are the engine's domain objects (same field names). */
export interface Tables {
  pods: Pod;
  employees: Employee;
  processes: Process;
  brands: Brand;
  brand_processes: BrandProcess;
  assignments: Assignment;
  holidays: Holiday;
  leaves: Leave;
  rosters: RosterRow;
  roster_entries: EntryRow;
  roster_changes: ChangeRow;
}

export type Table = keyof Tables;
export type Filter = Record<string, string | number | boolean | null>;

/** Primary key columns per table (used for upserts). */
export const PRIMARY_KEYS: Record<Table, string[]> = {
  pods: ["id"],
  employees: ["id"],
  processes: ["id"],
  brands: ["id"],
  brand_processes: ["id"],
  assignments: ["id"],
  holidays: ["id"],
  leaves: ["id"],
  rosters: ["id"],
  roster_entries: ["roster_id", "employee_id", "date"],
  roster_changes: ["id"],
};

/** Order to insert tables (parents first); delete in reverse. */
export const TABLE_ORDER: Table[] = [
  "pods",
  "employees",
  "processes",
  "brands",
  "brand_processes",
  "assignments",
  "holidays",
  "leaves",
  "rosters",
  "roster_entries",
  "roster_changes",
];

/**
 * Minimal storage interface. Two implementations: Supabase (production) and
 * an in-memory store that can persist to a local JSON file (development, or a
 * demo deployment without a database).
 */
export interface Store {
  readonly kind: "supabase" | "file" | "memory";
  select<T extends Table>(table: T, filter?: Filter): Promise<Tables[T][]>;
  insert<T extends Table>(table: T, rows: Tables[T][]): Promise<void>;
  upsert<T extends Table>(table: T, rows: Tables[T][]): Promise<void>;
  update<T extends Table>(table: T, filter: Filter, patch: Partial<Tables[T]>): Promise<void>;
  remove<T extends Table>(table: T, filter: Filter): Promise<void>;
  /** Delete every row of a table. */
  clear(table: Table): Promise<void>;
}
