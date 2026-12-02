import { Context } from "./context";
import { addDays, diffDays, formatDate, weekdayOf, type WeekBlock } from "./dates";
import { RosterModel, TIER_LABEL, type BackupCandidate } from "./model";
import { weekRequirement } from "./rules";
import { validateModel } from "./validate";
import type { Config, DayStatus, Employee, Entry, ISODate, Issue, MonthKey, PlanNote, Roster } from "./types";

/**
 * Roster generation: greedy placement followed by repair. It is deterministic
 * (same input → same roster) and every decision can be explained.
 *
 *  1. Fixed facts first: approved leave and comp-off, public holidays, and the
 *     days when all of someone's brand-processes are closed.
 *  2. Weekly offs, week by week, most constrained people first. Every
 *     candidate day is scored by what it would really cost: an off is tried,
 *     backups are found for any shortfall, then the trial is rolled back.
 *  3. Remaining gaps are filled with backups (designated → same pod → other
 *     pod) or, failing that, by moving someone's weekly off within the week.
 *  4. Backups that are no longer needed are released.
 *  5. The result goes through the validator. Anything that could not be
 *     solved is reported as an issue with an explanation, never hidden.
 *
 * The same pipeline also *repairs* an existing roster with minimal change:
 * it keeps everyone's current days and only touches what a change broke.
 */

export interface PlanResult {
  roster: Roster;
  issues: Issue[];
  notes: PlanNote[];
}

export interface GenerateOptions {
  /** Existing entries. Locked ones are kept when keepLocked is true. */
  base?: Entry[];
  /** Up to 14 entries from the end of the previous month. */
  prevTail?: Entry[];
  /** Keep cells a manager locked (default true). */
  keepLocked?: boolean;
}

/** Build a month's roster from scratch (keeping locked cells by default). */
export function generateRoster(config: Config, month: MonthKey, opts: GenerateOptions = {}): PlanResult {
  const result = improve(config, month, opts);
  return { ...result, notes: finalizeNotes(new Context(config, month), opts.base ?? null, result.roster.entries, result.notes, false) };
}

function improve(config: Config, month: MonthKey, opts: GenerateOptions): PlanResult {
  let result = plan(config, month, "fresh", opts.base ?? [], opts.prevTail ?? [], opts.keepLocked ?? true);
  // Improvement passes: some fixes only become possible after an earlier one
  // (e.g. two weekly offs that must move together). Repeat the minimal-change
  // repair until nothing changes, keeping a pass only if it is no worse.
  for (let pass = 0; pass < 3; pass++) {
    const next = plan(config, month, "repair", result.roster.entries, opts.prevTail ?? [], true);
    if (sameEntries(next.roster.entries, result.roster.entries)) break;
    if (hardCount(next.issues) > hardCount(result.issues)) break;
    result = { ...next, notes: [...result.notes.filter((n) => n.kind !== "UNRESOLVED"), ...next.notes] };
  }
  return result;
}

const hardCount = (issues: Issue[]) => issues.filter((i) => i.severity === "hard").length;

function sameEntries(a: Entry[], b: Entry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.employee_id !== y.employee_id || x.date !== y.date || x.status !== y.status || x.extra_cover.join() !== y.extra_cover.join()) return false;
  }
  return true;
}

/**
 * Re-plan an existing roster after a change (new leave, a new employee, a
 * brand rule change) while keeping everyone else's schedule as it is.
 */
export function repairRoster(config: Config, roster: Roster): PlanResult {
  const result = plan(config, roster.month, "repair", roster.entries, roster.prev_tail ?? [], true);
  return { ...result, notes: finalizeNotes(new Context(config, roster.month), roster.entries, result.roster.entries, result.notes, true) };
}

/**
 * The decision log shown to the manager. Backup and release lines are derived
 * from what actually changed between the input and the output (so a backup
 * that was tried and later released never shows up); weekly-off moves,
 * applied leave and unresolved conflicts come from the planner's events.
 */
