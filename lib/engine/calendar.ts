import { WEEKDAY_CODES, weekdayOf } from "./dates";
import type { BrandProcess, CalendarRule, ISODate, Weekday } from "./types";

/**
 * A brand-process's operating calendar. This is separate from any employee's
 * working schedule: it says when the client needs cover, not who works.
 */

export const ALL_DAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];
export const MON_TO_SAT: Weekday[] = [1, 2, 3, 4, 5, 6];

export const CALENDAR_PRESETS: Record<Exclude<CalendarRule, "CUSTOM">, { working_days: Weekday[]; open_on_holidays: boolean; label: string }> = {
  ALL_365: { working_days: ALL_DAYS, open_on_holidays: true, label: "365 days (incl. Sundays & public holidays)" },
  NO_PH: { working_days: ALL_DAYS, open_on_holidays: false, label: "Every day except public holidays" },
  NO_SUN_PH: { working_days: MON_TO_SAT, open_on_holidays: false, label: "Sundays & public holidays off" },
};

export const CALENDAR_RULE_LABELS: Record<CalendarRule, string> = {
  ALL_365: CALENDAR_PRESETS.ALL_365.label,
  NO_PH: CALENDAR_PRESETS.NO_PH.label,
  NO_SUN_PH: CALENDAR_PRESETS.NO_SUN_PH.label,
  CUSTOM: "Custom working days",
};

export type ClosedReason = "INACTIVE" | "OVERRIDE" | "NOT_A_WORKING_DAY" | "PUBLIC_HOLIDAY";

export interface DayRequirement {
  required: number;
  closedReason: ClosedReason | null;
}

/**
 * How many people a brand-process needs on a date.
 *
 * Precedence: inactive → 0; a date override (e.g. "2027-01-26": 0, or a sale
 * day "2027-01-30": 3) wins over everything; otherwise the weekday and
 * holiday rules decide whether it operates, and a weekday override
 * (e.g. "SAT": 3) adjusts the headcount on operating days.
 */
export function requirementOn(bp: BrandProcess, date: ISODate, isHoliday: boolean, brandActive = true): DayRequirement {
  if (!bp.active || !brandActive) return { required: 0, closedReason: "INACTIVE" };
  const overrides = bp.day_overrides ?? {};
  if (Object.prototype.hasOwnProperty.call(overrides, date)) {
    const n = sanitizeCount(overrides[date]);
    return { required: n, closedReason: n === 0 ? "OVERRIDE" : null };
  }
  const wd = weekdayOf(date);
  if (!bp.working_days.includes(wd)) return { required: 0, closedReason: "NOT_A_WORKING_DAY" };
  if (isHoliday && !bp.open_on_holidays) return { required: 0, closedReason: "PUBLIC_HOLIDAY" };
  const wkey = WEEKDAY_CODES[wd];
  const n = Object.prototype.hasOwnProperty.call(overrides, wkey) ? sanitizeCount(overrides[wkey]) : sanitizeCount(bp.min_staff);
  return { required: n, closedReason: n === 0 ? "OVERRIDE" : null };
}

function sanitizeCount(n: unknown): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Fill working_days / open_on_holidays from a preset, keeping custom values for CUSTOM. */
export function applyPreset(rule: CalendarRule, current: { working_days: Weekday[]; open_on_holidays: boolean }) {
  if (rule === "CUSTOM") return current;
  const p = CALENDAR_PRESETS[rule];
  return { working_days: [...p.working_days], open_on_holidays: p.open_on_holidays };
}

/** Name the preset that matches a calendar, or CUSTOM. */
export function detectRule(working_days: Weekday[], open_on_holidays: boolean): CalendarRule {
  const key = [...working_days].sort().join(",");
  for (const [rule, p] of Object.entries(CALENDAR_PRESETS)) {
    if ([...p.working_days].sort().join(",") === key && p.open_on_holidays === open_on_holidays) return rule as CalendarRule;
  }
  return "CUSTOM";
}
