import { requirementOn, type DayRequirement } from "./calendar";
import { daysInMonth, weeksOfMonth, type WeekBlock } from "./dates";
import type { Brand, BrandProcess, Config, Employee, Holiday, ISODate, Leave, MonthKey, Process } from "./types";

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Read-only index over a Config for one month. Built once, then shared by the
 * generator, the validator and the suggestion engine so they all agree on the
 * same facts (who owns what, what is required, who is on leave).
 */
export class Context {
  readonly month: MonthKey;
  readonly days: ISODate[];
  readonly weeks: WeekBlock[];
  /** Active employees, sorted by id (the deterministic processing order). */
  readonly employees: Employee[];
  /** Active brand-processes whose brand and process exist and are active, sorted by id. */
  readonly bps: BrandProcess[];

  readonly employeeById = new Map<string, Employee>();
  readonly bpById = new Map<string, BrandProcess>();
  readonly brandById = new Map<string, Brand>();
  readonly processById = new Map<string, Process>();
  readonly podNameById = new Map<string, string>();
  readonly holidays = new Map<ISODate, Holiday>();

  /** employee id → active brand-process ids they own (PRIMARY). */
  readonly primaryBps = new Map<string, string[]>();
  /** brand-process id → active employee ids who own it (PRIMARY). */
  readonly primariesOf = new Map<string, string[]>();
  /** brand-process id → active employee ids designated as BACKUP. */
  readonly backupsOf = new Map<string, Set<string>>();
  /** employee id → process ids they can do (skills + anything they own). */
  readonly skillSet = new Map<string, Set<string>>();

  private readonly req = new Map<string, Map<ISODate, DayRequirement>>();
  private readonly approved = new Map<string, Map<ISODate, Leave>>();
  private readonly pending = new Map<string, Map<ISODate, Leave>>();

  constructor(readonly config: Config, month: MonthKey) {
    this.month = month;
    this.days = daysInMonth(month);
    this.weeks = weeksOfMonth(month);

    for (const p of config.pods) this.podNameById.set(p.id, p.name);
    for (const b of config.brands) this.brandById.set(b.id, b);
    for (const p of config.processes) this.processById.set(p.id, p);
    for (const h of config.holidays) if (!this.holidays.has(h.date)) this.holidays.set(h.date, h);
    for (const e of config.employees) this.employeeById.set(e.id, e);

    this.employees = config.employees.filter((e) => e.active).sort(byId);
    const activeEmp = new Set(this.employees.map((e) => e.id));

    this.bps = config.brand_processes
      .filter((bp) => {
        const brand = this.brandById.get(bp.brand_id);
        return bp.active && brand?.active === true && this.processById.has(bp.process_id);
      })
      .sort(byId);
    for (const bp of config.brand_processes) this.bpById.set(bp.id, bp);
    const activeBp = new Set(this.bps.map((bp) => bp.id));

    for (const e of this.employees) {
      this.primaryBps.set(e.id, []);
      this.skillSet.set(e.id, new Set(e.skills ?? []));
    }
    for (const bp of this.bps) {
      this.primariesOf.set(bp.id, []);
      this.backupsOf.set(bp.id, new Set());
    }
    const assignments = [...config.assignments].sort(byId);
    for (const a of assignments) {
      if (!activeEmp.has(a.employee_id) || !activeBp.has(a.brand_process_id)) continue;
      if (a.role === "PRIMARY") {
        const owned = this.primaryBps.get(a.employee_id)!;
        if (!owned.includes(a.brand_process_id)) owned.push(a.brand_process_id);
        const owners = this.primariesOf.get(a.brand_process_id)!;
        if (!owners.includes(a.employee_id)) owners.push(a.employee_id);
        this.skillSet.get(a.employee_id)!.add(this.bpById.get(a.brand_process_id)!.process_id);
      } else {
        this.backupsOf.get(a.brand_process_id)!.add(a.employee_id);
      }
    }
    for (const owners of this.primariesOf.values()) owners.sort();

    for (const bp of this.bps) {
      const brand = this.brandById.get(bp.brand_id);
      const perDay = new Map<ISODate, DayRequirement>();
      for (const d of this.days) perDay.set(d, requirementOn(bp, d, this.holidays.has(d), brand?.active !== false));
      this.req.set(bp.id, perDay);
    }

    for (const l of [...config.leaves].sort(byId)) {
      if (!activeEmp.has(l.employee_id) || l.end_date < l.start_date) continue;
      const target = l.status === "APPROVED" ? this.approved : this.pending;
      let map = target.get(l.employee_id);
      if (!map) target.set(l.employee_id, (map = new Map()));
      for (const d of this.days) if (d >= l.start_date && d <= l.end_date && !map.has(d)) map.set(d, l);
    }
  }