function finalizeNotes(ctx: Context, before: Entry[] | null, after: Entry[], events: PlanNote[], showReleases: boolean): PlanNote[] {
  const covers = (entries: Entry[] | null) => {
    const set = new Set<string>();
    for (const e of entries ?? []) if (e.status === "WORK") for (const bp of e.extra_cover) set.add(`${e.employee_id}|${e.date}|${bp}`);
    return set;
  };
  const was = covers(before);
  const now = covers(after);
  const out: PlanNote[] = [];
  const seen = new Set<string>();
  for (const n of events) {
    if (n.kind === "BACKUP" || n.kind === "RELEASE" || n.kind === "WEEK_OFF") continue;
    if (seen.has(n.message)) continue;
    seen.add(n.message);
    out.push(n);
  }
  for (const key of now) {
    if (was.has(key)) continue;
    const [employee_id, date, bp] = key.split("|");
    const tier = ctx.isBackup(employee_id, bp) ? 0 : ctx.employeeById.get(employee_id)?.pod_id === ctx.brandPodOf(bp) ? 1 : 2;
    out.push({ kind: "BACKUP", date, employee_id, brand_process_id: bp, message: `${ctx.employeeName(employee_id)} covers ${ctx.bpLabel(bp)} on ${formatDate(date)} (${TIER_LABEL[tier]}).` });
  }
  if (showReleases) {
    for (const key of was) {
      if (now.has(key)) continue;
      const [employee_id, date, bp] = key.split("|");
      out.push({ kind: "RELEASE", date, employee_id, brand_process_id: bp, message: `${ctx.employeeName(employee_id)} no longer needed as backup for ${ctx.bpLabel(bp)} on ${formatDate(date)}.` });
    }
  }
  const order: Record<PlanNote["kind"], number> = { UNRESOLVED: 0, FIXED: 1, MOVE_OFF: 2, BACKUP: 3, RELEASE: 4, WEEK_OFF: 5 };
  return out.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || order[a.kind] - order[b.kind] || a.message.localeCompare(b.message));
}

// Cost weights for choosing a weekly-off day. Hard problems dominate preferences.
const COST = {
  consecutive: 5000, // per day over the limit
  gap: 1000, // per brand-process left short with nobody able to cover
  backup: 30, // per backup needed
  backupTier: [0, 5, 60] as const, // extra for same-pod / cross-pod backups (cross-pod outweighs a preference)
  preferredDay: -45, // preferred weekday: worth asking one colleague to cover, never two people or a gap
  podMemberOff: 2, // per pod colleague already given a weekly off that day (spreads offs out)
};
const HARD_THRESHOLD = 500;

