import { applyActions } from "./apply";
import { Context } from "./context";
import { formatDate, WEEKDAY_LABELS, weekdayOf } from "./dates";
import { diffIssues } from "./impact";
import { RosterModel, TIER_LABEL } from "./model";
import { validateModel } from "./validate";
import type { Action, Config, ISODate, Issue, Roster, Suggestion } from "./types";

/**
 * Suggested fixes for one issue. Each candidate is applied to a copy of the
 * roster and run through the full validator, so a suggestion always states
 * exactly what it resolves and what (if anything) it breaks.
 */

export interface SuggestResult {
  issue: Issue | null;
  suggestions: Suggestion[];
  /** Things only a person can decide (shown when no automatic fix works, and as context). */
  manualOptions: string[];
}

interface Candidate {
  title: string;
  rationale: string;
  actions: Action[];
  baseCost: number;
}

const MAX_SUGGESTIONS = 5;

export function suggestFixes(config: Config, roster: Roster, issueKey: string): SuggestResult {
  const ctx = new Context(config, roster.month);
  const model = new RosterModel(ctx, roster.entries, roster.prev_tail ?? []);
  const before = validateModel(ctx, model);
  const issue = before.find((i) => i.key === issueKey) ?? null;
  if (!issue) return { issue: null, suggestions: [], manualOptions: ["This issue is no longer present in the roster."] };

  const candidates = buildCandidates(ctx, model, issue);
  const suggestions: Suggestion[] = [];
  const seen = new Set<string>();
  const targetStaffBefore = issue.brand_process_id && issue.date ? model.staff(issue.brand_process_id, issue.date) : 0;

  for (const c of candidates) {
    const sig = JSON.stringify(c.actions);
    if (seen.has(sig)) continue;
    seen.add(sig);
    const next = applyActions(roster, c.actions);
    const nextModel = new RosterModel(ctx, next.entries, next.prev_tail ?? []);
    const after = validateModel(ctx, nextModel);
    const diff = diffIssues(before, after);
    const resolvesTarget = !after.some((i) => i.key === issue.key);
    const improves =
      resolvesTarget || (issue.brand_process_id && issue.date ? nextModel.staff(issue.brand_process_id, issue.date) > targetStaffBefore : false);
    if (!improves) continue;
    const newHard = diff.added.filter((i) => i.severity === "hard").length;
    const newSoft = diff.added.filter((i) => i.severity === "soft").length;
    const fixedHard = diff.resolved.filter((i) => i.severity === "hard").length;
    suggestions.push({
      id: `s${suggestions.length + 1}`,
      title: c.title,
      rationale: c.rationale,
      actions: c.actions,
      resolves: diff.resolved,
      introduces: diff.added.filter((i) => i.severity !== "info"),
      score: (resolvesTarget ? 0 : 400) + newHard * 1000 + newSoft * 15 - fixedHard * 40 + c.baseCost,
    });
  }
  suggestions.sort((a, b) => a.score - b.score || a.title.localeCompare(b.title));
  return { issue, suggestions: suggestions.slice(0, MAX_SUGGESTIONS), manualOptions: manualOptions(ctx, model, issue) };
}

