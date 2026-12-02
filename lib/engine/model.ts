import type { Context } from "./context";
import { addDays } from "./dates";
import type { DayStatus, Entry, ISODate } from "./types";

const EPS = 1e-9;

export type Tier = 0 | 1 | 2;
export const TIER_LABEL: Record<Tier, string> = {
  0: "designated backup",
  1: "same pod, skilled",
  2: "other pod, skilled",
};

export interface BackupCandidate {
  employee_id: string;
  tier: Tier;
  load: number;
  sameBrand: boolean;
}

export interface CoverBlocker {
  employee_id: string;
  reason: string;
}

/**
 * A mutable roster grid with the questions every part of the engine asks:
 * who covers what, how loaded is someone, how long have they worked in a row.
 */
export class RosterModel {
  /** employee id → date → entry (only active employees, only dates in the month). */
  readonly grid = new Map<string, Map<ISODate, Entry>>();
  private readonly tail = new Map<string, Map<ISODate, Entry>>();

  constructor(readonly ctx: Context, entries: Entry[] = [], prevTail: Entry[] = []) {
    const dayset = new Set(ctx.days);
    for (const e of ctx.employees) this.grid.set(e.id, new Map());
    for (const en of entries) {
      const row = this.grid.get(en.employee_id);
      if (!row || !dayset.has(en.date)) continue;
      row.set(en.date, normalize(en));
    }
    for (const en of prevTail) {
      if (en.date >= ctx.days[0]) continue;
      let row = this.tail.get(en.employee_id);
      if (!row) this.tail.set(en.employee_id, (row = new Map()));
      row.set(en.date, normalize(en));
    }
  }

  clone(): RosterModel {
    const m = new RosterModel(this.ctx);
    for (const [emp, row] of this.grid) {
      const copy = m.grid.get(emp)!;
      for (const [d, en] of row) copy.set(d, { ...en, extra_cover: [...en.extra_cover] });
    }
    for (const [emp, row] of this.tail) m.tail.set(emp, new Map(row));
    return m;
  }

  entry(empId: string, date: ISODate): Entry | undefined {
    return this.grid.get(empId)?.get(date);
  }

  status(empId: string, date: ISODate): DayStatus | undefined {
    return this.entry(empId, date)?.status;
  }

  isWorking(empId: string, date: ISODate): boolean {
    return this.status(empId, date) === "WORK";
  }

  /** Write a full entry (creates it when missing). */
  put(entry: Entry): void {
    const row = this.grid.get(entry.employee_id);
    if (!row) return;
    row.set(entry.date, normalize(entry));
  }

  /** Change status; anything but WORK drops backup cover for that day. */
  setStatus(empId: string, date: ISODate, status: DayStatus, patch: Partial<Entry> = {}): void {
    const prev = this.entry(empId, date);
    const extra = status === "WORK" ? prev?.extra_cover ?? [] : [];
    this.put({
      employee_id: empId,
      date,
      status,
      extra_cover: [...extra],
      is_manual: prev?.is_manual ?? false,
      locked: prev?.locked ?? false,
      note: prev?.note ?? "",
      ...patch,
    });
  }

  addCover(empId: string, date: ISODate, bpId: string): void {
    const en = this.entry(empId, date);
    if (!en || en.status !== "WORK" || en.extra_cover.includes(bpId)) return;
    en.extra_cover = [...en.extra_cover, bpId].sort();
  }

  removeCover(empId: string, date: ISODate, bpId: string): void {
    const en = this.entry(empId, date);
    if (!en) return;
    en.extra_cover = en.extra_cover.filter((b) => b !== bpId);
  }

  /** Does this person count toward this brand-process today? */
  covers(empId: string, bpId: string, date: ISODate): boolean {
    const en = this.entry(empId, date);
    if (!en || en.status !== "WORK") return false;
    return this.ctx.isPrimary(empId, bpId) || en.extra_cover.includes(bpId);
  }

  /** Open brand-processes this person is doing today (own + backup cover). */
  openWork(empId: string, date: ISODate): string[] {
    const en = this.entry(empId, date);
    if (!en || en.status !== "WORK") return [];
    const out: string[] = [];
    for (const bp of this.ctx.primaryOf(empId)) if (this.ctx.required(bp, date) > 0) out.push(bp);
    for (const bp of en.extra_cover) if (!out.includes(bp) && this.ctx.bpById.has(bp) && this.ctx.required(bp, date) > 0) out.push(bp);
    return out;
  }

  /** People counting toward a brand-process today, sorted by id. */
  staffList(bpId: string, date: ISODate): string[] {
    const out: string[] = [];
    for (const e of this.ctx.employees) if (this.covers(e.id, bpId, date)) out.push(e.id);
    return out;
  }

  staff(bpId: string, date: ISODate): number {
    return this.staffList(bpId, date).length;
  }

  shortfall(bpId: string, date: ISODate): number {
    return Math.max(0, this.ctx.required(bpId, date) - this.staff(bpId, date));
  }

  load(empId: string, date: ISODate): number {
    let total = 0;
    for (const bp of this.openWork(empId, date)) total += this.ctx.bpById.get(bp)?.effort ?? 0;
    return Math.round(total * 1000) / 1000;
  }

  shifts(empId: string, date: ISODate): Set<string> {
    const s = new Set<string>();
    for (const bp of this.openWork(empId, date)) {
      const shift = this.ctx.bpById.get(bp)?.shift;
      if (shift) s.add(shift);
    }
    return s;
  }