function plan(config: Config, month: MonthKey, mode: "fresh" | "repair", base: Entry[], prevTail: Entry[], keepLocked: boolean): PlanResult {
  const ctx = new Context(config, month);
  const baseModel = new RosterModel(ctx, base, prevTail);
  const model = new RosterModel(ctx, [], prevTail);
  const notes: PlanNote[] = [];
  const name = (id: string) => ctx.employeeName(id);
  const activeBp = new Set(ctx.bps.map((b) => b.id));

  /** Off status implied by the calendar alone, or null when the person is needed. */
  const naturalStatus = (empId: string, d: ISODate): DayStatus | null => {
    if (ctx.primaryOf(empId).length === 0) return ctx.isHoliday(d) ? "HOLIDAY" : null;
    if (!ctx.allOwnClosed(empId, d)) return null;
    return ctx.isHoliday(d) && ctx.ownOpenIgnoringHoliday(empId, d) ? "HOLIDAY" : "WEEK_OFF";
  };

  // ── 1. Fixed facts and starting point ──────────────────────────────────
  for (const emp of ctx.employees) {
    for (const d of ctx.days) {
      const prev = baseModel.entry(emp.id, d);
      const keep = prev !== undefined && (mode === "repair" || (keepLocked && prev.locked));
      const leave = ctx.approvedLeave(emp.id, d);
      if (leave) {
        const status: DayStatus = leave.type === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
        model.put(entry(emp.id, d, status, [], keep ? prev!.is_manual : false, keep ? prev!.locked : false, prev?.note ?? ""));
        if (keep && prev!.status !== status) {
          notes.push({ kind: "FIXED", date: d, employee_id: emp.id, message: `${name(emp.id)}: approved ${leave.type === "COMP_OFF" ? "comp-off" : "leave"} applied on ${formatDate(d)}.` });
        }
        continue;
      }
      if (keep) {
        let status = prev!.status;
        const natural = naturalStatus(emp.id, d);
        if (!prev!.locked) {
          if (status === "LEAVE" || status === "COMP_OFF") {
            status = natural ?? "WORK";
            notes.push({ kind: "FIXED", date: d, employee_id: emp.id, message: `${name(emp.id)}: no approved leave on ${formatDate(d)} any more, back on the roster.` });
          } else if (status === "HOLIDAY" && natural !== "HOLIDAY") {
            status = natural ?? "WORK";
          } else if (status === "WORK" && natural && !prev!.extra_cover.some((bp) => activeBp.has(bp) && ctx.required(bp, d) > 0)) {
            status = natural;
          }
        }
        const extra = status === "WORK" ? prev!.extra_cover.filter((bp) => activeBp.has(bp)) : [];
        model.put(entry(emp.id, d, status, extra, prev!.is_manual, prev!.locked, prev!.note));
        continue;
      }
      model.put(entry(emp.id, d, naturalStatus(emp.id, d) ?? "WORK", [], false, false, ""));
    }
  }

  if (mode === "repair") releaseRedundant(ctx, model, notes);

  // ── 1b. Cover absences that are already fixed (leave, comp-off) ───────
  // Doing this before weekly offs means the off scoring below knows who is
  // needed as a backup on those days, so it won't send them off too.
  for (const d of ctx.days) {
    for (const bp of ctx.bps) if (model.shortfall(bp.id, d) > 0) fillWithBackups(ctx, model, bp.id, d, [], notes);
  }

  // ── 2. Weekly offs ─────────────────────────────────────────────────────
  const critical = new Set(
    ctx.employees.filter((e) => ctx.primaryOf(e.id).some((bp) => ctx.ownersOf(bp).length <= (ctx.bpById.get(bp)?.min_staff ?? 1))).map((e) => e.id),
  );
  const sundaysOff = (empId: string) => ctx.days.filter((d) => weekdayOf(d) === 0 && model.status(empId, d) === "WEEK_OFF").length;

  for (const week of ctx.weeks) {
    const order = [...ctx.employees].sort(
      (a, b) =>
        Number(!critical.has(a.id)) - Number(!critical.has(b.id)) ||
        sundaysOff(a.id) - sundaysOff(b.id) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    for (const emp of order) {
      const req = weekRequirement(ctx, model, emp, week);
      let need = req.required - req.have;

      // A short first week with no off required: still give the preferred day
      // when it is free, so the weekly rhythm can start on the right day.
      if (need <= 0 && req.required === 0 && week.days[0] === ctx.days[0] && !week.full && emp.preferred_off_days.length > 0) {
        const prefCandidates = req.candidates.filter((d) => !model.entry(emp.id, d)!.locked && emp.preferred_off_days.includes(weekdayOf(d)));
        const best = pickOffDay(ctx, model, emp, week, prefCandidates);
        if (best && best.cost < HARD_THRESHOLD) commitOff(ctx, model, emp, best.date, notes);
      }

      // Place the required offs, then keep going only if the consecutive-days
      // limit is still broken in this week (e.g. the short last week of a month).
      for (let guard = 0; guard < 7; guard++) {
        const breach = windowBreach(model, emp, week.days[0], week.days[week.days.length - 1]);
        if (need <= 0 && breach === 0) break;
        const candidates = weekRequirement(ctx, model, emp, week).candidates.filter((d) => !model.entry(emp.id, d)!.locked);
        const best = pickOffDay(ctx, model, emp, week, candidates);
        if (!best) {
          if (need > 0) notes.push({ kind: "UNRESOLVED", employee_id: emp.id, date: week.days[0], message: `${name(emp.id)}: no free day for a weekly off in the week of ${formatDate(week.monday)} (every day is locked or on leave).` });
          break;
        }
        const undo = snapshot(model, ctx.days);
        const mark = notes.length;
        commitOff(ctx, model, emp, best.date, notes);
        if (need <= 0 && windowBreach(model, emp, week.days[0], week.days[week.days.length - 1]) >= breach) {
          undo();
          notes.length = mark;
          break;
        }
        need--;
      }
    }
  }

  // ── 2b. Break up runs that are too long (e.g. after a leave is cancelled) ─
  for (const emp of ctx.employees) fixLongRuns(ctx, model, emp, notes);

  // ── 3. Fill remaining gaps, 4. release backups no longer needed ────────
  // Two passes: releasing spare backups can free the capacity a later fix needs.
  for (let pass = 0; pass < 2; pass++) {
    releaseRedundant(ctx, model, notes);
    fillGaps(ctx, model, pass === 1 ? notes : null, notes);
  }
  releaseRedundant(ctx, model, notes);

  // ── 5. Validate ────────────────────────────────────────────────────────
  const issues = validateModel(ctx, model);
  return { roster: { month, entries: model.toEntries(), prev_tail: prevTail }, issues, notes };
}

/** Cover every short day with backups or a weekly-off move; report what remains (when `unresolved` is given). */
function fillGaps(ctx: Context, model: RosterModel, unresolved: PlanNote[] | null, notes: PlanNote[]): void {
  for (const d of ctx.days) {
    for (const bp of ctx.bps) {
      if (model.shortfall(bp.id, d) === 0) continue;
      fillWithBackups(ctx, model, bp.id, d, [], notes);
      if (model.shortfall(bp.id, d) === 0) continue;
      tryMoveOffs(ctx, model, bp.id, d, notes);
      if (model.shortfall(bp.id, d) > 0 && unresolved) {
        unresolved.push({
          kind: "UNRESOLVED",
          date: d,
          brand_process_id: bp.id,
          message: `${ctx.bpLabel(bp.id)} on ${formatDate(d)}: ${model.staff(bp.id, d)} of ${ctx.required(bp.id, d)} staffed and no backup or weekly-off swap can fix it. Needs a manager decision.`,
        });
      }
    }
  }
}

function entry(employee_id: string, date: ISODate, status: DayStatus, extra_cover: string[], is_manual: boolean, locked: boolean, note: string): Entry {
  return { employee_id, date, status, extra_cover, is_manual, locked, note };
}

/** Restorable snapshot of every entry on some dates. */
function snapshot(model: RosterModel, dates: ISODate[]): () => void {
  const saved: Entry[] = [];
  for (const row of model.grid.values()) {
    for (const d of dates) {
      const en = row.get(d);
      if (en) saved.push({ ...en, extra_cover: [...en.extra_cover] });
    }
  }
  return () => {
    for (const en of saved) model.put(en);
  };
}

/** Give backups to a brand-process until it is fully staffed or nobody is left. */
function fillWithBackups(ctx: Context, model: RosterModel, bpId: string, d: ISODate, exclude: string[], notes: PlanNote[] | null): BackupCandidate[] {
  const used: BackupCandidate[] = [];
  while (model.shortfall(bpId, d) > 0) {
    const [best] = model.backupCandidates(bpId, d, exclude);
    if (!best) break;
    model.addCover(best.employee_id, d, bpId);
    used.push(best);
    notes?.push({
      kind: "BACKUP",
      date: d,
      employee_id: best.employee_id,
      brand_process_id: bpId,
      message: `${ctx.employeeName(best.employee_id)} covers ${ctx.bpLabel(bpId)} on ${formatDate(d)} (${TIER_LABEL[best.tier]}).`,
    });
  }
  return used;
}

interface Scored {
  date: ISODate;
  cost: number;
}

/** Score what an off on each candidate day would really cost, then pick the cheapest. */
function pickOffDay(ctx: Context, model: RosterModel, emp: Employee, week: WeekBlock, candidates: ISODate[]): Scored | null {
  let best: Scored | null = null;
  for (const d of candidates) {
    const cost = offCost(ctx, model, emp, d, week);
    // Ties go to the later day, which keeps the weekly rhythm from drifting earlier.
    if (!best || cost < best.cost || (cost === best.cost && d > best.date)) best = { date: d, cost };
  }
  return best;
}

function offCost(ctx: Context, model: RosterModel, emp: Employee, d: ISODate, week: WeekBlock): number {
  let cost = 0;
  // Try the off for real, find backups for what it leaves short, then roll back.
  const affected = model.openWork(emp.id, d);
  const restore = snapshot(model, [d]);
  model.setStatus(emp.id, d, "WEEK_OFF");
  cost += COST.consecutive * windowBreach(model, emp, week.days[0], week.days[week.days.length - 1]);
  // Count backup PEOPLE (one colleague covering two processes of a brand is one ask).
  const helpers = new Map<string, number>();
  for (const bp of affected) {
    for (const u of fillWithBackups(ctx, model, bp, d, [emp.id], null)) helpers.set(u.employee_id, Math.max(helpers.get(u.employee_id) ?? 0, u.tier));
    cost += COST.gap * model.shortfall(bp, d);
  }
  for (const tier of helpers.values()) cost += COST.backup + COST.backupTier[tier as 0 | 1 | 2];
  restore();

  if (emp.preferred_off_days.includes(weekdayOf(d))) cost += COST.preferredDay;
  // Lookahead: with one off a week, an off can only drift earlier. If this day
  // makes next week's preferred day unreachable, it costs that preference too.
  if (emp.preferred_off_days.length > 0) {
    const nextMonday = addDays(week.monday, 7);
    let reachable = false;
    for (let i = 0; i < 7; i++) {
      const p = addDays(nextMonday, i);
      if (emp.preferred_off_days.includes(weekdayOf(p)) && diffDays(d, p) - 1 <= emp.max_consecutive) reachable = true;
    }
    if (!reachable) cost -= COST.preferredDay;
  }
  if (emp.pod_id) {
    for (const other of ctx.employees) {
      // Only count offs that take someone away from open work, not days their brands are closed anyway.
      if (other.id !== emp.id && other.pod_id === emp.pod_id && model.status(other.id, d) === "WEEK_OFF" && !ctx.allOwnClosed(other.id, d)) cost += COST.podMemberOff;
    }
  }
  return cost;
}

/**
 * Days over the consecutive limit for every working run that touches
 * [start, end]. A run already in progress at `start` counts its earlier days
 * (including last month's tail); a run still going at `end` is counted only up
 * to `end`, because later weeks have not been planned yet.
 */
function windowBreach(model: RosterModel, emp: Employee, start: ISODate, end: ISODate): number {
  let run = model.status(emp.id, start) === "WORK" ? model.runBefore(emp.id, start) : 0;
  let breach = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (model.status(emp.id, d) === "WORK") run++;
    else {
      breach += Math.max(0, run - emp.max_consecutive);
      run = 0;
    }
  }
  return breach + Math.max(0, run - emp.max_consecutive);
}

