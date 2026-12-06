"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { applyActions } from "@/lib/engine/apply";
import { formatMonth } from "@/lib/engine/dates";
import { generateRoster, repairRoster } from "@/lib/engine/generate";
import { validateRoster } from "@/lib/engine/validate";
import type { Action, Leave, PlanNote } from "@/lib/engine/types";
import { countHard, getRosterRow, loadConfig, loadPrevTail, loadRoster, logChange, newId, saveRoster, seedDemo, setRosterStatus } from "@/lib/db/repo";
import { notifyRosterEvent } from "@/lib/server/notify";
import { runAction, UserError, type ActionResult } from "@/lib/server/result";
import { commitRoster, datesBetween, describeImpacts, openStore, rosterMonthsInRange, type ChangeImpact } from "@/lib/server/roster-ops";
import { absenceSchema, actionsSchema, monthSchema } from "@/lib/server/schemas";

const refreshAll = () => revalidatePath("/", "layout");

/** Build (or rebuild) a month from scratch. Locked cells are kept. */
export async function generateMonthAction(monthIn: string): Promise<ActionResult<{ hard: number; notes: PlanNote[] }>> {
  return runAction(async () => {
    const month = monthSchema.parse(monthIn);
    const store = await openStore();
    const [config, existing, prevTail] = await Promise.all([loadConfig(store), loadRoster(store, month), loadPrevTail(store, month)]);
    if (config.employees.filter((e) => e.active).length === 0) throw new UserError("Add at least one active employee before generating a roster.");
    const started = performance.now();
    const res = generateRoster(config, month, { base: existing?.roster.entries, prevTail, keepLocked: true });
    const ms = Math.round(performance.now() - started);
    const hard = countHard(res.issues);
    const wasPublished = existing?.row.status === "PUBLISHED";
    const locked = existing?.roster.entries.filter((e) => e.locked).length ?? 0;
    // A regenerated roster always goes back to draft: it needs a fresh review before people see it.
    await saveRoster(store, month, res.roster.entries, { replace: true, regenerated: true, status: "DRAFT", bumpVersion: Boolean(existing) });
    const summary = `${existing ? "Regenerated" : "Generated"} ${formatMonth(month)}${locked ? ` (kept ${locked} locked cell(s))` : ""}${wasPublished ? "; back to draft for review" : ""}`;
    await logChange(store, month, "GENERATE", summary, { notes: res.notes.slice(0, 60), ms, locked }, existing ? countHard(validateRoster(config, existing.roster)) : 0, hard);
    refreshAll();
    return {
      message: `${summary}. ${hard === 0 ? "No hard issues." : `${hard} hard issue(s) need a decision.`} (${ms} ms)`,
      data: { hard, notes: res.notes },
    };
  });
}

/** Re-plan the existing roster with minimal change (keeps everyone's current days where possible). */
export async function repairMonthAction(monthIn: string): Promise<ActionResult<ChangeImpact>> {
  return runAction(async () => {
    const month = monthSchema.parse(monthIn);
    const store = await openStore();
    const [config, stored] = await Promise.all([loadConfig(store), loadRoster(store, month)]);
    if (!stored) throw new UserError(`There is no roster for ${formatMonth(month)} yet. Generate it first.`);
    const res = repairRoster(config, stored.roster);
    const impact = await commitRoster(store, config, stored.roster, res.roster, "REPAIR", `Auto-repair of ${formatMonth(month)}`, res.notes);
    refreshAll();
    return {
      message:
        impact.cellsChanged === 0
          ? "Nothing to repair automatically: every remaining issue needs a manager decision."
          : `Repaired: ${impact.cellsChanged} cell(s) changed, hard issues ${impact.hardBefore} → ${impact.hardAfter}.`,
      data: impact,
    };
  });
}

const editInput = z.object({
  month: monthSchema,
  actions: actionsSchema,
  summary: z.string().trim().max(200).default("Manual edit"),
  acknowledged: z.boolean().default(false),
});

/**
 * Save manual edits. The server re-applies the edits to the stored roster and
 * re-validates; it never trusts a roster sent from the browser.
 */
export async function saveEditsAction(input: z.input<typeof editInput>): Promise<ActionResult<ChangeImpact>> {
  return runAction(async () => {
    const { month, actions, summary, acknowledged } = editInput.parse(input);
    const store = await openStore();
    const [config, stored] = await Promise.all([loadConfig(store), loadRoster(store, month)]);
    if (!stored) throw new UserError(`There is no roster for ${formatMonth(month)}.`);
    const employees = new Set(config.employees.map((e) => e.id));
    const bps = new Set(config.brand_processes.map((b) => b.id));
    const inMonth = (d: string) => d.startsWith(`${month}-`);
    for (const a of actions as Action[]) {
      if (!employees.has(a.employee_id)) throw new UserError("An edit refers to an unknown employee. Reload the page and try again.");
      const dates = a.type === "MOVE_OFF" ? [a.from, a.to] : [a.date];
      if (!dates.every(inMonth)) throw new UserError(`Edits must be inside ${formatMonth(month)}.`);
      if ((a.type === "ADD_COVER" || a.type === "REMOVE_COVER") && !bps.has(a.brand_process_id)) throw new UserError("An edit refers to an unknown brand process.");
    }
    const after = applyActions(stored.roster, actions as Action[]);
    const added = countHard(validateRoster(config, after)) - countHard(validateRoster(config, stored.roster));
    if (added > 0 && !acknowledged) throw new UserError(`This edit creates ${added} new hard issue(s). Review the impact and confirm to save anyway.`);
    const impact = await commitRoster(store, config, stored.roster, after, "EDIT", summary, [], { actions: actions.length });
    refreshAll();
    return { message: `Saved. Hard issues ${impact.hardBefore} → ${impact.hardAfter}.`, data: impact };
  });
}

