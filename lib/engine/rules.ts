import type { Context } from "./context";
import { addDays, type WeekBlock } from "./dates";
import type { RosterModel } from "./model";
import type { Employee, ISODate } from "./types";

/**
 * The weekly-off rule, shared by the generator and the validator so they can
 * never disagree about it.
 *
 * Weeks run Monday–Sunday.
 * - A full week inside the month needs `offs_per_week` weekly offs.
 * - The partial week at the START of a month counts last month's days too when
 *   last month's roster is known; otherwise it needs an off only if at least
 *   4 of its days fall in this month.
 * - The partial week at the END of a month is left to next month's roster,
 *   which reads this month's tail. The max-consecutive-days rule still
 *   protects the employee in the meantime.
 * - Days on leave, comp-off or a public holiday are not available for a
 *   weekly off, so a week that is mostly leave needs fewer offs.
 */
export interface WeekRequirement {
  required: number;
  have: number;
  /** In-month days still available to place an off on (status WORK). */
  candidates: ISODate[];
}

const NOT_AVAILABLE = new Set(["LEAVE", "COMP_OFF", "HOLIDAY"]);

export function weekRequirement(ctx: Context, model: RosterModel, emp: Employee, week: WeekBlock): WeekRequirement {
  const first = ctx.days[0];
  const isStart = week.monday < first;
  const tailDays: ISODate[] = [];
  if (isStart) for (let d = week.monday; d < first; d = addDays(d, 1)) tailDays.push(d);
  const tailKnown = isStart && tailDays.every((d) => model.statusAt(emp.id, d) !== undefined);

  let base: number;
  if (week.full) base = emp.offs_per_week;
  else if (isStart) base = tailKnown || week.days.length >= 4 ? emp.offs_per_week : 0;
  else base = 0;

  const counted = tailKnown ? [...tailDays, ...week.days] : week.days;
  let have = 0;
  let available = 0;
  for (const d of counted) {
    const st = model.statusAt(emp.id, d);
    if (st === "WEEK_OFF") have++;
    if (st !== undefined && !NOT_AVAILABLE.has(st)) available++;
  }
  const candidates = week.days.filter((d) => model.status(emp.id, d) === "WORK");
  return { required: Math.max(0, Math.min(base, available)), have, candidates };
}
