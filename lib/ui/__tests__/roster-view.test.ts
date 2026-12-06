import { describe, expect, it } from "vitest";
import { Context } from "../../engine/context";
import { generateRoster, repairRoster } from "../../engine/generate";
import { RosterModel } from "../../engine/model";
import type { Config, Issue, Roster } from "../../engine/types";
import { buildDemoConfig, DEMO_MONTH, DEMO_PREV_MONTH, DEMO_SCENARIOS } from "../../seed/demo";
import {
  coverageLabel,
  coverageState,
  highlightDays,
  parseRosterView,
  pickSelection,
  relatedIds,
  ROSTER_VIEWS,
  rosterHref,
  viewOptions,
  viewScope,
  type ScopedView,
} from "../roster-view";

/** The demo month as the app holds it, and the same month after an absence is recorded and re-planned. */
function demo() {
  const cfg = buildDemoConfig();
  const dec = generateRoster(cfg, DEMO_PREV_MONTH);
  const tail = dec.roster.entries.filter((e) => e.date >= "2026-12-18");
  const jan = generateRoster(cfg, DEMO_MONTH, { prevTail: tail });
  return { cfg, roster: jan.roster };
}

function withAbsence(cfg: Config, roster: Roster, employee_id: string, start_date: string, end_date: string) {
  const next: Config = structuredClone(cfg);
  next.leaves.push({ id: "test-leave", employee_id, start_date, end_date, type: "SICK", status: "APPROVED", note: "" });
  const repaired = repairRoster(next, roster);
  const ctx = new Context(next, DEMO_MONTH);
  return { ctx, model: new RosterModel(ctx, repaired.roster.entries, repaired.roster.prev_tail ?? []), roster: repaired.roster };
}

describe("which view the URL opens", () => {
  it("reads the view from the address and falls back to Company", () => {
    for (const v of ROSTER_VIEWS) expect(parseRosterView(v.id)).toBe(v.id);
    expect(parseRosterView(null)).toBe("company");
    expect(parseRosterView(undefined)).toBe("company");
    expect(parseRosterView("nonsense")).toBe("company");
  });

  it("builds roster links that name the view, the selection and the dates to highlight", () => {
    expect(rosterHref("2027-01")).toBe("/roster?month=2027-01&view=company");
    expect(rosterHref("2027-01", { view: "pod", id: "pod-beacon" })).toBe("/roster?month=2027-01&view=pod&id=pod-beacon");
    expect(rosterHref("2027-01", { view: "employee", id: "e-priya", from: "2027-01-13", to: "2027-01-13" })).toBe("/roster?month=2027-01&view=employee&id=e-priya&from=2027-01-13");
    expect(rosterHref("2027-01", { view: "coverage", id: "ignored", from: "2027-01-15", to: "2027-01-16" })).toBe("/roster?month=2027-01&view=coverage&from=2027-01-15&to=2027-01-16");
  });

  it("keeps only the highlight dates that fall in the month and ignores bad input", () => {
    const days = new Context(buildDemoConfig(), DEMO_MONTH).days;
    expect(highlightDays(days, "2027-01-15", "2027-01-16")).toEqual(["2027-01-15", "2027-01-16"]);
    expect(highlightDays(days, "2027-01-13", null)).toEqual(["2027-01-13"]);
    expect(highlightDays(days, "2027-01-30", "2027-02-02")).toEqual(["2027-01-30", "2027-01-31"]);
    expect(highlightDays(days, "2027-01-20", "2027-01-10")).toEqual(["2027-01-20"]);
    expect(highlightDays(days, null, "2027-01-10")).toEqual([]);
    expect(highlightDays(days, "13 Jan", "x")).toEqual([]);
    expect(highlightDays(days, "2027-03-01", "2027-03-02")).toEqual([]);
  });
});

