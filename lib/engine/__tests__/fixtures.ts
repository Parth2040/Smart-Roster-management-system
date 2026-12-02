import { ALL_DAYS, MON_TO_SAT } from "../calendar";
import type { Assignment, BrandProcess, CalendarRule, Config, Employee, Leave, Shift, Weekday } from "../types";

/** Tiny builder for test configs. */
export class ConfigBuilder {
  config: Config = { pods: [], employees: [], processes: [], brands: [], brand_processes: [], assignments: [], holidays: [], leaves: [] };
  private n = 0;

  constructor() {
    for (const code of ["CS", "ACC", "NDR", "RET"]) this.config.processes.push({ id: code.toLowerCase(), code, name: code });
  }

  pod(id: string, lead: string | null = null) {
    this.config.pods.push({ id, name: `Pod ${id}`, lead_id: lead });
    return this;
  }

  emp(id: string, pod: string, opts: Partial<Employee> = {}) {
    this.config.employees.push({
      id,
      name: id,
      pod_id: pod,
      offs_per_week: 1,
      max_consecutive: 6,
      preferred_off_days: [],
      skills: [],
      capacity: 1.5,
      comp_off_balance: 0,
      active: true,
      ...opts,
    });
    return this;
  }

  brand(id: string, pod: string) {
    this.config.brands.push({ id, name: id, pod_id: pod, active: true });
    return this;
  }

  /** Add a brand-process; returns its id. */
  bp(brand: string, process: string, rule: CalendarRule = "ALL_365", opts: Partial<BrandProcess> = {}): string {
    const id = `${brand}-${process}`;
    const working_days: Weekday[] = rule === "NO_SUN_PH" ? MON_TO_SAT : ALL_DAYS;
    this.config.brand_processes.push({
      id,
      brand_id: brand,
      process_id: process,
      calendar_rule: rule,
      working_days,
      open_on_holidays: rule === "ALL_365",
      min_staff: 1,
      day_overrides: {},
      shift: "GENERAL" as Shift,
      effort: 0.5,
      active: true,
      ...opts,
    });
    return id;
  }

  assign(employee_id: string, brand_process_id: string, role: Assignment["role"] = "PRIMARY") {
    this.config.assignments.push({ id: `a${++this.n}`, employee_id, brand_process_id, role });
    return this;
  }

  holiday(date: string, name = "Holiday") {
    this.config.holidays.push({ id: `h${++this.n}`, date, name });
    return this;
  }

  leave(employee_id: string, start_date: string, end_date = start_date, opts: Partial<Leave> = {}) {
    this.config.leaves.push({ id: `l${++this.n}`, employee_id, start_date, end_date, type: "PLANNED", status: "APPROVED", note: "", ...opts });
    return this;
  }

  build(): Config {
    return structuredClone(this.config);
  }
}