  /** Why this person cannot take this cover today, or null if they can. */
  coverBlocker(empId: string, bpId: string, date: ISODate): string | null {
    const ctx = this.ctx;
    const emp = ctx.employeeById.get(empId);
    const bp = ctx.bpById.get(bpId);
    if (!emp || !bp || !emp.active) return "not an active employee";
    const st = this.status(empId, date);
    if (st !== "WORK") return describeStatus(st, ctx.approvedLeave(empId, date)?.type);
    if (this.covers(empId, bpId, date)) return "already covering it";
    if (!ctx.isSkilled(empId, bpId)) return `not trained for ${ctx.processById.get(bp.process_id)?.code ?? "this process"}`;
    const shifts = this.shifts(empId, date);
    if (shifts.size > 0 && !(shifts.size === 1 && shifts.has(bp.shift))) return `already on a ${[...shifts].join("/").toLowerCase()} shift`;
    const load = this.load(empId, date);
    if (load + bp.effort > emp.capacity + EPS) return `no capacity left (${fmt(load)}/${fmt(emp.capacity)})`;
    return null;
  }

  /**
   * Ranked people who could cover this brand-process today. Order: designated
   * backup → same pod → other pod; then someone already working on the same
   * brand; then the lightest load; then id (so results are deterministic).
   */
  backupCandidates(bpId: string, date: ISODate, exclude: Iterable<string> = []): BackupCandidate[] {
    const ctx = this.ctx;
    const skip = new Set(exclude);
    const pod = ctx.brandPodOf(bpId);
    const brandId = ctx.bpById.get(bpId)?.brand_id;
    const out: BackupCandidate[] = [];
    for (const e of ctx.employees) {
      if (skip.has(e.id) || ctx.isPrimary(e.id, bpId)) continue;
      if (this.coverBlocker(e.id, bpId, date) !== null) continue;
      const tier: Tier = ctx.isBackup(e.id, bpId) ? 0 : pod !== null && e.pod_id === pod ? 1 : 2;
      const sameBrand = this.openWork(e.id, date).some((b) => ctx.bpById.get(b)?.brand_id === brandId);
      out.push({ employee_id: e.id, tier, load: this.load(e.id, date), sameBrand });
    }
    out.sort(
      (a, b) =>
        a.tier - b.tier ||
        Number(b.sameBrand) - Number(a.sameBrand) ||
        a.load - b.load ||
        (a.employee_id < b.employee_id ? -1 : a.employee_id > b.employee_id ? 1 : 0),
    );
    return out;
  }

  /** Everyone who could in principle do this work, with the reason they can't today. */
  coverBlockers(bpId: string, date: ISODate): CoverBlocker[] {
    const out: CoverBlocker[] = [];
    for (const e of this.ctx.employees) {
      if (this.ctx.isPrimary(e.id, bpId) || !this.ctx.isSkilled(e.id, bpId)) continue;
      const reason = this.coverBlocker(e.id, bpId, date);
      if (reason) out.push({ employee_id: e.id, reason });
    }
    return out;
  }

  /** Status on any date, including last month's tail when known. */
  statusAt(empId: string, date: ISODate): DayStatus | undefined {
    if (date < this.ctx.days[0]) return this.tail.get(empId)?.get(date)?.status;
    return this.status(empId, date);
  }

  /** Consecutive WORK days immediately before `date` (looks into last month's tail when known). */
  runBefore(empId: string, date: ISODate): number {
    let n = 0;
    let d = addDays(date, -1);
    while (this.statusAt(empId, d) === "WORK") {
      n++;
      d = addDays(d, -1);
    }
    return n;
  }

  /** Consecutive WORK days immediately after `date`, up to and including `until`. */
  runAfter(empId: string, date: ISODate, until: ISODate): number {
    let n = 0;
    let d = addDays(date, 1);
    while (d <= until && this.status(empId, d) === "WORK") {
      n++;
      d = addDays(d, 1);
    }
    return n;
  }

  /** Longest WORK run touching the month (including last month's tail), with its bounds. */
  workRuns(empId: string): { start: ISODate; end: ISODate; length: number }[] {
    const runs: { start: ISODate; end: ISODate; length: number }[] = [];
    let start: ISODate | null = null;
    let length = 0;
    const first = this.ctx.days[0];
    const before = this.runBefore(empId, first);
    for (const d of this.ctx.days) {
      if (this.status(empId, d) === "WORK") {
        if (start === null) {
          start = d;
          length = d === first ? before : 0;
          if (d === first && before > 0) start = addDays(first, -before);
        }
        length++;
      } else if (start !== null) {
        runs.push({ start, end: addDays(d, -1), length });
        start = null;
        length = 0;
      }
    }
    if (start !== null) runs.push({ start, end: this.ctx.days[this.ctx.days.length - 1], length });
    return runs;
  }

  toEntries(): Entry[] {
    const out: Entry[] = [];
    for (const e of this.ctx.employees) {
      const row = this.grid.get(e.id)!;
      for (const d of this.ctx.days) {
        const en = row.get(d);
        if (en) out.push({ ...en, extra_cover: [...en.extra_cover] });
      }
    }
    return out;
  }
}

function normalize(en: Entry): Entry {
  return {
    employee_id: en.employee_id,
    date: en.date,
    status: en.status,
    extra_cover: en.status === "WORK" ? [...new Set(en.extra_cover ?? [])].sort() : [...(en.extra_cover ?? [])],
    is_manual: Boolean(en.is_manual),
    locked: Boolean(en.locked),
    note: en.note ?? "",
  };
}

export function describeStatus(st: DayStatus | undefined, leaveType?: string): string {
  switch (st) {
    case "WEEK_OFF":
      return "on weekly off";
    case "LEAVE":
      return leaveType === "SICK" ? "on sick leave" : "on planned leave";
    case "COMP_OFF":
      return "on comp-off";
    case "HOLIDAY":
      return "on public holiday";
    case "WORK":
      return "working";
    default:
      return "not rostered";
  }
}

export function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}