describe("tabs follow the person, pod or brand being looked at", () => {
  const { cfg } = demo();
  const ctx = new Context(cfg, DEMO_MONTH);
  const scoped: ScopedView[] = ["pod", "brand", "process", "employee"];

  it("opens on the first option when nothing has been looked at yet", () => {
    for (const v of scoped) expect(pickSelection(ctx, v)).toBe(viewOptions(ctx, v)[0].id);
    expect(viewOptions(ctx, "company")).toEqual([]);
    expect(viewOptions(ctx, "coverage")).toEqual([]);
  });

  it("opens every tab on what belongs to each person", () => {
    for (const emp of ctx.employees) {
      const focus = { view: "employee" as const, id: emp.id };
      expect(pickSelection(ctx, "employee", { focus })).toBe(emp.id);
      expect(pickSelection(ctx, "pod", { focus })).toBe(emp.pod_id);
      const owned = ctx.primaryOf(emp.id).map((id) => ctx.bpById.get(id)!);
      if (owned.length === 0) continue;
      expect(owned.map((bp) => bp.brand_id)).toContain(pickSelection(ctx, "brand", { focus }));
      expect(owned.map((bp) => bp.process_id)).toContain(pickSelection(ctx, "process", { focus }));
    }
  });

  it("opens the brand's pod, processes and owners from a brand, and the pod's from a pod", () => {
    for (const brand of cfg.brands.filter((b) => b.active)) {
      const focus = { view: "brand" as const, id: brand.id };
      expect(pickSelection(ctx, "pod", { focus })).toBe(brand.pod_id);
      const bps = ctx.bps.filter((bp) => bp.brand_id === brand.id);
      expect(bps.map((bp) => bp.process_id)).toContain(pickSelection(ctx, "process", { focus }));
      expect(bps.flatMap((bp) => ctx.ownersOf(bp.id))).toContain(pickSelection(ctx, "employee", { focus }));
    }
    for (const pod of cfg.pods) {
      const focus = { view: "pod" as const, id: pod.id };
      expect(ctx.brandById.get(pickSelection(ctx, "brand", { focus })!)?.pod_id).toBe(pod.id);
      expect(pickSelection(ctx, "employee", { focus })).toBe(pod.lead_id);
    }
  });

  it("keeps an earlier choice when it still fits, and drops it when it does not", () => {
    const focus = { view: "pod" as const, id: cfg.pods[1].id };
    const brands = relatedIds(ctx, "brand", focus)!;
    expect(brands.length).toBeGreaterThan(1);
    expect(pickSelection(ctx, "brand", { focus, remembered: brands[1] })).toBe(brands[1]);
    const other = cfg.brands.find((b) => b.active && b.pod_id !== cfg.pods[1].id)!;
    expect(pickSelection(ctx, "brand", { focus, remembered: other.id })).toBe(brands[0]);
    // With nothing in focus the earlier choice is used; a deleted one is ignored.
    expect(pickSelection(ctx, "brand", { remembered: other.id })).toBe(other.id);
    expect(pickSelection(ctx, "brand", { remembered: "brand-deleted" })).toBe(viewOptions(ctx, "brand")[0].id);
    expect(pickSelection(ctx, "pod", { focus: { view: "employee", id: "e-nobody" }, remembered: cfg.pods[2].id })).toBe(cfg.pods[2].id);
  });
});

