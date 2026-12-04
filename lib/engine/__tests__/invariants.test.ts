import { describe, expect, it } from "vitest";
import { ALL_DAYS, MON_TO_SAT } from "../calendar";
import { generateRoster, repairRoster } from "../generate";
import { validateSetup } from "../setup-check";
import { validateRoster } from "../validate";
import type { CalendarRule, Config, Shift, Weekday } from "../types";

/** Small seeded PRNG so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomConfig(seed: number, month: string): Config {
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const procs = ["cs", "acc", "ndr", "ret"];
  const cfg: Config = {
    pods: [],
    employees: [],
    processes: procs.map((p) => ({ id: p, code: p.toUpperCase(), name: p })),
    brands: [],
    brand_processes: [],
    assignments: [],
    holidays: [],
    leaves: [],
  };
  const podCount = int(1, 3);
  for (let p = 0; p < podCount; p++) cfg.pods.push({ id: `p${p}`, name: `Pod ${p}`, lead_id: null });
  const empCount = int(4, 18);
  for (let i = 0; i < empCount; i++) {
    const skills = procs.filter(() => r() < 0.5);
    cfg.employees.push({
      id: `e${String(i).padStart(2, "0")}`,
      name: `E${i}`,
      pod_id: `p${i % podCount}`,
      offs_per_week: 1,
      max_consecutive: 6,
      preferred_off_days: r() < 0.4 ? [pick([0, 6, 3] as Weekday[])] : [],
      skills,
      capacity: pick([1, 1.5, 1.5, 2]),
      comp_off_balance: 0,
      active: r() > 0.05,
    });
  }
  const rules: CalendarRule[] = ["ALL_365", "NO_PH", "NO_SUN_PH"];
  let a = 0;
  const brandCount = int(2, Math.max(2, empCount));
  for (let b = 0; b < brandCount; b++) {
    const pod = `p${b % podCount}`;
    cfg.brands.push({ id: `b${b}`, name: `Brand ${b}`, pod_id: pod, active: true });
    const podEmps = cfg.employees.filter((e) => e.pod_id === pod);
    const owners = r() < 0.8 ? [pick(podEmps)] : [pick(podEmps), pick(podEmps), pick(podEmps)];
    for (const proc of procs.filter(() => r() < 0.5).concat(["cs"]).filter((x, i, xs) => xs.indexOf(x) === i)) {
      const rule = pick(rules);
      const id = `b${b}-${proc}`;
      cfg.brand_processes.push({
        id,
        brand_id: `b${b}`,
        process_id: proc,
        calendar_rule: rule,
        working_days: rule === "NO_SUN_PH" ? MON_TO_SAT : ALL_DAYS,
        open_on_holidays: rule === "ALL_365",
        min_staff: 1,
        day_overrides: owners.length > 1 && r() < 0.3 ? { SAT: 2 } : {},
        shift: "GENERAL" as Shift,
        effort: pick([0.2, 0.3, 0.5]),
        active: true,
      });
      for (const o of new Set(owners)) cfg.assignments.push({ id: `a${a++}`, employee_id: o.id, brand_process_id: id, role: "PRIMARY" });
      if (r() < 0.3) cfg.assignments.push({ id: `a${a++}`, employee_id: pick(cfg.employees).id, brand_process_id: id, role: "BACKUP" });
    }
  }
  const days = Array.from({ length: 28 }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  for (let h = 0; h < int(0, 2); h++) cfg.holidays.push({ id: `h${h}`, date: pick(days), name: "Holiday" });
  for (let l = 0; l < int(0, 6); l++) {
    const start = pick(days);
    const end = days[Math.min(days.length - 1, days.indexOf(start) + int(0, 4))];
    cfg.leaves.push({
      id: `l${l}`,
      employee_id: pick(cfg.employees).id,
      start_date: start,
      end_date: end,
      type: pick(["PLANNED", "SICK", "COMP_OFF"] as const),
      status: r() < 0.8 ? "APPROVED" : "PENDING",
      note: "",
    });
  }
  return cfg;
}

const NEVER = ["WORK_ON_LEAVE", "NO_WEEKLY_OFF", "MAX_CONSECUTIVE", "UNSKILLED_COVER", "COVER_WHILE_OFF", "NOT_ROSTERED", "INVALID_STATUS", "LEAVE_MISMATCH", "IDLE_WORKDAY"];

describe("generator invariants on random teams", { timeout: 60_000 }, () => {
  for (const month of ["2026-12", "2027-01", "2027-02", "2027-03"]) {
    it(`holds for 75 random configs in ${month}`, () => {
      for (let seed = 1; seed <= 75; seed++) {
        const cfg = randomConfig(seed * 7919 + month.charCodeAt(6), month);
        const setup = validateSetup(cfg);
        const { roster, issues } = generateRoster(cfg, month);
        const ctxt = `seed ${seed} ${month}`;

        // 1. Things the generator must never do.
        const bad = issues.filter((i) => NEVER.includes(i.code));
        expect(bad.map((i) => `${ctxt}: ${i.message}`)).toEqual([]);

        // 2. Backups never push anyone over capacity or across shifts
        //    (people already overloaded by their own setup are excluded).
        const overloadedBySetup = new Set(setup.filter((s) => s.code === "PRIMARY_OVERLOAD" || s.code === "PRIMARY_SHIFT_CLASH").map((s) => s.employee_id));
        const capacity = issues.filter((i) => (i.code === "OVER_CAPACITY" || i.code === "SHIFT_CLASH") && !overloadedBySetup.has(i.employee_ids[0]));
        expect(capacity.map((i) => `${ctxt}: ${i.message}`)).toEqual([]);

        // 3. The independent validator agrees with what the generator reported.
        expect(validateRoster(cfg, roster).map((i) => i.key)).toEqual(issues.map((i) => i.key));

        // 4. Deterministic.
        expect(generateRoster(cfg, month).roster).toEqual(roster);

        // 5. Repairing an unchanged roster changes nothing.
        const repaired = repairRoster(cfg, roster).roster;
        expect(repaired.entries.map((e) => `${e.employee_id}${e.date}${e.status}${e.extra_cover}`)).toEqual(
          roster.entries.map((e) => `${e.employee_id}${e.date}${e.status}${e.extra_cover}`),
        );

        // 6. Every active employee has exactly one entry per day.
        const active = cfg.employees.filter((e) => e.active).length;
        expect(roster.entries.length).toBe(active * new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate());
      }
    });
  }
});
