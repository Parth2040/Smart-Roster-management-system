import { Context } from "./context";
import { addDays, formatDate, WEEKDAY_LABELS, weekdayOf } from "./dates";
import { describeStatus, fmt, RosterModel, TIER_LABEL } from "./model";
import { weekRequirement } from "./rules";
import type { Config, ISODate, Issue, IssueCode, Roster, Severity } from "./types";

/**
 * The validator. It checks ANY roster (generated, hand-edited or produced by a
 * suggested fix) against the current setup. It never assumes the generator
 * got things right: every roster goes through this same function.
 */

export const SEVERITY: Record<IssueCode, Severity> = {
  COVERAGE_GAP: "hard",
  UNDERSTAFFED: "hard",
  WORK_ON_LEAVE: "hard",
  NO_WEEKLY_OFF: "hard",
  MAX_CONSECUTIVE: "hard",
  SHIFT_CLASH: "hard",
  OVER_CAPACITY: "hard",
  UNSKILLED_COVER: "hard",
  COVER_WHILE_OFF: "hard",
  NOT_ROSTERED: "hard",
  INVALID_STATUS: "hard",
  PREFERENCE_VIOLATED: "soft",
  UNFAIR_SUNDAYS: "soft",
  CROSS_POD_BACKUP: "soft",
  LEAVE_MISMATCH: "soft",
  COMP_OFF_OVERDRAWN: "soft",
  IDLE_WORKDAY: "soft",
  HOLIDAY_WORKED: "info",
  PENDING_LEAVE: "info",
};

export const ISSUE_TITLES: Record<IssueCode, string> = {
  COVERAGE_GAP: "Coverage gap",
  UNDERSTAFFED: "Understaffed",
  WORK_ON_LEAVE: "Working on approved leave",
  NO_WEEKLY_OFF: "Missing weekly off",
  MAX_CONSECUTIVE: "Too many days in a row",
  SHIFT_CLASH: "Shift clash",
  OVER_CAPACITY: "Over capacity",
  UNSKILLED_COVER: "Untrained cover",
  COVER_WHILE_OFF: "Cover while off",
  NOT_ROSTERED: "Not rostered",
  INVALID_STATUS: "Invalid entry",
  PREFERENCE_VIOLATED: "Preference not met",
  UNFAIR_SUNDAYS: "Uneven Sundays off",
  CROSS_POD_BACKUP: "Cross-pod backup",
  LEAVE_MISMATCH: "Leave not on record",
  COMP_OFF_OVERDRAWN: "Comp-off overdrawn",
  IDLE_WORKDAY: "Working with nothing open",
  HOLIDAY_WORKED: "Worked a public holiday",
  PENDING_LEAVE: "Pending leave request",
};

const SEVERITY_ORDER: Record<Severity, number> = { hard: 0, soft: 1, info: 2 };

export interface ValidationResult {
  issues: Issue[];
  ctx: Context;
  model: RosterModel;
}

export function validateRoster(config: Config, roster: Roster): Issue[] {
  return validateWithContext(config, roster).issues;
}

export function validateWithContext(config: Config, roster: Roster, ctxIn?: Context): ValidationResult {
  const ctx = ctxIn ?? new Context(config, roster.month);
  const model = new RosterModel(ctx, roster.entries, roster.prev_tail ?? []);
  return { issues: validateModel(ctx, model), ctx, model };
}