describe("a re-planned absence shows in every view", () => {
  for (const sc of DEMO_SCENARIOS) {
    it(`${sc.title}: the absent days and each backup appear in the pod, brand, process and employee views`, () => {
      const { cfg, roster } = demo();
      const { ctx, model } = withAbsence(cfg, roster, sc.employee_id, sc.start_date, sc.end_date);
      const days = ctx.days.filter((d) => d >= sc.start_date && d <= sc.end_date);
      const emp = ctx.employeeById.get(sc.employee_id)!;
      const owned = ctx.primaryOf(emp.id).map((id) => ctx.bpById.get(id)!);

      // The person is off on every day of the absence, whichever view reads the model.
      for (const d of days) expect(model.isWorking(emp.id, d)).toBe(false);

      // Company and Coverage show everyone and every brand process.
      for (const v of ["company", "coverage"] as const) {
        const all = viewScope(ctx, model, v, null);
        expect(all.people.length).toBe(ctx.employees.length);
        expect(all.bpIds.length).toBe(ctx.bps.length);
      }

      // Their own views include them and what they own.
      const employee = viewScope(ctx, model, "employee", emp.id);
      expect(employee.people.map((p) => p.id)).toEqual([emp.id]);
      expect(employee.bpIds.sort()).toEqual(owned.map((bp) => bp.id).sort());
      const pod = viewScope(ctx, model, "pod", emp.pod_id!);
      expect(pod.people.map((p) => p.id)).toContain(emp.id);

      // Whoever stepped in on those days is listed in the pod, brand and process views of the work they cover.
      let backups = 0;
      for (const bp of owned) {
        for (const d of days) {
          for (const p of ctx.employees) {
            if (!model.entry(p.id, d)?.extra_cover.includes(bp.id)) continue;
            backups += 1;
            const views: [ScopedView, string][] = [
              ["pod", ctx.brandById.get(bp.brand_id)!.pod_id!],
              ["brand", bp.brand_id],
              ["process", bp.process_id],
            ];
            for (const [view, id] of views) {
              const scope = viewScope(ctx, model, view, id);
              expect(scope.bpIds, `${view} lists ${bp.id}`).toContain(bp.id);
              expect(scope.people.map((x) => x.id), `${view} lists backup ${p.id}`).toContain(p.id);
              expect(scope.people.map((x) => x.id), `${view} lists owner ${emp.id}`).toContain(emp.id);
            }
          }
        }
      }
      if (sc.id === "sole-owner-sick") expect(backups).toBeGreaterThan(0);
    });
  }

  it("each view lists only the issues that belong to it", () => {
    const { cfg, roster } = demo();
    const ctx = new Context(cfg, DEMO_MONTH);
    const model = new RosterModel(ctx, roster.entries, roster.prev_tail ?? []);
    const bp = ctx.bpById.get("bp-nimbus-ret")!;
    const podId = ctx.brandById.get(bp.brand_id)!.pod_id!;
    const otherPod = cfg.pods.find((p) => p.id !== podId)!.id;
    const otherBrand = cfg.brands.find((b) => b.active && b.id !== bp.brand_id)!.id;
    const issue: Issue = { key: "k", code: "COVERAGE_GAP", severity: "hard", message: "", details: [], brand_id: bp.brand_id, brand_process_id: bp.id, date: "2027-01-15", employee_ids: [] };
    expect(viewScope(ctx, model, "company", null).includesIssue(issue)).toBe(true);
    expect(viewScope(ctx, model, "pod", podId).includesIssue(issue)).toBe(true);
    expect(viewScope(ctx, model, "pod", otherPod).includesIssue(issue)).toBe(false);
    expect(viewScope(ctx, model, "brand", bp.brand_id).includesIssue(issue)).toBe(true);
    expect(viewScope(ctx, model, "brand", otherBrand).includesIssue(issue)).toBe(false);
    expect(viewScope(ctx, model, "process", bp.process_id).includesIssue(issue)).toBe(true);
    expect(viewScope(ctx, model, "employee", "e-priya").includesIssue(issue)).toBe(false);
  });
});

describe("coverage cells", () => {
  it("says closed, covered by owners, covered with a backup, or short", () => {
    expect(coverageState(0, 0, 0)).toBe("closed");
    expect(coverageState(1, 1, 0)).toBe("owners");
    expect(coverageState(1, 1, 1)).toBe("backup");
    expect(coverageState(2, 1, 1)).toBe("short");
    expect(coverageState(1, 0, 0)).toBe("short");
  });

  it("is blank when an owner covers, B for a backup, and shows the count when short or more than one is needed", () => {
    expect(coverageLabel(0, 0, 0)).toBe("");
    expect(coverageLabel(1, 1, 0)).toBe("");
    expect(coverageLabel(1, 1, 1)).toBe("B");
    expect(coverageLabel(1, 0, 0)).toBe("0/1");
    expect(coverageLabel(2, 2, 0)).toBe("2/2");
    expect(coverageLabel(3, 2, 1)).toBe("2/3");
  });

  it("changes on the day a sole owner is replaced by a backup", () => {
    const { cfg, roster } = demo();
    const sc = DEMO_SCENARIOS[0];
    const before = new RosterModel(new Context(cfg, DEMO_MONTH), roster.entries, roster.prev_tail ?? []);
    const { ctx, model } = withAbsence(cfg, roster, sc.employee_id, sc.start_date, sc.end_date);
    const state = (m: RosterModel, c: Context, bpId: string) => {
      const staff = m.staffList(bpId, sc.start_date);
      return coverageState(c.requirement(bpId, sc.start_date).required, staff.length, staff.filter((s) => !c.isPrimary(s, bpId)).length);
    };
    const open = ctx.primaryOf(sc.employee_id).filter((bpId) => ctx.requirement(bpId, sc.start_date).required > 0);
    expect(open.length).toBeGreaterThan(0);
    for (const bpId of open) {
      expect(state(before, before.ctx, bpId)).toBe("owners");
      expect(state(model, ctx, bpId)).toBe("backup");
    }
  });
});
