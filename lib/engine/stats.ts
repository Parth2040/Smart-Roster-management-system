import type { Context } from "./context";
import { weekdayOf } from "./dates";
import type { RosterModel } from "./model";
import type { DayStatus, ISODate, Issue } from "./types";

export interface CoverageCell {
  required: number;
  staffed: number;
  staff: string[];
  /** Of `staff`, those covering as backup. */
  backups: string[];
}

/** brand-process id → date → staffed vs required. */
export function coverageMatrix(ctx: Context, model: RosterModel): Record<string, Record<ISODate, CoverageCell>> {
  const out: Record<string, Record<ISODate, CoverageCell>> = {};
  for (const bp of ctx.bps) {
    const row: Record<ISODate, CoverageCell> = {};
    for (const d of ctx.days) {
      const staff = model.staffList(bp.id, d);
      row[d] = {
        required: ctx.required(bp.id, d),
        staffed: staff.length,
        staff,
        backups: staff.filter((s) => !ctx.isPrimary(s, bp.id)),
      };
    }
    out[bp.id] = row;
  }
  return out;
}

export interface EmployeeStats {
  employee_id: string;
  counts: Record<DayStatus, number>;
  sundaysOff: number;
  backupDays: number;
  holidaysWorked: number;
}

export interface RosterSummary {
  slotsRequired: number;
  slotsMet: number;
  coveragePct: number;
  daysFullyCovered: number;
  issueCounts: { hard: number; soft: number; info: number };
  compOffsEarned: number;
  backupAssignments: number;
  employees: EmployeeStats[];
}

export function summarize(ctx: Context, model: RosterModel, issues: Issue[]): RosterSummary {
  let slotsRequired = 0;
  let slotsMet = 0;
  let daysFullyCovered = 0;
  for (const d of ctx.days) {
    let dayOk = true;
    for (const bp of ctx.bps) {
      const r = ctx.required(bp.id, d);
      if (r === 0) continue;
      const s = model.staff(bp.id, d);
      slotsRequired += r;
      slotsMet += Math.min(r, s);
      if (s < r) dayOk = false;
    }
    if (dayOk) daysFullyCovered++;
  }
  const employees: EmployeeStats[] = ctx.employees.map((e) => {
    const counts: Record<DayStatus, number> = { WORK: 0, WEEK_OFF: 0, LEAVE: 0, HOLIDAY: 0, COMP_OFF: 0 };
    let sundaysOff = 0;
    let backupDays = 0;
    let holidaysWorked = 0;
    for (const d of ctx.days) {
      const en = model.entry(e.id, d);
      if (!en) continue;
      counts[en.status]++;
      if (en.status === "WEEK_OFF" && weekdayOf(d) === 0) sundaysOff++;
      if (en.status === "WORK" && en.extra_cover.length > 0) backupDays++;
      if (en.status === "WORK" && ctx.isHoliday(d)) holidaysWorked++;
    }
    return { employee_id: e.id, counts, sundaysOff, backupDays, holidaysWorked };
  });
  const issueCounts = { hard: 0, soft: 0, info: 0 };
  for (const i of issues) issueCounts[i.severity]++;
  return {
    slotsRequired,
    slotsMet,
    coveragePct: slotsRequired === 0 ? 100 : Math.round((slotsMet / slotsRequired) * 1000) / 10,
    daysFullyCovered,
    issueCounts,
    compOffsEarned: employees.reduce((n, e) => n + e.holidaysWorked, 0),
    backupAssignments: employees.reduce((n, e) => n + e.backupDays, 0),
    employees,
  };
}