function buildCandidates(ctx: Context, model: RosterModel, issue: Issue): Candidate[] {
  const out: Candidate[] = [];
  const name = (id: string) => ctx.employeeName(id);
  const emp = issue.employee_ids[0];
  const d = issue.date;

  switch (issue.code) {
    case "COVERAGE_GAP":
    case "UNDERSTAFFED": {
      const bp = issue.brand_process_id!;
      const day = d!;
      const shortage = model.shortfall(bp, day);
      const label = ctx.bpLabel(bp);
      const backups = model.backupCandidates(bp, day);
      for (const c of backups.slice(0, 4)) {
        out.push({
          title: `${name(c.employee_id)} covers ${label} on ${formatDate(day)}`,
          rationale: `${TIER_LABEL[c.tier]}; already working that day with ${c.load} of ${ctx.employeeById.get(c.employee_id)!.capacity} workload units used.`,
          actions: [{ type: "ADD_COVER", employee_id: c.employee_id, date: day, brand_process_id: bp }],
          baseCost: c.tier * 10 + c.load,
        });
      }
      if (shortage > 1 && backups.length > 1) {
        const team = pickTeam(model, bp, day, shortage);
        if (team.length > 1) {
          out.push({
            title: `${team.map(name).join(" + ")} cover ${label} on ${formatDate(day)}`,
            rationale: `Fills ${team.length} of the ${shortage} missing places in one step.`,
            actions: team.map((e) => ({ type: "ADD_COVER" as const, employee_id: e, date: day, brand_process_id: bp })),
            baseCost: 5,
          });
        }
      }
      // Bring someone back from a weekly off by moving it within the week.
      const owners = ctx.ownersOf(bp);
      const skilled = ctx.employees.map((e) => e.id).filter((id) => !owners.includes(id) && ctx.isSkilled(id, bp));
      for (const person of [...owners, ...skilled]) {
        const en = model.entry(person, day);
        if (!en || en.status !== "WEEK_OFF") continue;
        const isOwner = owners.includes(person);
        for (const to of weekOf(ctx, day)) {
          if (to === day || model.status(person, to) !== "WORK") continue;
          const base: Action[] = [{ type: "MOVE_OFF", employee_id: person, from: day, to }];
          if (!isOwner) base.push({ type: "ADD_COVER", employee_id: person, date: day, brand_process_id: bp });
          out.push({
            title: `Move ${name(person)}'s weekly off from ${formatDate(day)} to ${formatDate(to)}`,
            rationale: `${name(person)} ${isOwner ? "owns" : "is trained for"} ${label}; the off stays in the same week.${ctx.employeeById.get(person)!.preferred_off_days.includes(weekdayOf(day)) ? ` Note: ${WEEKDAY_LABELS[weekdayOf(day)]} is their preferred day off.` : ""}`,
            actions: withBackfill(ctx, model, base, person, to),
            baseCost: isOwner ? 20 : 35,
          });
        }
      }
      break;
    }
    case "WORK_ON_LEAVE": {
      const leave = ctx.approvedLeave(emp, d!);
      const status = leave?.type === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
      out.push({
        title: `Mark ${name(emp)} ${status === "LEAVE" ? "on leave" : "on comp-off"} on ${formatDate(d!)}`,
        rationale: "Approved leave is a hard constraint. Backups are added for anything this leaves short.",
        actions: withBackfill(ctx, model, [{ type: "SET_STATUS", employee_id: emp, date: d!, status }], emp, d!),
        baseCost: 0,
      });
      break;
    }
    case "NO_WEEKLY_OFF":
    case "MAX_CONSECUTIVE": {
      const days = issue.code === "NO_WEEKLY_OFF" ? weekOf(ctx, d!) : runDays(ctx, model, emp, d!);
      for (const day of days) {
        if (model.status(emp, day) !== "WORK") continue;
        out.push({
          title: `Give ${name(emp)} a weekly off on ${formatDate(day)}`,
          rationale: "Backups are added for anything this leaves short.",
          actions: withBackfill(ctx, model, [{ type: "SET_STATUS", employee_id: emp, date: day, status: "WEEK_OFF" }], emp, day),
          baseCost: ctx.employeeById.get(emp)!.preferred_off_days.includes(weekdayOf(day)) ? 0 : 5,
        });
      }
      break;
    }
    case "OVER_CAPACITY":
    case "SHIFT_CLASH":
    case "UNSKILLED_COVER":
    case "CROSS_POD_BACKUP":
    case "COVER_WHILE_OFF":
    case "INVALID_STATUS": {
      const en = model.entry(emp, d!);
      if (!en) break;
      const covers = issue.brand_process_id ? [issue.brand_process_id] : en.extra_cover;
      for (const bp of covers) {
        const remove: Action = { type: "REMOVE_COVER", employee_id: emp, date: d!, brand_process_id: bp };
        const trial = model.clone();
        trial.removeCover(emp, d!, bp);
        const [alt] = trial.backupCandidates(bp, d!, [emp]);
        if (alt && trial.shortfall(bp, d!) > 0) {
          out.push({
            title: `Hand ${ctx.bpLabel(bp)} on ${formatDate(d!)} from ${name(emp)} to ${name(alt.employee_id)}`,
            rationale: `${name(alt.employee_id)} is a ${TIER_LABEL[alt.tier]} backup with room in their day.`,
            actions: [remove, { type: "ADD_COVER", employee_id: alt.employee_id, date: d!, brand_process_id: bp }],
            baseCost: alt.tier * 10,
          });
        }
        out.push({
          title: `Remove ${name(emp)}'s cover of ${ctx.bpLabel(bp)} on ${formatDate(d!)}`,
          rationale: "Only safe if the brand-process is still staffed without them; the check below shows the effect.",
          actions: [remove],
          baseCost: 15,
        });
      }
      if (issue.code === "SHIFT_CLASH" && en.extra_cover.length === 0) {
        // Clash between the person's own processes: a setup problem, not a roster one.
      }
      break;
    }
    case "LEAVE_MISMATCH": {
      out.push({
        title: `Set ${name(emp)} back to working on ${formatDate(d!)}`,
        rationale: "There is no approved leave for this day.",
        actions: [{ type: "SET_STATUS", employee_id: emp, date: d!, status: "WORK" }],
        baseCost: 0,
      });
      break;
    }
    case "IDLE_WORKDAY": {
      out.push({
        title: `Mark ${name(emp)} off on ${formatDate(d!)}`,
        rationale: "None of their brands operate that day.",
        actions: [{ type: "SET_STATUS", employee_id: emp, date: d!, status: "WEEK_OFF" }],
        baseCost: 0,
      });
      break;
    }
    case "PREFERENCE_VIOLATED": {
      const e = ctx.employeeById.get(emp)!;
      for (const week of ctx.weeks) {
        const offs = week.days.filter((day) => model.status(emp, day) === "WEEK_OFF");
        if (offs.length === 0 || offs.some((day) => e.preferred_off_days.includes(weekdayOf(day)))) continue;
        for (const to of week.days.filter((day) => e.preferred_off_days.includes(weekdayOf(day)) && model.status(emp, day) === "WORK")) {
          out.push({
            title: `Move ${e.name}'s weekly off from ${formatDate(offs[0])} to ${formatDate(to)}`,
            rationale: `Matches their preferred ${WEEKDAY_LABELS[weekdayOf(to)]} off; backups are added for anything this leaves short.`,
            actions: withBackfill(ctx, model, [{ type: "MOVE_OFF", employee_id: emp, from: offs[0], to }], emp, to),
            baseCost: 10,
          });
        }
      }
      break;
    }
    default:
      break;
  }
  return out;
}