function commitOff(ctx: Context, model: RosterModel, emp: Employee, d: ISODate, notes: PlanNote[]): void {
  const affected = model.openWork(emp.id, d);
  model.setStatus(emp.id, d, "WEEK_OFF");
  for (const bp of affected) fillWithBackups(ctx, model, bp, d, [emp.id], notes);
}

/**
 * Last resort for a short day: bring back someone who is on a weekly off
 * (an owner first, then any trained colleague) by moving their off to another
 * day of the same week — only if that creates no new hard problem.
 */
function tryMoveOffs(ctx: Context, model: RosterModel, bpId: string, d: ISODate, notes: PlanNote[]): void {
  const week = ctx.weeks.find((w) => w.days.includes(d))!;
  const owners = ctx.ownersOf(bpId);
  const others = ctx.employees.map((e) => e.id).filter((id) => !owners.includes(id) && ctx.isSkilled(id, bpId));
  for (const person of [...owners, ...others]) {
    if (model.shortfall(bpId, d) === 0) return;
    const en = model.entry(person, d);
    if (!en || en.status !== "WEEK_OFF" || en.locked) continue;
    const emp = ctx.employeeById.get(person)!;
    let best: { to: ISODate; cost: number } | null = null;
    for (const to of week.days) {
      const target = model.entry(person, to);
      if (to === d || !target || target.status !== "WORK" || target.locked) continue;
      const cost = trialMove(ctx, model, emp, bpId, d, to, owners.includes(person), false, null);
      if (cost !== null && (!best || cost < best.cost)) best = { to, cost };
    }
    if (best) {
      trialMove(ctx, model, emp, bpId, d, best.to, owners.includes(person), true, notes);
    }
  }
}

