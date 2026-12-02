import { describe, expect, it } from "vitest";
import { applyActions } from "../apply";
import { generateRoster, repairRoster } from "../generate";
import { diffIssues } from "../impact";
import { suggestFixes } from "../suggest";
import { validateRoster } from "../validate";
import type { Config, Entry } from "../types";
import { ConfigBuilder } from "./fixtures";

const MONTH = "2027-01";

function team(): Config {
  const b = new ConfigBuilder().pod("A");
  b.emp("anu", "A", { skills: ["cs"] }).emp("bala", "A", { skills: ["cs"] }).emp("chen", "A", { skills: ["cs"] });
  b.brand("aurora", "A").brand("brew", "A").brand("cove", "A");
  b.assign("anu", b.bp("aurora", "cs", "ALL_365", { effort: 0.6 }));
  b.assign("bala", b.bp("brew", "cs", "ALL_365", { effort: 0.6 }));
  b.assign("chen", b.bp("cove", "cs", "NO_SUN_PH", { effort: 0.6 }));
  return b.build();
}

const changedCells = (a: Entry[], b: Entry[]) => {
  const key = (e: Entry) => `${e.employee_id}|${e.date}`;
  const m = new Map(a.map((e) => [key(e), e]));
  return b.filter((e) => {
    const o = m.get(key(e));
    return !o || o.status !== e.status || o.extra_cover.join() !== e.extra_cover.join();
  });
};

