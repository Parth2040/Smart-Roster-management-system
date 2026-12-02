import { describe, expect, it } from "vitest";
import { detectRule, requirementOn } from "../calendar";
import { addDays, daysInMonth, diffDays, isISODate, shiftMonth, weekdayOf, weeksOfMonth } from "../dates";
import { ConfigBuilder } from "./fixtures";

describe("dates", () => {
  it("knows January 2027", () => {
    const days = daysInMonth("2027-01");
    expect(days).toHaveLength(31);
    expect(weekdayOf("2027-01-01")).toBe(5); // Friday
    expect(weekdayOf("2027-01-26")).toBe(2); // Tuesday
  });

  it("handles leap years and month arithmetic", () => {
    expect(daysInMonth("2028-02")).toHaveLength(29);
    expect(daysInMonth("2027-02")).toHaveLength(28);
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDays("2026-12-28", "2027-01-03")).toBe(6);
    expect(isISODate("2027-02-29")).toBe(false);
    expect(isISODate("2028-02-29")).toBe(true);
  });

  it("splits a month into Monday–Sunday weeks", () => {
    const weeks = weeksOfMonth("2027-01");
    expect(weeks.map((w) => w.days.length)).toEqual([3, 7, 7, 7, 7]);
    expect(weeks[0].monday).toBe("2026-12-28");
    expect(weeks[0].full).toBe(false);
    expect(weeks[1].full).toBe(true);
  });
});

describe("operating calendar", () => {
  const b = new ConfigBuilder();
  b.brand("x", "p");
  const all = b.bp("x", "cs", "ALL_365", { day_overrides: { SAT: 3, "2027-01-30": 4 } });
  const noPh = b.bp("x", "acc", "NO_PH");
  const noSun = b.bp("x", "ndr", "NO_SUN_PH");
  const cfg = b.build();
  const get = (id: string) => cfg.brand_processes.find((x) => x.id === id)!;

  it("365-day processes open on Sundays and holidays", () => {
    expect(requirementOn(get(all), "2027-01-03", false).required).toBe(1); // Sunday
    expect(requirementOn(get(all), "2027-01-26", true).required).toBe(1); // holiday
  });

  it("weekday overrides change headcount; date overrides win", () => {
    expect(requirementOn(get(all), "2027-01-09", false).required).toBe(3); // Saturday
    expect(requirementOn(get(all), "2027-01-30", false).required).toBe(4); // specific date
  });

  it("NO_PH closes only on holidays", () => {
    expect(requirementOn(get(noPh), "2027-01-03", false).required).toBe(1);
    expect(requirementOn(get(noPh), "2027-01-26", true)).toEqual({ required: 0, closedReason: "PUBLIC_HOLIDAY" });
  });

  it("NO_SUN_PH closes on Sundays and holidays", () => {
    expect(requirementOn(get(noSun), "2027-01-03", false)).toEqual({ required: 0, closedReason: "NOT_A_WORKING_DAY" });
    expect(requirementOn(get(noSun), "2027-01-26", true).required).toBe(0);
    expect(requirementOn(get(noSun), "2027-01-04", false).required).toBe(1);
  });

  it("a date override can open a closed day", () => {
    const bp = { ...get(noSun), day_overrides: { "2027-01-03": 2 } };
    expect(requirementOn(bp, "2027-01-03", false).required).toBe(2);
  });

  it("detects presets", () => {
    expect(detectRule([0, 1, 2, 3, 4, 5, 6], true)).toBe("ALL_365");
    expect(detectRule([1, 2, 3, 4, 5, 6], false)).toBe("NO_SUN_PH");
    expect(detectRule([1, 2, 3, 4, 5], false)).toBe("CUSTOM");
  });
});