const publishInput = z.object({ month: monthSchema, note: z.string().trim().max(300).default("") });

/** Publish a roster. With open hard issues, a reason is required (an explicit, logged override). */
export async function publishAction(input: z.input<typeof publishInput>): Promise<ActionResult> {
  return runAction(async () => {
    const { month, note } = publishInput.parse(input);
    const store = await openStore();
    const [config, stored] = await Promise.all([loadConfig(store), loadRoster(store, month)]);
    if (!stored) throw new UserError(`There is no roster for ${formatMonth(month)}.`);
    const hard = countHard(validateRoster(config, stored.roster));
    if (hard > 0 && note.length < 5) throw new UserError(`This roster still has ${hard} hard issue(s). Write a short reason (who will handle them) to publish anyway.`);
    await setRosterStatus(store, month, "PUBLISHED", note);
    await logChange(store, month, "PUBLISH", hard > 0 ? `Published with ${hard} open hard issue(s): ${note}` : `Published ${formatMonth(month)}`, { note }, hard, hard);
    notifyRosterEvent("roster.published", { month, version: stored.row.version, hard_issues: hard, note });
    refreshAll();
    return { message: `${formatMonth(month)} is published.` };
  });
}

export async function unpublishAction(monthIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const month = monthSchema.parse(monthIn);
    const store = await openStore();
    const row = await getRosterRow(store, month);
    if (!row) throw new UserError(`There is no roster for ${formatMonth(month)}.`);
    if (row.status !== "PUBLISHED") return { message: "Already a draft." };
    await setRosterStatus(store, month, "DRAFT");
    await logChange(store, month, "UNPUBLISH", `${formatMonth(month)} moved back to draft`, {}, 0, 0);
    refreshAll();
    return { message: `${formatMonth(month)} is back to draft.` };
  });
}

/**
 * Record that someone is unavailable after the roster was made (sick call,
 * emergency leave). Adds an approved leave, then either re-plans the affected
 * months automatically ("repair") or only marks the days ("mark") so the
 * manager can resolve the gaps by hand.
 */
export async function recordAbsenceAction(input: z.input<typeof absenceSchema>): Promise<ActionResult<ChangeImpact[]>> {
  return runAction(async () => {
    const a = absenceSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    const emp = config.employees.find((e) => e.id === a.employee_id);
    if (!emp) throw new UserError("Unknown employee.");
    const covered = config.leaves.filter((l) => l.employee_id === emp.id && l.status === "APPROVED" && l.start_date <= a.start_date && l.end_date >= a.end_date);
    if (covered.length > 0) throw new UserError(`${emp.name} already has approved leave covering these dates.`);
    const leave: Leave = { id: newId("lv"), employee_id: emp.id, start_date: a.start_date, end_date: a.end_date, type: a.type, status: "APPROVED", note: a.note };
    await store.insert("leaves", [leave]);
    const next = { ...config, leaves: [...config.leaves, leave] };
    const span = a.start_date === a.end_date ? a.start_date : `${a.start_date} to ${a.end_date}`;
    const label = a.type === "SICK" ? "sick" : a.type === "COMP_OFF" ? "on comp-off" : "on leave";
    const summary = `${emp.name} ${label} ${span}${a.note ? ` (${a.note})` : ""}`;

    const impacts: ChangeImpact[] = [];
    for (const month of await rosterMonthsInRange(store, a.start_date, a.end_date)) {
      const stored = await loadRoster(store, month);
      if (!stored) continue;
      if (a.mode === "repair") {
        const res = repairRoster(next, stored.roster);
        impacts.push(await commitRoster(store, next, stored.roster, res.roster, "ABSENCE", `${summary}: re-planned automatically`, res.notes, { leave_id: leave.id, mode: a.mode }, config));
      } else {
        const status = a.type === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
        const actions: Action[] = datesBetween(a.start_date, a.end_date, month).map((date) => ({ type: "SET_STATUS", employee_id: emp.id, date, status }));
        const after = applyActions(stored.roster, actions, { manual: true, lock: false });
        impacts.push(await commitRoster(store, next, stored.roster, after, "ABSENCE", `${summary}: days marked, gaps left for review`, [], { leave_id: leave.id, mode: a.mode }, config));
      }
    }
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `Recorded: ${summary}.${detail ? ` ${detail}.` : " No roster covers these dates yet."}`, data: impacts };
  });
}

/** Wipe everything and reload the demo company. */
export async function resetDemoAction(): Promise<ActionResult> {
  return runAction(async () => {
    const store = await openStore();
    const res = await seedDemo(store);
    refreshAll();
    return { message: `Demo data restored: ${res.employees} employees, ${res.brands} brands, ${res.rosters.length} rosters.` };
  });
}
