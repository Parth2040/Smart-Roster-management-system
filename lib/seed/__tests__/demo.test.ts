import { describe, expect, it } from "vitest";
import { applyActions } from "../../engine/apply";
import { daysInMonth } from "../../engine/dates";
import { generateRoster, repairRoster } from "../../engine/generate";
import { validateSetup } from "../../engine/setup-check";
import { suggestFixes } from "../../engine/suggest";
import { validateRoster } from "../../engine/validate";
import type { Config, Issue } from "../../engine/types";
import { buildDemoConfig, DEMO_MONTH, DEMO_PREV_MONTH, DEMO_SCENARIOS } from "../demo";

const hard = (issues: Issue[]) => issues.filter((i) => i.severity === "hard");

function demo() {
  const cfg = buildDemoConfig();
  const dec = generateRoster(cfg, DEMO_PREV_MONTH);
  const tail = dec.roster.entries.filter((e) => e.date >= "2026-12-18");
  const jan = generateRoster(cfg, DEMO_MONTH, { prevTail: tail });
  return { cfg, dec, jan };
}

describe("demo dataset", () => {
  it("matches the staffing pattern the brief asks for", () => {
    const cfg = buildDemoConfig();
    expect(cfg.employees.length).toBeGreaterThanOrEqual(30);
    expect(cfg.pods.length).toBe(4);
    const ownersPerBrand = cfg.brands.map((b) => {
      const bps = cfg.brand_processes.filter((bp) => bp.brand_id === b.id).map((bp) => bp.id);
      return new Set(cfg.assignments.filter((a) => a.role === "PRIMARY" && bps.includes(a.brand_process_id)).map((a) => a.employee_id)).size;
    });
    const single = ownersPerBrand.filter((n) => n === 1).length;
    expect(single / cfg.brands.length).toBeCloseTo(0.8, 1);
    expect(ownersPerBrand.filter((n) => n > 1).every((n) => n <= 3)).toBe(true);
    // A shared process (several owners on one brand-process) exists.
    const owners = new Map<string, number>();
    for (const a of cfg.assignments) if (a.role === "PRIMARY") owners.set(a.brand_process_id, (owners.get(a.brand_process_id) ?? 0) + 1);
    expect([...owners.values()].some((n) => n >= 2)).toBe(true);
    // Every pod has a lead who is a member of that pod.
    for (const p of cfg.pods) expect(cfg.employees.find((e) => e.id === p.lead_id)?.pod_id).toBe(p.id);
  });

  it("has no setup problems", () => {
    expect(validateSetup(buildDemoConfig()).filter((i) => i.severity === "hard")).toEqual([]);
  });

  it("December is fully valid and January has exactly the three deliberate conflicts", () => {
    const { dec, jan } = demo();
    expect(hard(dec.issues)).toEqual([]);
    expect(hard(jan.issues).map((i) => [i.code, i.brand_process_id, i.date])).toEqual([
      ["COVERAGE_GAP", "bp-nimbus-ret", "2027-01-15"],
      ["COVERAGE_GAP", "bp-velvet-acc", "2027-01-21"],
      ["UNDERSTAFFED", "bp-velvet-acc", "2027-01-30"],
    ]);
    expect(jan.roster.entries.length).toBe(32 * daysInMonth(DEMO_MONTH).length);
  });

  for (const sc of DEMO_SCENARIOS) {
    it(`scenario "${sc.title}": impact is flagged, and repair keeps everyone else's schedule`, () => {
      const { cfg, jan } = demo();
      const changed: Config = structuredClone(cfg);
      changed.leaves.push({ id: "scenario", employee_id: sc.employee_id, start_date: sc.start_date, end_date: sc.end_date, type: sc.type, status: "APPROVED", note: "" });

      // Recorded but not yet re-planned: the roster still has them working.
      const stale = validateRoster(changed, jan.roster);
      expect(stale.some((i) => i.code === "WORK_ON_LEAVE" && i.employee_ids.includes(sc.employee_id))).toBe(true);

      // Mark the days as leave: the coverage impact becomes visible.
      const days = daysInMonth(DEMO_MONTH).filter((d) => d >= sc.start_date && d <= sc.end_date);
      const marked = applyActions(jan.roster, days.map((date) => ({ type: "SET_STATUS" as const, employee_id: sc.employee_id, date, status: "LEAVE" as const })));
      const impact = hard(validateRoster(changed, marked)).filter((i) => !hard(jan.issues).some((j) => j.key === i.key));

      // Every new gap has at least one pre-validated suggestion.
      for (const gap of impact) {
        const res = suggestFixes(changed, marked, gap.key);
        expect(res.suggestions.length + res.manualOptions.length).toBeGreaterThan(0);
      }

      // Automatic repair: no new hard problems, and only the changed days move.
      const repaired = repairRoster(changed, marked);
      expect(hard(repaired.issues).map((i) => i.key)).toEqual(hard(jan.issues).map((i) => i.key));
      const moved = repaired.roster.entries.filter((e) => {
        const o = marked.entries.find((x) => x.employee_id === e.employee_id && x.date === e.date)!;
        return o.status !== e.status;
      });
      expect(moved.length).toBeLessThanOrEqual(4);
    });
  }
});
