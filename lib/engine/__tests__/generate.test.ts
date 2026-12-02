import { describe, expect, it } from "vitest";
import { generateRoster } from "../generate";
import { weekdayOf } from "../dates";
import { validateRoster } from "../validate";
import type { Config, Entry, Issue } from "../types";
import { ConfigBuilder } from "./fixtures";

const MONTH = "2027-01";
const hard = (issues: Issue[]) => issues.filter((i) => i.severity === "hard");
const codes = (issues: Issue[]) => [...new Set(issues.map((i) => i.code))].sort();
const row = (entries: Entry[], emp: string) => entries.filter((e) => e.employee_id === emp);
const status = (entries: Entry[], emp: string, date: string) => entries.find((e) => e.employee_id === emp && e.date === date)?.status;

/** One pod, two single-owner 365-day brands whose owners can cover each other. */
function twoSoleOwners(): Config {
  const b = new ConfigBuilder().pod("A").emp("anu", "A", { skills: ["cs"] }).emp("bala", "A", { skills: ["cs"] });
  b.brand("aurora", "A").brand("brew", "A");
  b.assign("anu", b.bp("aurora", "cs", "ALL_365", { effort: 0.6 }));
  b.assign("bala", b.bp("brew", "cs", "ALL_365", { effort: 0.6 }));
  return b.build();
}

