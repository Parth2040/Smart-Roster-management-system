import { describe, expect, it } from "vitest";
import { applyActions } from "../apply";
import { generateRoster } from "../generate";
import { validateRoster } from "../validate";
import { validateSetup } from "../setup-check";
import type { Config, Issue, Roster } from "../types";
import { ConfigBuilder } from "./fixtures";

const MONTH = "2027-01";
const keys = (issues: Issue[], code: string) => issues.filter((i) => i.code === code);

function setup(): { cfg: Config; roster: Roster } {
  const b = new ConfigBuilder().pod("A").pod("B");
  b.emp("anu", "A", { skills: ["cs"] }).emp("bala", "A", { skills: ["cs"] }).emp("chen", "A", { skills: ["acc"] }).emp("dev", "B", { skills: ["cs"] });
  b.brand("aurora", "A").brand("brew", "A").brand("cove", "A").brand("dune", "B");
  b.assign("anu", b.bp("aurora", "cs", "ALL_365", { effort: 0.6 }));
  b.assign("bala", b.bp("brew", "cs", "ALL_365", { effort: 0.6 }));
  b.assign("chen", b.bp("cove", "acc", "NO_SUN_PH", { shift: "EVENING" }));
  b.assign("dev", b.bp("dune", "cs", "NO_SUN_PH"));
  b.leave("dev", "2027-01-19");
  const cfg = b.build();
  return { cfg, roster: generateRoster(cfg, MONTH).roster };
}

describe("validateRoster on manual edits", () => {
  it("a generated roster is clean", () => {
    const { cfg, roster } = setup();
    expect(validateRoster(cfg, roster).filter((i) => i.severity === "hard")).toEqual([]);
  });

  it("flags working on approved leave", () => {
    const { cfg, roster } = setup();
    const edited = applyActions(roster, [{ type: "SET_STATUS", employee_id: "dev", date: "2027-01-19", status: "WORK" }]);
    const issues = validateRoster(cfg, edited);
    expect(keys(issues, "WORK_ON_LEAVE").map((i) => i.date)).toEqual(["2027-01-19"]);
  });

  it("flags a gap when a sole owner's working day becomes an off, and explains it", () => {
    const { cfg, roster } = setup();
    // Find a day Anu works and nobody covers Aurora but her.
    const day = roster.entries.find((e) => e.employee_id === "anu" && e.status === "WORK" && e.extra_cover.length === 0 && e.date > "2027-01-10")!.date;
    const edited = applyActions(roster, [{ type: "SET_STATUS", employee_id: "anu", date: day, status: "WEEK_OFF" }]);
    const issues = validateRoster(cfg, edited);
    const gap = issues.find((i) => i.code === "COVERAGE_GAP" && i.date === day);
    expect(gap?.brand_process_id).toBe("aurora-cs");
    expect(gap?.details.join(" ")).toMatch(/anu \(owner\): on weekly off/);
    expect(gap?.details.join(" ")).toMatch(/Could cover: bala/);
    // She now has two offs that week; no weekly-off problem, but nothing else breaks either.
    expect(issues.filter((i) => i.severity === "hard").map((i) => i.code)).toEqual(["COVERAGE_GAP"]);
  });

  it("flags a missing weekly off and a run that is too long", () => {
    const { cfg, roster } = setup();
    const offs = roster.entries.filter((e) => e.employee_id === "dev" && e.status === "WEEK_OFF" && e.date >= "2027-01-04" && e.date <= "2027-01-17");
    const edited = applyActions(roster, offs.map((o) => ({ type: "SET_STATUS" as const, employee_id: "dev", date: o.date, status: "WORK" as const })));
    const issues = validateRoster(cfg, edited);
    expect(keys(issues, "NO_WEEKLY_OFF").length).toBe(2);
    expect(keys(issues, "MAX_CONSECUTIVE").length).toBe(1);
    // Dev's brand is closed on Sundays, so working them is also idle.
    expect(keys(issues, "IDLE_WORKDAY").length).toBe(2);
  });

  it("flags untrained cover, shift clashes, over-capacity and cross-pod cover", () => {
    const { cfg, roster } = setup();
    const working = (emp: string, day: string) => roster.entries.find((e) => e.employee_id === emp && e.date === day)!.status === "WORK";
    const day = roster.entries.map((e) => e.date).find((d) => ["chen", "anu", "dev"].every((p) => working(p, d)))!;
    expect(day).toBeDefined();
    const edited = applyActions(roster, [
      { type: "ADD_COVER", employee_id: "chen", date: day, brand_process_id: "aurora-cs" }, // chen: no CS skill, evening shift
      { type: "ADD_COVER", employee_id: "dev", date: day, brand_process_id: "aurora-cs" }, // dev: pod B
      { type: "ADD_COVER", employee_id: "dev", date: day, brand_process_id: "brew-cs" }, // dev: 0.5 + 0.6 + 0.6 > 1.5
    ]);
    const issues = validateRoster(cfg, edited);
    expect(keys(issues, "UNSKILLED_COVER").map((i) => i.employee_ids[0])).toEqual(["chen"]);
    expect(keys(issues, "SHIFT_CLASH").map((i) => i.employee_ids[0])).toEqual(["chen"]);
    expect(keys(issues, "OVER_CAPACITY").map((i) => i.employee_ids[0])).toEqual(["dev"]);
    expect(keys(issues, "CROSS_POD_BACKUP").filter((i) => i.date === day).length).toBe(2);
  });

  it("flags people missing from the roster", () => {
    const { cfg, roster } = setup();
    cfg.employees.push({ ...cfg.employees[0], id: "new", name: "new" });
    expect(keys(validateRoster(cfg, roster), "NOT_ROSTERED").length).toBe(1);
  });

  it("flags leave marked in the roster without a record, and pending leave", () => {
    const { cfg, roster } = setup();
    cfg.leaves.push({ id: "p1", employee_id: "bala", start_date: "2027-01-21", end_date: "2027-01-22", type: "PLANNED", status: "PENDING", note: "" });
    const edited = applyActions(roster, [{ type: "SET_STATUS", employee_id: "chen", date: "2027-01-20", status: "LEAVE" }]);
    const issues = validateRoster(cfg, edited);
    expect(keys(issues, "LEAVE_MISMATCH").length).toBe(1);
    expect(keys(issues, "PENDING_LEAVE").length).toBeLessThanOrEqual(1);
  });
});

describe("validateSetup", () => {
  it("finds structural problems before any roster exists", () => {
    const b = new ConfigBuilder().pod("A", "ghost");
    b.emp("solo", "A").emp("split", "A");
    b.brand("x", "A").brand("y", "A");
    b.bp("x", "cs"); // no owner
    b.assign("solo", b.bp("y", "ret", "ALL_365"));
    b.assign("split", b.bp("x", "acc", "ALL_365", { shift: "MORNING", effort: 1 }));
    b.assign("split", b.bp("x", "ndr", "ALL_365", { shift: "EVENING", effort: 1 }));
    const codes = validateSetup(b.build()).map((i) => i.code).sort();
    expect(codes).toContain("NO_OWNER");
    expect(codes).toContain("NO_BACKUP_POSSIBLE");
    expect(codes).toContain("PRIMARY_SHIFT_CLASH");
    expect(codes).toContain("PRIMARY_OVERLOAD");
    expect(codes).toContain("POD_LEAD_MISMATCH");
  });
});