/**
 * Move `emp`'s weekly off from `from` to `to` and (for a non-owner) make them
 * cover `bpId` on `from`. Returns the cost, or null if it would create a new
 * hard problem. Rolls back unless `commit` is true.
 */
function trialMove(ctx: Context, model: RosterModel, emp: Employee, bpId: string, from: ISODate, to: ISODate, isOwner: boolean, commit: boolean, notes: PlanNote[] | null): number | null {
  const runsBefore = countRunBreaches(model, emp);
  const restore = snapshot(model, [from, to]);
  const affectedTo = model.openWork(emp.id, to);
  model.setStatus(emp.id, from, "WORK", { is_manual: false });
  if (!isOwner) {
    if (model.coverBlocker(emp.id, bpId, from) !== null) {
      restore();
      return null;
    }
    model.addCover(emp.id, from, bpId);
  }
  model.setStatus(emp.id, to, "WEEK_OFF");
  let cost = 0;
  let ok = true;
  for (const bp of affectedTo) {
    const used = fillWithBackups(ctx, model, bp, to, [emp.id], null);
    for (const u of used) cost += COST.backup + COST.backupTier[u.tier];
    if (model.shortfall(bp, to) > 0) ok = false;
  }
  if (countRunBreaches(model, emp) > runsBefore) ok = false;
  if (emp.preferred_off_days.includes(weekdayOf(to))) cost += COST.preferredDay;
  restore();
  if (!ok) return null;
  if (commit) {
    model.setStatus(emp.id, from, "WORK");
    if (!isOwner) model.addCover(emp.id, from, bpId);
    model.setStatus(emp.id, to, "WEEK_OFF");
    for (const bp of affectedTo) fillWithBackups(ctx, model, bp, to, [emp.id], notes);
    notes?.push({
      kind: "MOVE_OFF",
      date: from,
      employee_id: emp.id,
      brand_process_id: bpId,
      message: `${emp.name}'s weekly off moved from ${formatDate(from)} to ${formatDate(to)} so ${ctx.bpLabel(bpId)} is covered on ${formatDate(from)}.`,
    });
  }
  return cost;
}

