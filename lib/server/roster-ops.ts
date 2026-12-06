import "server-only";
import { daysInMonth, monthOf, shiftMonth } from "../engine/dates";
import { repairRoster } from "../engine/generate";
import { diffIssues } from "../engine/impact";
import { validateRoster } from "../engine/validate";
import type { Config, Entry, Issue, MonthKey, PlanNote, Roster } from "../engine/types";
import { countHard, ensureSeeded, getRosterRow, loadConfig, loadRoster, logChange, saveRoster } from "../db/repo";
import { getStore } from "../db/store";
import type { Store } from "../db/types";
import { notifyRosterEvent } from "./notify";

/** Shared steps used by several server actions. */

export async function openStore(): Promise<Store> {
  const store = getStore();
  await ensureSeeded(store);
  return store;
}

const entryKey = (e: Entry) => `${e.employee_id}|${e.date}`;

function sameEntry(a: Entry, b: Entry): boolean {
  return (
    a.status === b.status &&
    a.is_manual === b.is_manual &&
    a.locked === b.locked &&
    a.note === b.note &&
    a.extra_cover.length === b.extra_cover.length &&
    a.extra_cover.every((x, i) => x === b.extra_cover[i])
  );
}

/** Entries in `after` that are new or different from `before` (so a save writes only what changed). */
export function changedEntries(before: Entry[], after: Entry[]): Entry[] {
  const old = new Map(before.map((e) => [entryKey(e), e]));
  return after.filter((e) => {
    const o = old.get(entryKey(e));
    return !o || !sameEntry(o, e);
  });
}

export interface ChangeImpact {
  month: MonthKey;
  hardBefore: number;
  hardAfter: number;
  added: string[];
  resolved: string[];
  cellsChanged: number;
  notes: PlanNote[];
}

/** Issue messages for the change log (hard and soft only; capped so a log row stays small). */
export function impactOf(month: MonthKey, before: Issue[], after: Issue[], cellsChanged: number, notes: PlanNote[] = []): ChangeImpact {
  const diff = diffIssues(before, after);
  const pick = (list: Issue[]) => list.filter((i) => i.severity !== "info").map((i) => i.message).slice(0, 25);
  return {
    month,
    hardBefore: countHard(before),
    hardAfter: countHard(after),
    added: pick(diff.added),
    resolved: pick(diff.resolved),
    cellsChanged,
    notes: notes.slice(0, 60),
  };
}

/**
 * Save a changed roster, log the change and, if the roster was already
 * published, bump its version and notify the webhook.
 *
 * `beforeConfig` is the setup as it was before the change that caused this
 * save (a new leave, a holiday). The "before" issue count is taken against it,
 * so a roster that was fine yesterday is not reported as already broken by a
 * leave that was only just recorded.
 */
export async function commitRoster(
  store: Store,
  config: Config,
  before: Roster,
  after: Roster,
  kind: string,
  summary: string,
  notes: PlanNote[] = [],
  extra: Record<string, unknown> = {},
  beforeConfig: Config = config,
): Promise<ChangeImpact> {
  const month = before.month;
  const row = await getRosterRow(store, month);
  const published = row?.status === "PUBLISHED";
  const changed = changedEntries(before.entries, after.entries);
  const beforeIssues = validateRoster(beforeConfig, before);
  const afterIssues = validateRoster(config, after);
  const impact = impactOf(month, beforeIssues, afterIssues, changed.length, notes);
  if (changed.length > 0) await saveRoster(store, month, changed, { bumpVersion: published });
  // A repair that changed nothing is not worth a log line; every other kind is (the leave or edit itself is the change).
  if (changed.length > 0 || kind !== "REPAIR") {
    await logChange(store, month, kind, summary, { ...extra, added: impact.added, resolved: impact.resolved, cells: changed.length, notes: impact.notes }, impact.hardBefore, impact.hardAfter);
  }
  if (published && changed.length > 0) {
    notifyRosterEvent("roster.changed", { month, kind, summary, version: (row?.version ?? 1) + 1, hard_issues: impact.hardAfter, cells_changed: changed.length });
  }
  return impact;
}

/** Months that have a roster and overlap the given date range. */
export async function rosterMonthsInRange(store: Store, start: string, end: string): Promise<MonthKey[]> {
  const out: MonthKey[] = [];
  for (let m = monthOf(start); m <= monthOf(end); m = shiftMonth(m, 1)) {
    if (await getRosterRow(store, m)) out.push(m);
    if (out.length > 24) break;
  }
  return out;
}

/**
 * Re-plan the given months with minimal change after a dated fact changed (leave, holiday).
 * Pass the setup as it was before that change so the log compares like with like.
 */
export async function replanMonths(store: Store, months: MonthKey[], kind: string, summary: string, beforeConfig?: Config): Promise<ChangeImpact[]> {
  const config = await loadConfig(store);
  const out: ChangeImpact[] = [];
  for (const month of months) {
    const stored = await loadRoster(store, month);
    if (!stored) continue;
    const res = repairRoster(config, stored.roster);
    out.push(await commitRoster(store, config, stored.roster, res.roster, kind, summary, res.notes, {}, beforeConfig ?? config));
  }
  return out;
}

export function datesBetween(start: string, end: string, month: MonthKey): string[] {
  return daysInMonth(month).filter((d) => d >= start && d <= end);
}

export function describeImpacts(impacts: ChangeImpact[]): string {
  if (impacts.length === 0) return "";
  return impacts
    .map((i) => {
      const delta = i.hardAfter - i.hardBefore;
      const hard = delta === 0 ? `${i.hardAfter} hard issue(s)` : `hard issues ${i.hardBefore} → ${i.hardAfter}`;
      return `${i.month}: ${i.cellsChanged} cell(s) changed, ${hard}`;
    })
    .join("; ");
}