/** After base actions, add the best backups for whatever `person` leaves short on `day`. */
function withBackfill(ctx: Context, model: RosterModel, base: Action[], person: string, day: ISODate): Action[] {
  const trial = model.clone();
  const affected = trial.openWork(person, day);
  for (const a of base) {
    if (a.type === "MOVE_OFF") {
      trial.setStatus(a.employee_id, a.from, "WORK");
      trial.setStatus(a.employee_id, a.to, "WEEK_OFF");
    } else if (a.type === "SET_STATUS") {
      trial.setStatus(a.employee_id, a.date, a.status);
    } else if (a.type === "ADD_COVER") {
      trial.addCover(a.employee_id, a.date, a.brand_process_id);
    }
  }
  const actions = [...base];
  for (const bp of affected) {
    while (trial.shortfall(bp, day) > 0) {
      const [best] = trial.backupCandidates(bp, day, [person]);
      if (!best) break;
      trial.addCover(best.employee_id, day, bp);
      actions.push({ type: "ADD_COVER", employee_id: best.employee_id, date: day, brand_process_id: bp });
    }
  }
  return actions;
}

function pickTeam(model: RosterModel, bp: string, day: ISODate, n: number): string[] {
  const trial = model.clone();
  const team: string[] = [];
  while (team.length < n) {
    const [best] = trial.backupCandidates(bp, day);
    if (!best) break;
    trial.addCover(best.employee_id, day, bp);
    team.push(best.employee_id);
  }
  return team;
}

function weekOf(ctx: Context, day: ISODate): ISODate[] {
  return ctx.weeks.find((w) => w.days.includes(day))?.days ?? [day];
}

function runDays(ctx: Context, model: RosterModel, emp: string, breach: ISODate): ISODate[] {
  const run = model.workRuns(emp).find((r) => r.start <= breach && r.end >= breach);
  if (!run) return [breach];
  return ctx.days.filter((day) => day >= run.start && day <= run.end);
}

function manualOptions(ctx: Context, model: RosterModel, issue: Issue): string[] {
  const opts: string[] = [];
  const name = (id: string) => ctx.employeeName(id);
  if ((issue.code === "COVERAGE_GAP" || issue.code === "UNDERSTAFFED") && issue.brand_process_id && issue.date) {
    const bp = ctx.bpById.get(issue.brand_process_id)!;
    const code = ctx.processById.get(bp.process_id)?.code ?? "this";
    for (const o of ctx.ownersOf(bp.id)) {
      const st = model.status(o, issue.date);
      if (st === "LEAVE" || st === "COMP_OFF") opts.push(`Ask ${name(o)} whether the leave on ${formatDate(issue.date)} can move (only a manager can change approved leave).`);
    }
    opts.push(`Train another person in ${code} (Setup → People → skills) so they can be used as a backup.`);
    opts.push(`If the client agrees, lower the headcount for ${formatDate(issue.date)} with a day override on ${ctx.bpLabel(bp.id)} (Setup → Brands).`);
    opts.push("Approve extra capacity for a trained colleague who is already full, or call someone in from a weekly off and give them a comp-off.");
  }
  if (issue.code === "NOT_ROSTERED") opts.push("Use “Repair roster” to plan the missing days while keeping everyone else's schedule.");
  if (issue.code === "SHIFT_CLASH") opts.push("If the clash is between a person's own processes, change one assignment or align the shifts in Setup.");
  if (issue.code === "UNFAIR_SUNDAYS") opts.push("Swap weekly offs between the people listed so Sundays rotate; each swap is checked before it is saved.");
  if (issue.code === "COMP_OFF_OVERDRAWN") opts.push("Increase the comp-off balance in Setup → People if earlier credits exist, or turn some comp-off days into planned leave.");
  if (issue.code === "PENDING_LEAVE") opts.push("Approve or reject the leave request under Leaves; approving it re-plans the affected days.");
  return opts;
}
