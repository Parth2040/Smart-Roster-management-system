/**
 * Domain types for the roster engine.
 *
 * Field names deliberately match the Postgres column names (snake_case), so a
 * row read from Supabase *is* a domain object: there is no mapping layer to
 * get wrong. The engine itself never touches the database.
 */

/** ISO calendar date, e.g. "2027-01-14". Always interpreted as a plain date (no time zone). */
export type ISODate = string;
/** Month key, e.g. "2027-01". */
export type MonthKey = string;
/** 0 = Sunday … 6 = Saturday (same as Date#getUTCDay). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type Shift = "MORNING" | "GENERAL" | "EVENING";

/** Presets only: the engine reads working_days + open_on_holidays. */
export type CalendarRule = "ALL_365" | "NO_PH" | "NO_SUN_PH" | "CUSTOM";

export interface Pod {
  id: string;
  name: string;
  lead_id: string | null;
}

export interface Employee {
  id: string;
  name: string;
  pod_id: string | null;
  /** Weekly offs required per Monday–Sunday week. */
  offs_per_week: number;
  /** Maximum working days in a row. */
  max_consecutive: number;
  /** Soft preference for weekly-off weekdays. */
  preferred_off_days: Weekday[];
  /** Process ids this person can cover as a backup. */
  skills: string[];
  /** Hard ceiling on daily workload units (own brands + any cover). */
  capacity: number;
  /** Comp-off days available at the start of the month. */
  comp_off_balance: number;
  active: boolean;
}

export interface Process {
  id: string;
  code: string;
  name: string;
}

export interface Brand {
  id: string;
  name: string;
  pod_id: string | null;
  active: boolean;
}

/**
 * The operating calendar of one process for one brand. Coverage is always
 * measured per brand-process, never per brand.
 */
export interface BrandProcess {
  id: string;
  brand_id: string;
  process_id: string;
  calendar_rule: CalendarRule;
  /** Weekdays this process operates. */
  working_days: Weekday[];
  /** Whether it operates on public holidays. */
  open_on_holidays: boolean;
  /** Minimum people needed on an operating day. */
  min_staff: number;
  /**
   * Headcount overrides. Keys are weekday codes ("SAT") or ISO dates
   * ("2027-01-30"). A date key may also open (n > 0) or close (0) a day
   * outright; a weekday key only changes headcount on operating days.
   */
  day_overrides: Record<string, number>;
  shift: Shift;
  /** Daily workload units this process takes from whoever covers it. */
  effort: number;
  active: boolean;
}

export type AssignmentRole = "PRIMARY" | "BACKUP";

export interface Assignment {
  id: string;
  employee_id: string;
  brand_process_id: string;
  role: AssignmentRole;
}

export interface Holiday {
  id: string;
  date: ISODate;
  name: string;
}

export type LeaveType = "PLANNED" | "SICK" | "COMP_OFF";
export type LeaveStatus = "APPROVED" | "PENDING";

export interface Leave {
  id: string;
  employee_id: string;
  start_date: ISODate;
  end_date: ISODate;
  type: LeaveType;
  status: LeaveStatus;
  note: string;
}

/** Everything the engine needs to plan or check a month. */
export interface Config {
  pods: Pod[];
  employees: Employee[];
  processes: Process[];
  brands: Brand[];
  brand_processes: BrandProcess[];
  assignments: Assignment[];
  holidays: Holiday[];
  leaves: Leave[];
}

export type DayStatus = "WORK" | "WEEK_OFF" | "LEAVE" | "HOLIDAY" | "COMP_OFF";

export interface Entry {
  employee_id: string;
  date: ISODate;
  status: DayStatus;
  /** Brand-processes covered as a backup that day, on top of own PRIMARY work. */
  extra_cover: string[];
  /** Set when a person (not the generator) last changed this cell. */
  is_manual: boolean;
  /** Locked cells keep their status when the roster is regenerated or repaired. */
  locked: boolean;
  note: string;
}

export interface Roster {
  month: MonthKey;
  entries: Entry[];
  /**
   * Up to 14 entries from the end of the previous month, used only to check
   * consecutive working days across the month boundary. Never edited.
   */
  prev_tail?: Entry[];
}

export type Severity = "hard" | "soft" | "info";

export type IssueCode =
  // hard: the roster is not valid while these are open
  | "COVERAGE_GAP"
  | "UNDERSTAFFED"
  | "WORK_ON_LEAVE"
  | "NO_WEEKLY_OFF"
  | "MAX_CONSECUTIVE"
  | "SHIFT_CLASH"
  | "OVER_CAPACITY"
  | "UNSKILLED_COVER"
  | "COVER_WHILE_OFF"
  | "NOT_ROSTERED"
  | "INVALID_STATUS"
  // soft: preferences and good practice
  | "PREFERENCE_VIOLATED"
  | "UNFAIR_SUNDAYS"
  | "CROSS_POD_BACKUP"
  | "LEAVE_MISMATCH"
  | "COMP_OFF_OVERDRAWN"
  | "IDLE_WORKDAY"
  // info
  | "HOLIDAY_WORKED"
  | "PENDING_LEAVE";

export interface Issue {
  /** Stable identity, used to diff issues before and after a change. */
  key: string;
  code: IssueCode;
  severity: Severity;
  message: string;
  date?: ISODate;
  employee_ids: string[];
  brand_process_id?: string;
  brand_id?: string;
  /** Plain-language explanation of why it happened (who is off and why, etc.). */
  details: string[];
}

/** Problems with the setup itself, found before any roster exists. */
export type SetupIssueCode =
  | "NO_OWNER"
  | "STRUCTURAL_SHORTAGE"
  | "PRIMARY_SHIFT_CLASH"
  | "PRIMARY_OVERLOAD"
  | "NO_BACKUP_POSSIBLE"
  | "UNKNOWN_REFERENCE"
  | "POD_LEAD_MISMATCH";

export interface SetupIssue {
  key: string;
  code: SetupIssueCode;
  severity: Severity;
  message: string;
  brand_process_id?: string;
  employee_id?: string;
}

export type Action =
  | { type: "ADD_COVER"; employee_id: string; date: ISODate; brand_process_id: string }
  | { type: "REMOVE_COVER"; employee_id: string; date: ISODate; brand_process_id: string }
  | { type: "MOVE_OFF"; employee_id: string; from: ISODate; to: ISODate }
  | { type: "SET_STATUS"; employee_id: string; date: ISODate; status: DayStatus };

export interface Suggestion {
  id: string;
  title: string;
  rationale: string;
  actions: Action[];
  /** Issues that disappear when this is applied. */
  resolves: Issue[];
  /** Issues that this suggestion creates. */
  introduces: Issue[];
  /** Lower is better. */
  score: number;
}

export interface IssueDiff {
  added: Issue[];
  resolved: Issue[];
  unchanged: Issue[];
}

/** One line in the generator's decision log, shown to the manager. */
export interface PlanNote {
  date?: ISODate;
  employee_id?: string;
  brand_process_id?: string;
  kind: "WEEK_OFF" | "BACKUP" | "MOVE_OFF" | "RELEASE" | "UNRESOLVED" | "FIXED";
  message: string;
}