describe("generateRoster", () => {
  it("gives a sole owner of a 365-day brand weekly offs and covers them with a backup", () => {
    const cfg = twoSoleOwners();
    const { roster, issues } = generateRoster(cfg, MONTH);
    expect(hard(issues)).toEqual([]);
    const anuOffs = row(roster.entries, "anu").filter((e) => e.status === "WEEK_OFF");
    expect(anuOffs.length).toBeGreaterThanOrEqual(4);
    for (const off of anuOffs) {
      // Bala must be working and covering Aurora on each of Anu's offs.
      const bala = roster.entries.find((e) => e.employee_id === "bala" && e.date === off.date)!;
      expect(bala.status).toBe("WORK");
      expect(bala.extra_cover).toContain("aurora-cs");
    }
    // The two never take the same day off.
    const balaOffs = new Set(row(roster.entries, "bala").filter((e) => e.status === "WEEK_OFF").map((e) => e.date));
    expect(anuOffs.some((o) => balaOffs.has(o.date))).toBe(false);
  });

  it("is deterministic", () => {
    const cfg = twoSoleOwners();
    expect(generateRoster(cfg, MONTH).roster).toEqual(generateRoster(cfg, MONTH).roster);
  });

  it("puts coverage before a preferred day off (and reports the preference as not met)", () => {
    const b = new ConfigBuilder().pod("A").emp("sana", "A", { preferred_off_days: [0] }).emp("tej", "A", { skills: ["cs"] });
    b.brand("aurora", "A").brand("kiro", "A");
    b.assign("sana", b.bp("aurora", "cs", "ALL_365"));
    b.assign("tej", b.bp("kiro", "acc", "NO_SUN_PH"));
    const { roster, issues } = generateRoster(b.build(), MONTH);
    expect(hard(issues)).toEqual([]);
    const sundays = ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24", "2027-01-31"];
    // Tej is the only possible backup and his own brand is closed on Sundays, so he is off then.
    // A Sunday off for Sana would leave Aurora uncovered, so she gets another day.
    const sanaOffs = row(roster.entries, "sana").filter((e) => e.status === "WEEK_OFF").map((e) => e.date);
    expect(sanaOffs.every((d) => !sundays.includes(d))).toBe(true);
    expect(codes(issues)).toContain("PREFERENCE_VIOLATED");
  });

  it("gives a Sunday-preferring owner every Sunday when a backup is available", () => {
    const b = new ConfigBuilder().pod("A").emp("sana", "A", { preferred_off_days: [0] }).emp("tej", "A", { skills: ["cs"], preferred_off_days: [3] });
    b.brand("aurora", "A").brand("kiro", "A");
    b.assign("sana", b.bp("aurora", "cs", "ALL_365"));
    b.assign("tej", b.bp("kiro", "cs", "ALL_365"));
    const { roster, issues } = generateRoster(b.build(), MONTH);
    expect(hard(issues)).toEqual([]);
    for (const d of ["2027-01-03", "2027-01-10", "2027-01-17", "2027-01-24", "2027-01-31"]) expect(status(roster.entries, "sana", d)).toBe("WEEK_OFF");
    expect(codes(issues)).not.toContain("PREFERENCE_VIOLATED");
  });

  it("gives a Sundays-and-holidays-off brand its closed days naturally", () => {
    const b = new ConfigBuilder().pod("A").emp("kavi", "A").holiday("2027-01-26", "Republic Day");
    b.brand("lumen", "A");
    b.assign("kavi", b.bp("lumen", "cs", "NO_SUN_PH"));
    const { roster, issues } = generateRoster(b.build(), MONTH);
    expect(hard(issues)).toEqual([]);
    for (const e of row(roster.entries, "kavi")) {
      if (weekdayOf(e.date) === 0) expect(e.status).toBe("WEEK_OFF");
      else if (e.date === "2027-01-26") expect(e.status).toBe("HOLIDAY");
      else expect(e.status).toBe("WORK");
    }
  });

  it("works a 365-day process on a public holiday and records the comp-off", () => {
    const cfg = twoSoleOwners();
    cfg.holidays.push({ id: "h1", date: "2027-01-26", name: "Republic Day" });
    const { roster, issues } = generateRoster(cfg, MONTH);
    expect(hard(issues)).toEqual([]);
    const working = ["anu", "bala"].filter((e) => status(roster.entries, e, "2027-01-26") === "WORK");
    expect(working.length).toBeGreaterThan(0);
    expect(issues.filter((i) => i.code === "HOLIDAY_WORKED").length).toBe(working.length);
  });

  it("covers a sole owner's leave with a backup", () => {
    const cfg = twoSoleOwners();
    cfg.leaves.push({ id: "l1", employee_id: "anu", start_date: "2027-01-12", end_date: "2027-01-14", type: "PLANNED", status: "APPROVED", note: "" });
    const { roster, issues } = generateRoster(cfg, MONTH);
    expect(hard(issues)).toEqual([]);
    for (const d of ["2027-01-12", "2027-01-13", "2027-01-14"]) {
      expect(status(roster.entries, "anu", d)).toBe("LEAVE");
      const bala = roster.entries.find((e) => e.employee_id === "bala" && e.date === d)!;
      expect(bala.status).toBe("WORK");
      expect(bala.extra_cover).toContain("aurora-cs");
    }
  });

  it("flags an impossible day with an explanation instead of hiding it", () => {
    const b = new ConfigBuilder().pod("A").emp("ravi", "A").emp("isha", "A");
    b.brand("nimbus", "A").brand("grove", "A");
    b.assign("ravi", b.bp("nimbus", "ret", "ALL_365"));
    b.assign("isha", b.bp("grove", "cs", "NO_SUN_PH"));
    b.leave("ravi", "2027-01-20");
    const { issues, notes } = generateRoster(b.build(), MONTH);
    const gap = issues.find((i) => i.code === "COVERAGE_GAP" && i.date === "2027-01-20");
    expect(gap).toBeDefined();
    expect(gap!.details.join(" ")).toMatch(/ravi \(owner\): on planned leave/);
    expect(gap!.details.join(" ")).toMatch(/Nobody else is trained for RET/);
    expect(notes.some((n) => n.kind === "UNRESOLVED" && n.date === "2027-01-20")).toBe(true);
    // Every gap the roster has is reported.
    expect(issues.filter((i) => i.code === "COVERAGE_GAP").length).toBeGreaterThanOrEqual(5);
  });

  it("one of three on a shared process: weekdays hold, the Saturday that needs all three is flagged", () => {
    const b = new ConfigBuilder().pod("B").emp("z1", "B").emp("z2", "B").emp("z3", "B").emp("lead", "B");
    b.brand("zestly", "B").brand("other", "B");
    const cs = b.bp("zestly", "ret", "ALL_365", { min_staff: 1, day_overrides: { SAT: 3 }, effort: 0.8 });
    for (const z of ["z1", "z2", "z3"]) b.assign(z, cs);
    b.assign("lead", b.bp("other", "cs", "NO_SUN_PH"));
    b.leave("z2", "2027-01-15", "2027-01-16"); // Friday + Saturday
    const { roster, issues } = generateRoster(b.build(), MONTH);
    const zIssues = hard(issues).filter((i) => i.brand_process_id === cs);
    expect(zIssues.map((i) => [i.code, i.date])).toEqual([["UNDERSTAFFED", "2027-01-16"]]);
    // Nobody on the team is off on any other Saturday.
    for (const sat of ["2027-01-02", "2027-01-09", "2027-01-23", "2027-01-30"]) {
      for (const z of ["z1", "z2", "z3"]) expect(status(roster.entries, z, sat)).toBe("WORK");
    }
    // Friday is fine with two of three.
    expect(hard(issues).some((i) => i.date === "2027-01-15" && i.brand_process_id === cs)).toBe(false);
  });

  it("never schedules work on approved leave and always respects weekly offs and the consecutive limit when feasible", () => {
    const b = new ConfigBuilder().pod("A").pod("B");
    const names = ["e1", "e2", "e3", "e4", "e5", "e6", "e7", "e8"];
    names.forEach((n, i) => b.emp(n, i < 4 ? "A" : "B", { skills: ["cs", "acc"], preferred_off_days: i % 3 === 0 ? [0] : [] }));
    names.forEach((n, i) => {
      b.brand(`b${i}`, i < 4 ? "A" : "B");
      b.assign(n, b.bp(`b${i}`, i % 2 ? "acc" : "cs", i % 3 === 0 ? "ALL_365" : i % 3 === 1 ? "NO_PH" : "NO_SUN_PH"));
    });
    b.holiday("2027-01-01", "New Year").holiday("2027-01-26", "Republic Day");
    b.leave("e1", "2027-01-05", "2027-01-08").leave("e6", "2027-01-18");
    const cfg = b.build();
    const { roster, issues } = generateRoster(cfg, MONTH);
    expect(codes(hard(issues))).toEqual([]);
    // Validator agrees when run independently.
    expect(hard(validateRoster(cfg, roster))).toEqual([]);
  });

  it("checks consecutive days across the month boundary", () => {
    const b = new ConfigBuilder().pod("A").emp("anu", "A");
    b.brand("x", "A");
    b.assign("anu", b.bp("x", "cs", "NO_PH"));
    const tail: Entry[] = ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"].map((date) => ({
      employee_id: "anu",
      date,
      status: "WORK",
      extra_cover: [],
      is_manual: false,
      locked: false,
      note: "",
    }));
    const { roster, issues } = generateRoster(b.build(), MONTH, { prevTail: tail });
    expect(status(roster.entries, "anu", "2027-01-01")).toBe("WEEK_OFF");
    expect(codes(hard(issues))).not.toContain("MAX_CONSECUTIVE");
  });

  it("keeps locked cells when regenerating", () => {
    const cfg = twoSoleOwners();
    const first = generateRoster(cfg, MONTH).roster;
    const target = first.entries.find((e) => e.employee_id === "anu" && e.status === "WORK" && weekdayOf(e.date) === 3)!;
    const base = first.entries.map((e) => (e === target ? { ...e, status: "WEEK_OFF" as const, locked: true, is_manual: true } : e));
    const again = generateRoster(cfg, MONTH, { base });
    expect(status(again.roster.entries, "anu", target.date)).toBe("WEEK_OFF");
    expect(again.roster.entries.find((e) => e.employee_id === "anu" && e.date === target.date)!.locked).toBe(true);
    expect(hard(again.issues)).toEqual([]);
  });
});