  isHoliday(date: ISODate): boolean {
    return this.holidays.has(date);
  }

  /** Required headcount for a brand-process on a date (0 = closed). Dates outside the month are computed on demand. */
  requirement(bpId: string, date: ISODate): DayRequirement {
    const cached = this.req.get(bpId)?.get(date);
    if (cached) return cached;
    const bp = this.bpById.get(bpId);
    if (!bp || !this.bps.includes(bp)) return { required: 0, closedReason: "INACTIVE" };
    return requirementOn(bp, date, this.holidays.has(date), this.brandById.get(bp.brand_id)?.active !== false);
  }

  required(bpId: string, date: ISODate): number {
    return this.requirement(bpId, date).required;
  }

  approvedLeave(employeeId: string, date: ISODate): Leave | undefined {
    return this.approved.get(employeeId)?.get(date);
  }

  pendingLeave(employeeId: string, date: ISODate): Leave | undefined {
    return this.pending.get(employeeId)?.get(date);
  }

  primaryOf(employeeId: string): string[] {
    return this.primaryBps.get(employeeId) ?? [];
  }

  ownersOf(bpId: string): string[] {
    return this.primariesOf.get(bpId) ?? [];
  }

  isPrimary(employeeId: string, bpId: string): boolean {
    return this.ownersOf(bpId).includes(employeeId);
  }

  isBackup(employeeId: string, bpId: string): boolean {
    return this.backupsOf.get(bpId)?.has(employeeId) ?? false;
  }

  /** Can this person do the work of this brand-process? */
  isSkilled(employeeId: string, bpId: string): boolean {
    const bp = this.bpById.get(bpId);
    if (!bp) return false;
    return this.isPrimary(employeeId, bpId) || this.isBackup(employeeId, bpId) || (this.skillSet.get(employeeId)?.has(bp.process_id) ?? false);
  }

  brandPodOf(bpId: string): string | null {
    const bp = this.bpById.get(bpId);
    return (bp && this.brandById.get(bp.brand_id)?.pod_id) ?? null;
  }

  employeeName(id: string): string {
    return this.employeeById.get(id)?.name ?? id;
  }

  bpLabel(bpId: string): string {
    const bp = this.bpById.get(bpId);
    if (!bp) return bpId;
    const brand = this.brandById.get(bp.brand_id)?.name ?? bp.brand_id;
    const proc = this.processById.get(bp.process_id)?.code ?? bp.process_id;
    return `${brand} · ${proc}`;
  }

  /** Is the person's own work closed for the whole day? (false when they own nothing) */
  allOwnClosed(employeeId: string, date: ISODate): boolean {
    const own = this.primaryOf(employeeId);
    return own.length > 0 && own.every((bp) => this.required(bp, date) === 0);
  }

  /** Would any of the person's own work have been open if the date were not a public holiday? */
  ownOpenIgnoringHoliday(employeeId: string, date: ISODate): boolean {
    return this.primaryOf(employeeId).some((bpId) => {
      const bp = this.bpById.get(bpId)!;
      return requirementOn(bp, date, false, this.brandById.get(bp.brand_id)?.active !== false).required > 0;
    });
  }
}