/**
 * Split any working run longer than the limit. Preferred fix: move that week's
 * existing weekly off into the run (no extra day off). Fallback: add an off.
 * A fix is only taken if it reduces the breach and leaves nothing uncovered.
 */
function fixLongRuns(ctx: Context, model: RosterModel, emp: Employee, notes: PlanNote[]): void {
  for (let guard = 0; guard < 10; guard++) {
    const breaches = countRunBreaches(model, emp);
    if (breaches === 0) return;
    const run = model.workRuns(emp.id).find((r) => r.length > emp.max_consecutive);
    if (!run) return;
    let best: { day: ISODate; from: ISODate | null; cost: number } | null = null;
    for (const day of ctx.days) {
      if (day < run.start || day > run.end) continue;
      const en = model.entry(emp.id, day);
      if (!en || en.status !== "WORK" || en.locked) continue;
      const week = ctx.weeks.find((w) => w.days.includes(day))!;
      const movable = week.days.filter((o) => {
        const oe = model.entry(emp.id, o);
        return o !== day && oe?.status === "WEEK_OFF" && !oe.locked && !ctx.allOwnClosed(emp.id, o);
      });
      for (const from of [...movable, null]) {
        const cost = trialOff(ctx, model, emp, day, from, breaches, false, null);
        if (cost !== null && (!best || cost < best.cost)) best = { day, from, cost };
      }
    }
    if (!best) {
      notes.push({ kind: "UNRESOLVED", employee_id: emp.id, date: run.start, message: `${emp.name} works ${run.length} days in a row from ${formatDate(run.start)} and every day of that run is locked or fixed, so no off can be placed.` });
      return;
    }
    trialOff(ctx, model, emp, best.day, best.from, breaches, true, notes);
  }
}