export function validateModel(ctx: Context, model: RosterModel): Issue[] {
  const issues: Issue[] = [];
  const add = (code: IssueCode, key: string, message: string, extra: Partial<Issue> = {}) =>
    issues.push({ key: `${code}|${key}`, code, severity: SEVERITY[code], message, employee_ids: [], details: [], ...extra });
  const name = (id: string) => ctx.employeeName(id);
  const brandOf = (bpId: string) => ctx.bpById.get(bpId)?.brand_id;
  const activeBp = new Set(ctx.bps.map((b) => b.id));

  // ── Per employee, per day ──────────────────────────────────────────────
  for (const emp of ctx.employees) {
    const missing = ctx.days.filter((d) => !model.entry(emp.id, d));
    if (missing.length > 0) {
      add("NOT_ROSTERED", emp.id, `${emp.name} has no roster entry for ${missing.length} day(s), starting ${formatDate(missing[0])}.`, {
        date: missing[0],
        employee_ids: [emp.id],
        details: ["They were probably added or re-activated after this roster was generated. Use “Repair roster” to plan them in without rebuilding everyone else."],
      });
    }

    const pendingSeen = new Map<string, ISODate[]>();
    let compOffUsed = 0;
    let holidaysWorked = 0;

    for (const d of ctx.days) {
      const en = model.entry(emp.id, d);
      if (!en) continue;
      const leave = ctx.approvedLeave(emp.id, d);

      if (en.status === "HOLIDAY" && !ctx.isHoliday(d)) {
        add("INVALID_STATUS", `${emp.id}|${d}`, `${emp.name} is marked on public holiday on ${formatDate(d)}, which is not a public holiday.`, {
          date: d,
          employee_ids: [emp.id],
        });
      }
      for (const bp of en.extra_cover) {
        if (!activeBp.has(bp)) {
          add("INVALID_STATUS", `${emp.id}|${d}|${bp}`, `${emp.name} is set to cover ${ctx.bpLabel(bp)} on ${formatDate(d)}, but that brand-process is inactive or deleted.`, {
            date: d,
            employee_ids: [emp.id],
            brand_process_id: bp,
          });
        }
      }
      if (en.status !== "WORK" && en.extra_cover.length > 0) {
        add("COVER_WHILE_OFF", `${emp.id}|${d}`, `${emp.name} is ${describeStatus(en.status, leave?.type)} on ${formatDate(d)} but is still listed as backup for ${en.extra_cover.map((b) => ctx.bpLabel(b)).join(", ")}.`, {
          date: d,
          employee_ids: [emp.id],
        });
      }

      if (leave && en.status === "WORK") {
        add("WORK_ON_LEAVE", `${emp.id}|${d}`, `${emp.name} is rostered to work on ${formatDate(d)} but has approved ${leave.type.toLowerCase().replace("_", "-")} leave.`, {
          date: d,
          employee_ids: [emp.id],
          details: [`Leave ${formatDate(leave.start_date)} – ${formatDate(leave.end_date)}${leave.note ? ` (${leave.note})` : ""}.`],
        });
      }
      if (!leave && (en.status === "LEAVE" || en.status === "COMP_OFF")) {
        add("LEAVE_MISMATCH", `${emp.id}|${d}`, `${emp.name} is marked ${en.status === "LEAVE" ? "on leave" : "on comp-off"} on ${formatDate(d)} without an approved leave on record.`, {
          date: d,
          employee_ids: [emp.id],
          details: ["Record the leave under Leaves so it survives a regenerate, or set the day back to working."],
        });
      }
      const pending = ctx.pendingLeave(emp.id, d);
      if (pending && en.status === "WORK") {
        const list = pendingSeen.get(pending.id) ?? [];
        list.push(d);
        pendingSeen.set(pending.id, list);
      }
      if (en.status === "COMP_OFF") compOffUsed++;

      if (en.status !== "WORK") continue;

      const open = model.openWork(emp.id, d);
      for (const bp of en.extra_cover) {
        if (!activeBp.has(bp)) continue;
        if (!ctx.isSkilled(emp.id, bp)) {
          add("UNSKILLED_COVER", `${emp.id}|${d}|${bp}`, `${emp.name} covers ${ctx.bpLabel(bp)} on ${formatDate(d)} without the ${ctx.processById.get(ctx.bpById.get(bp)!.process_id)?.code} skill.`, {
            date: d,
            employee_ids: [emp.id],
            brand_process_id: bp,
            brand_id: brandOf(bp),
          });
        }
        const pod = ctx.brandPodOf(bp);
        if (pod && emp.pod_id && pod !== emp.pod_id && ctx.required(bp, d) > 0) {
          add("CROSS_POD_BACKUP", `${emp.id}|${d}|${bp}`, `${emp.name} (${ctx.podNameById.get(emp.pod_id) ?? "another pod"}) covers ${ctx.bpLabel(bp)} on ${formatDate(d)}, which belongs to ${ctx.podNameById.get(pod) ?? "another pod"}.`, {
            date: d,
            employee_ids: [emp.id],
            brand_process_id: bp,
            brand_id: brandOf(bp),
          });
        }
      }
      const shifts = model.shifts(emp.id, d);
      if (shifts.size > 1) {
        add("SHIFT_CLASH", `${emp.id}|${d}`, `${emp.name} is on ${[...shifts].map((s) => s.toLowerCase()).join(" and ")} shifts on ${formatDate(d)}.`, {
          date: d,
          employee_ids: [emp.id],
          details: open.map((bp) => `${ctx.bpLabel(bp)}: ${ctx.bpById.get(bp)!.shift.toLowerCase()} shift`),
        });
      }
      const load = model.load(emp.id, d);
      if (load > emp.capacity + 1e-9) {
        add("OVER_CAPACITY", `${emp.id}|${d}`, `${emp.name} has ${fmt(load)} units of work on ${formatDate(d)} (limit ${fmt(emp.capacity)}).`, {
          date: d,
          employee_ids: [emp.id],
          details: open.map((bp) => `${ctx.bpLabel(bp)}: ${fmt(ctx.bpById.get(bp)!.effort)}`),
        });
      }
      if (ctx.isHoliday(d)) {
        holidaysWorked++;
        add("HOLIDAY_WORKED", `${emp.id}|${d}`, `${emp.name} works on ${ctx.holidays.get(d)!.name} (${formatDate(d)}) and earns a comp-off.`, {
          date: d,
          employee_ids: [emp.id],
        });
      }
      if (open.length === 0 && ctx.primaryOf(emp.id).length > 0) {
        add("IDLE_WORKDAY", `${emp.id}|${d}`, `${emp.name} is working on ${formatDate(d)}, but none of their brands operate that day and they cover nothing.`, {
          date: d,
          employee_ids: [emp.id],
        });
      }
    }

    for (const [leaveId, dates] of pendingSeen) {
      add("PENDING_LEAVE", `${emp.id}|${leaveId}`, `${emp.name} has a pending leave request (${dates.length} day(s) from ${formatDate(dates[0])}); the roster assumes they work.`, {
        date: dates[0],
        employee_ids: [emp.id],
        details: ["Approve the leave to have the roster re-planned around it, or reject it."],
      });
    }
    if (compOffUsed > emp.comp_off_balance + holidaysWorked) {
      add("COMP_OFF_OVERDRAWN", emp.id, `${emp.name} takes ${compOffUsed} comp-off day(s) but has only ${emp.comp_off_balance + holidaysWorked} available (${emp.comp_off_balance} balance + ${holidaysWorked} earned this month).`, {
        employee_ids: [emp.id],
      });
    }

    // Weekly offs
    if (missing.length === 0) {
      for (const week of ctx.weeks) {
        const req = weekRequirement(ctx, model, emp, week);
        if (req.have < req.required) {
          add("NO_WEEKLY_OFF", `${emp.id}|${week.monday}`, `${emp.name} has ${req.have} of ${req.required} weekly off(s) in the week of ${formatDate(week.monday)}.`, {
            date: week.days[0],
            employee_ids: [emp.id],
          });
        }
      }
    }

    // Consecutive working days (including last month's tail)
    for (const run of model.workRuns(emp.id)) {
      if (run.length <= emp.max_consecutive) continue;
      const breach = addDays(run.start, emp.max_consecutive);
      const date = breach < ctx.days[0] ? ctx.days[0] : breach;
      add("MAX_CONSECUTIVE", `${emp.id}|${run.start}`, `${emp.name} works ${run.length} days in a row (${formatDate(run.start)} – ${formatDate(run.end)}); the limit is ${emp.max_consecutive}.`, {
        date,
        employee_ids: [emp.id],
        details: run.start < ctx.days[0] ? ["The run started last month."] : [],
      });
    }

    // Preferred weekly-off days (soft)
    const pref = emp.preferred_off_days ?? [];
    if (pref.length > 0 && missing.length === 0) {
      let considered = 0;
      const missed: string[] = [];
      for (const week of ctx.weeks) {
        const offs = week.days.filter((d) => model.status(emp.id, d) === "WEEK_OFF");
        if (offs.length === 0) continue;
        const prefDays = week.days.filter((d) => pref.includes(weekdayOf(d)));
        if (prefDays.length === 0) continue;
        if (prefDays.every((d) => model.status(emp.id, d) !== "WORK" && model.status(emp.id, d) !== "WEEK_OFF")) continue;
        considered++;
        const honoured = offs.some((d) => pref.includes(weekdayOf(d)));
        if (!honoured) missed.push(`Week of ${formatDate(week.monday)}: off on ${offs.map(formatDate).join(", ")} instead.`);
      }
      if (missed.length > 0) {
        add("PREFERENCE_VIOLATED", emp.id, `${emp.name} prefers ${pref.map((p) => WEEKDAY_LABELS[p]).join("/")} off; met in ${considered - missed.length} of ${considered} week(s).`, {
          employee_ids: [emp.id],
          details: [...missed, "Preferences give way to required coverage and the consecutive-days limit."],
        });
      }
    }
  }

  // ── Coverage per brand-process per day ─────────────────────────────────
  for (const bp of ctx.bps) {
    const owners = ctx.ownersOf(bp.id);
    for (const d of ctx.days) {
      const required = ctx.required(bp.id, d);
      if (required === 0) continue;
      const staffList = model.staffList(bp.id, d);
      if (staffList.length >= required) continue;
      const details: string[] = [];
      if (owners.length === 0) details.push("No one is assigned as owner (PRIMARY) of this brand-process.");
      for (const o of owners) {
        const st = model.status(o, d);
        details.push(`${name(o)} (owner): ${describeStatus(st, ctx.approvedLeave(o, d)?.type)}${st === "WEEK_OFF" && model.entry(o, d)?.locked ? " (locked by a manager)" : ""}.`);
      }
      for (const s of staffList) if (!owners.includes(s)) details.push(`${name(s)}: covering as backup.`);
      const candidates = model.backupCandidates(bp.id, d);
      if (candidates.length > 0) {
        details.push(`Could cover: ${candidates.slice(0, 3).map((c) => `${name(c.employee_id)} (${TIER_LABEL[c.tier]})`).join(", ")}.`);
      } else {
        const blockers = model.coverBlockers(bp.id, d);
        if (blockers.length === 0) details.push(`Nobody else is trained for ${ctx.processById.get(bp.process_id)?.code}.`);
        else details.push(`Nobody trained is free: ${blockers.slice(0, 5).map((b) => `${name(b.employee_id)} is ${b.reason}`).join("; ")}.`);
      }
      const label = ctx.bpLabel(bp.id);
      const gap = staffList.length === 0;
      add(gap ? "COVERAGE_GAP" : "UNDERSTAFFED", `${bp.id}|${d}`, gap ? `${label} has nobody working on ${formatDate(d)} (needs ${required}).` : `${label} has ${staffList.length} of ${required} people on ${formatDate(d)}.`, {
        date: d,
        employee_ids: owners,
        brand_process_id: bp.id,
        brand_id: bp.brand_id,
        details,
      });
    }
  }

  // ── Sunday fairness among people sharing a process ─────────────────────
  const seenGroups = new Set<string>();
  for (const bp of ctx.bps) {
    const owners = ctx.ownersOf(bp.id).filter((o) => {
      // Only people who asked for Sundays can be treated unfairly on them.
      return (ctx.employeeById.get(o)!.preferred_off_days ?? []).includes(0);
    });
    if (owners.length < 2) continue;
    const sundays = ctx.days.filter((d) => weekdayOf(d) === 0 && ctx.required(bp.id, d) > 0);
    if (sundays.length < 2) continue;
    const group = owners.join(",");
    if (seenGroups.has(group)) continue;
    seenGroups.add(group);
    const counts = owners.map((o) => ({ o, n: sundays.filter((d) => model.status(o, d) === "WEEK_OFF").length }));
    const max = Math.max(...counts.map((c) => c.n));
    const min = Math.min(...counts.map((c) => c.n));
    if (max - min >= 2) {
      add("UNFAIR_SUNDAYS", group, `Sundays off are uneven on ${ctx.bpLabel(bp.id)}: ${counts.map((c) => `${name(c.o)} ${c.n}`).join(", ")}.`, {
        employee_ids: owners,
        brand_process_id: bp.id,
        brand_id: bp.brand_id,
      });
    }
  }

  return sortIssues(issues);
}

export function sortIssues(issues: Issue[]): Issue[] {
  return issues.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
      a.code.localeCompare(b.code) ||
      a.key.localeCompare(b.key),
  );
}

export function countIssues(issues: Issue[]): Record<Severity, number> {
  const out: Record<Severity, number> = { hard: 0, soft: 0, info: 0 };
  for (const i of issues) out[i.severity]++;
  return out;
}