describe("handling a change after the roster exists", () => {
  it("sole owner becomes unavailable: the gap is flagged, a fix is suggested, and applying it resolves the gap", () => {
    const cfg = team();
    const roster = generateRoster(cfg, MONTH).roster;
    const day = roster.entries.find((e) => e.employee_id === "anu" && e.status === "WORK" && e.date >= "2027-01-18" && e.extra_cover.length === 0)!.date;

    // The leave is approved after the roster was made.
    cfg.leaves.push({ id: "late", employee_id: "anu", start_date: day, end_date: day, type: "SICK", status: "APPROVED", note: "" });
    const before = validateRoster(cfg, roster);
    expect(before.some((i) => i.code === "WORK_ON_LEAVE" && i.date === day)).toBe(true);

    // Step 1: mark the leave (as the app does); the gap appears.
    const marked = applyActions(roster, [{ type: "SET_STATUS", employee_id: "anu", date: day, status: "LEAVE" }]);
    const issues = validateRoster(cfg, marked);
    const gap = issues.find((i) => i.code === "COVERAGE_GAP" && i.date === day)!;
    expect(gap.brand_process_id).toBe("aurora-cs");

    // Step 2: suggestions, each pre-validated.
    const { suggestions } = suggestFixes(cfg, marked, gap.key);
    expect(suggestions.length).toBeGreaterThan(0);
    const top = suggestions[0];
    expect(top.resolves.some((i) => i.key === gap.key)).toBe(true);
    expect(top.introduces.filter((i) => i.severity === "hard")).toEqual([]);

    // Step 3: apply it.
    const fixed = applyActions(marked, top.actions);
    const after = validateRoster(cfg, fixed);
    expect(after.some((i) => i.key === gap.key)).toBe(false);
    expect(after.filter((i) => i.severity === "hard")).toEqual([]);
  });

  it("repair re-plans only what the change broke", () => {
    const cfg = team();
    const roster = generateRoster(cfg, MONTH).roster;
    const day = roster.entries.find((e) => e.employee_id === "bala" && e.status === "WORK" && e.date >= "2027-01-11" && e.extra_cover.length === 0)!.date;
    cfg.leaves.push({ id: "late", employee_id: "bala", start_date: day, end_date: day, type: "PLANNED", status: "APPROVED", note: "" });

    const { roster: repaired, issues } = repairRoster(cfg, roster);
    expect(issues.filter((i) => i.severity === "hard")).toEqual([]);
    const changed = changedCells(roster.entries, repaired.entries);
    // Bala's day becomes leave and one colleague picks up Brew that day. Nothing else moves.
    expect(changed.every((e) => e.date === day)).toBe(true);
    expect(changed.find((e) => e.employee_id === "bala")?.status).toBe("LEAVE");
    expect(changed.some((e) => e.extra_cover.includes("brew-cs"))).toBe(true);
  });

  it("repair releases a backup when the owner's leave is cancelled", () => {
    const cfg = team();
    cfg.leaves.push({ id: "l", employee_id: "anu", start_date: "2027-01-20", end_date: "2027-01-20", type: "PLANNED", status: "APPROVED", note: "" });
    const roster = generateRoster(cfg, MONTH).roster;
    expect(roster.entries.some((e) => e.date === "2027-01-20" && e.extra_cover.includes("aurora-cs"))).toBe(true);
    cfg.leaves = [];
    const { roster: repaired, issues } = repairRoster(cfg, roster);
    expect(repaired.entries.find((e) => e.employee_id === "anu" && e.date === "2027-01-20")!.status).toBe("WORK");
    expect(repaired.entries.some((e) => e.date === "2027-01-20" && e.extra_cover.includes("aurora-cs"))).toBe(false);
    expect(issues.filter((i) => i.severity === "hard")).toEqual([]);
  });

  it("repair plans a newly added employee without touching anyone else", () => {
    const cfg = team();
    const roster = generateRoster(cfg, MONTH).roster;
    cfg.employees.push({ ...cfg.employees[0], id: "dina", name: "dina", skills: ["cs"] });
    expect(validateRoster(cfg, roster).some((i) => i.code === "NOT_ROSTERED")).toBe(true);
    const { roster: repaired, issues } = repairRoster(cfg, roster);
    expect(issues.some((i) => i.code === "NOT_ROSTERED")).toBe(false);
    expect(issues.filter((i) => i.severity === "hard")).toEqual([]);
    const others = changedCells(roster.entries, repaired.entries).filter((e) => e.employee_id !== "dina");
    // Only backup releases may happen for others (dina can now be a backup); statuses don't change.
    for (const e of others) expect(roster.entries.find((o) => o.employee_id === e.employee_id && o.date === e.date)!.status).toBe(e.status);
  });

  it("a brand rule change surfaces immediately and repair adapts", () => {
    const cfg = team();
    const roster = generateRoster(cfg, MONTH).roster;
    // Cove switches from Sundays-off to 365 days.
    const cove = cfg.brand_processes.find((b) => b.id === "cove-cs")!;
    cove.working_days = [0, 1, 2, 3, 4, 5, 6];
    cove.open_on_holidays = true;
    cove.calendar_rule = "ALL_365";
    const before = validateRoster(cfg, roster);
    expect(before.filter((i) => i.brand_process_id === "cove-cs" && i.code === "COVERAGE_GAP").length).toBeGreaterThan(0);
    const { issues } = repairRoster(cfg, roster);
    expect(issues.filter((i) => i.severity === "hard")).toEqual([]);
    const diff = diffIssues(before, issues);
    expect(diff.resolved.length).toBeGreaterThan(0);
  });

  it("explains what a manager can do when no automatic fix exists", () => {
    const b = new ConfigBuilder().pod("A").emp("ravi", "A");
    b.brand("nimbus", "A");
    b.assign("ravi", b.bp("nimbus", "ret", "ALL_365"));
    b.leave("ravi", "2027-01-20");
    const cfg = b.build();
    const { roster, issues } = generateRoster(cfg, MONTH);
    const gap = issues.find((i) => i.code === "COVERAGE_GAP" && i.date === "2027-01-20")!;
    const res = suggestFixes(cfg, roster, gap.key);
    expect(res.suggestions).toEqual([]);
    expect(res.manualOptions.join(" ")).toMatch(/Train another person in RET/);
    expect(res.manualOptions.join(" ")).toMatch(/Ask ravi whether the leave/);
  });
});