/** Put an off on `day` (moving it from `from` when given). Returns cost, or null if not an improvement. */
function trialOff(ctx: Context, model: RosterModel, emp: Employee, day: ISODate, from: ISODate | null, breachesBefore: number, commit: boolean, notes: PlanNote[] | null): number | null {
  const dates = from ? [day, from] : [day];
  const restore = snapshot(model, dates);
  const affected = model.openWork(emp.id, day);
  if (from) model.setStatus(emp.id, from, "WORK");
  model.setStatus(emp.id, day, "WEEK_OFF");
  let cost = from ? 0 : 60; // an extra day off costs capacity, so moving is preferred
  const ok = countRunBreaches(model, emp) < breachesBefore;
  for (const bp of affected) {
    const used = fillWithBackups(ctx, model, bp, day, [emp.id], commit ? notes : null);
    for (const u of used) cost += COST.backup + COST.backupTier[u.tier];
    // Rest rules win over coverage; a gap left here is reported to the manager.
    cost += COST.gap * model.shortfall(bp, day);
  }
  if (emp.preferred_off_days.includes(weekdayOf(day))) cost += COST.preferredDay;
  if (!commit || !ok) restore();
  if (!ok) return null;
  if (commit) {
    notes?.push({
      kind: "MOVE_OFF",
      date: day,
      employee_id: emp.id,
      message: from
        ? `${emp.name}'s weekly off moved from ${formatDate(from)} to ${formatDate(day)} to stay within ${emp.max_consecutive} days in a row.`
        : `${emp.name} gets an extra off on ${formatDate(day)} to stay within ${emp.max_consecutive} days in a row.`,
    });
  }
  return cost;
}

function countRunBreaches(model: RosterModel, emp: Employee): number {
  return model.workRuns(emp.id).reduce((n, r) => n + Math.max(0, r.length - emp.max_consecutive), 0);
}

/** Drop backup cover where the brand-process is fully staffed without it (or closed). */
function releaseRedundant(ctx: Context, model: RosterModel, notes: PlanNote[]): void {
  for (const d of ctx.days) {
    for (const emp of ctx.employees) {
      const en = model.entry(emp.id, d);
      if (!en || en.extra_cover.length === 0 || en.locked) continue;
      for (const bp of [...en.extra_cover]) {
        const required = ctx.required(bp, d);
        if (model.staff(bp, d) - 1 >= required) {
          model.removeCover(emp.id, d, bp);
          if (required > 0) {
            notes.push({ kind: "RELEASE", date: d, employee_id: emp.id, brand_process_id: bp, message: `${emp.name} no longer needed as backup for ${ctx.bpLabel(bp)} on ${formatDate(d)}.` });
          }
        }
      }
    }
  }
}
