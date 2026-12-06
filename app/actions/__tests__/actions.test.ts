import { beforeEach, describe, expect, it, vi } from "vitest";

// Server actions run inside Next.js; here the framework hooks are stubbed so
// the actions' own logic (validation, persistence, logging) can be tested.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), refresh: vi.fn() }));
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void fn(), connection: async () => {} }));

import { MemoryStore } from "@/lib/db/memory-store";
import { listChanges, loadConfig, loadRoster, seedDemo } from "@/lib/db/repo";
import { validateRoster } from "@/lib/engine/validate";
import { DEMO_MONTH } from "@/lib/seed/demo";
import { explainIssueAction } from "../ai";
import { generateMonthAction, publishAction, recordAbsenceAction, repairMonthAction, saveEditsAction, unpublishAction } from "../roster";
import {
  deleteBrandAction,
  deleteLeaveAction,
  saveBrandAction,
  saveBrandProcessAction,
  saveEmployeeAction,
  saveHolidayAction,
  saveLeaveAction,
  saveProcessAction,
  setAssignmentAction,
  setLeaveStatusAction,
} from "../setup";

const g = globalThis as unknown as { __rosterStore?: MemoryStore };
let store: MemoryStore;

beforeEach(async () => {
  store = new MemoryStore(null);
  g.__rosterStore = store;
  await seedDemo(store);
  delete process.env.GEMINI_API_KEY;
  delete process.env.ROSTER_WEBHOOK_URL;
});

const hard = async (month = DEMO_MONTH) => {
  const cfg = await loadConfig(store);
  const r = await loadRoster(store, month);
  return validateRoster(cfg, r!.roster).filter((i) => i.severity === "hard");
};

describe("roster actions", () => {
  it("generates a new month and logs it", async () => {
    const res = await generateMonthAction("2027-02");
    expect(res.ok).toBe(true);
    const feb = await loadRoster(store, "2027-02");
    expect(feb?.roster.entries.length).toBe(32 * 28);
    expect(feb?.roster.prev_tail?.length).toBe(32 * 14);
    expect((await listChanges(store, "2027-02"))[0].kind).toBe("GENERATE");
  });

  it("rejects bad input instead of crashing", async () => {
    expect(await generateMonthAction("2027-13")).toMatchObject({ ok: false });
    expect(await repairMonthAction("2030-01")).toMatchObject({ ok: false });
    expect(await saveEditsAction({ month: DEMO_MONTH, actions: [] })).toMatchObject({ ok: false });
    const outside = await saveEditsAction({ month: DEMO_MONTH, actions: [{ type: "SET_STATUS", employee_id: "e-priya", date: "2027-02-01", status: "WORK" }] });
    expect(outside).toMatchObject({ ok: false });
    const unknown = await saveEditsAction({ month: DEMO_MONTH, actions: [{ type: "SET_STATUS", employee_id: "e-nobody", date: "2027-01-05", status: "WORK" }] });
    expect(unknown).toMatchObject({ ok: false });
    // @ts-expect-error a wrong action type is refused by validation
    expect(await saveEditsAction({ month: DEMO_MONTH, actions: [{ type: "DROP_TABLE", employee_id: "e-priya" }] })).toMatchObject({ ok: false });
  });

  it("refuses an edit that adds hard issues unless acknowledged, then saves it and locks the cell", async () => {
    const before = (await hard()).length;
    const roster = (await loadRoster(store, DEMO_MONTH))!.roster;
    const workDay = roster.entries.find((e) => e.employee_id === "e-priya" && e.status === "WORK" && e.date === "2027-01-13")!;
    const action = { type: "SET_STATUS" as const, employee_id: "e-priya", date: workDay.date, status: "WEEK_OFF" as const };
    const refused = await saveEditsAction({ month: DEMO_MONTH, actions: [action] });
    expect(refused.ok).toBe(false);
    const saved = await saveEditsAction({ month: DEMO_MONTH, actions: [action], acknowledged: true, summary: "test" });
    expect(saved.ok).toBe(true);
    expect((await hard()).length).toBeGreaterThan(before);
    const cell = (await loadRoster(store, DEMO_MONTH))!.roster.entries.find((e) => e.employee_id === "e-priya" && e.date === workDay.date)!;
    expect(cell).toMatchObject({ status: "WEEK_OFF", is_manual: true, locked: true });
    // Auto-repair then fixes what the edit broke without undoing the locked cell.
    const repaired = await repairMonthAction(DEMO_MONTH);
    expect(repaired.ok).toBe(true);
    expect((await hard()).length).toBe(before);
    const still = (await loadRoster(store, DEMO_MONTH))!.roster.entries.find((e) => e.employee_id === "e-priya" && e.date === workDay.date)!;
    expect(still.status).toBe("WEEK_OFF");
  });

  it("needs a reason to publish with hard issues, versions post-publish changes and calls the webhook", async () => {
    expect(await publishAction({ month: DEMO_MONTH })).toMatchObject({ ok: false });
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    process.env.ROSTER_WEBHOOK_URL = "https://example.test/hook";
    const res = await publishAction({ month: DEMO_MONTH, note: "Kavya covers RET remotely on the 29th" });
    expect(res.ok).toBe(true);
    let row = (await loadRoster(store, DEMO_MONTH))!.row;
    expect(row.status).toBe("PUBLISHED");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const abs = await recordAbsenceAction({ employee_id: "e-priya", start_date: "2027-01-13", end_date: "2027-01-13", type: "SICK", mode: "repair" });
    expect(abs.ok).toBe(true);
    row = (await loadRoster(store, DEMO_MONTH))!.row;
    expect(row.version).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const changes = await listChanges(store, DEMO_MONTH);
    expect(changes.find((c) => c.kind === "ABSENCE")?.after_publish).toBe(true);

    expect((await unpublishAction(DEMO_MONTH)).ok).toBe(true);
    vi.unstubAllGlobals();
  });

  it("handles a sole owner calling in sick: re-plan covers it, mark-only leaves the gap", async () => {
    const before = (await hard()).length;
    const marked = await recordAbsenceAction({ employee_id: "e-priya", start_date: "2027-01-13", end_date: "2027-01-13", type: "SICK", mode: "mark" });
    expect(marked.ok).toBe(true);
    expect((await hard()).length).toBeGreaterThan(before);
    expect((await recordAbsenceAction({ employee_id: "e-priya", start_date: "2027-01-13", end_date: "2027-01-13", type: "SICK", mode: "mark" })).ok).toBe(false);
    expect((await repairMonthAction(DEMO_MONTH)).ok).toBe(true);
    expect((await hard()).length).toBe(before);
  });

  it("reports an absence against the roster as it stood before the leave was recorded", async () => {
    const before = (await hard()).length;
    const res = await recordAbsenceAction({ employee_id: "e-priya", start_date: "2027-01-13", end_date: "2027-01-13", type: "SICK", mode: "repair" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // The backup found by the re-plan closes the gap, so nothing got worse and nothing "improved" either.
    expect(res.data?.[0]).toMatchObject({ hardBefore: before, hardAfter: before });
    expect(res.message).not.toContain("→");
    const log = (await listChanges(store, DEMO_MONTH)).find((c) => c.kind === "ABSENCE")!;
    expect(log).toMatchObject({ hard_before: before, hard_after: before });
    const jan = (await loadRoster(store, DEMO_MONTH))!.roster;
    expect(jan.entries.find((e) => e.employee_id === "e-priya" && e.date === "2027-01-13")?.status).toBe("LEAVE");
    expect(jan.entries.some((e) => e.date === "2027-01-13" && e.extra_cover.length > 0)).toBe(true);

    // Mark-only on another day: the count rises from the true starting point.
    const marked = await recordAbsenceAction({ employee_id: "e-priya", start_date: "2027-01-20", end_date: "2027-01-20", type: "SICK", mode: "mark" });
    expect(marked.ok && marked.data?.[0].hardBefore).toBe(before);
    expect(marked.ok && marked.data![0].hardAfter).toBeGreaterThan(before);
  });

  it("regenerating keeps locked cells and returns a published roster to draft", async () => {
    await saveEditsAction({ month: DEMO_MONTH, actions: [{ type: "SET_STATUS", employee_id: "e-yash", date: "2027-01-20", status: "WEEK_OFF" }], acknowledged: true });
    await publishAction({ month: DEMO_MONTH, note: "test override" });
    expect((await generateMonthAction(DEMO_MONTH)).ok).toBe(true);
    const r = (await loadRoster(store, DEMO_MONTH))!;
    expect(r.row.status).toBe("DRAFT");
    expect(r.roster.entries.find((e) => e.employee_id === "e-yash" && e.date === "2027-01-20")?.status).toBe("WEEK_OFF");
  });
});

describe("setup actions", () => {
  it("adds a person, a brand with a process and an owner, and repair includes them", async () => {
    const emp = await saveEmployeeAction({ name: "Test Person", pod_id: "pod-atlas", offs_per_week: 1, max_consecutive: 6, preferred_off_days: [0], skills: ["cs"], capacity: 1.5, comp_off_balance: 0, active: true });
    expect(emp).toMatchObject({ ok: true, data: { id: "e-test-person" } });
    const brand = await saveBrandAction({ name: "Test Brand", pod_id: "pod-atlas", active: true });
    expect(brand.ok).toBe(true);
    const brandId = brand.ok ? brand.data!.id : "";
    const bp = await saveBrandProcessAction({ brand_id: brandId, process_id: "cs", calendar_rule: "NO_SUN_PH", working_days: [0, 1], open_on_holidays: true, min_staff: 1, day_overrides: { SAT: 2 }, shift: "GENERAL", effort: 0.5, active: true });
    expect(bp.ok).toBe(true);
    const bpId = bp.ok ? bp.data!.id : "";
    // Presets override hand-picked days.
    expect((await loadConfig(store)).brand_processes.find((x) => x.id === bpId)).toMatchObject({ working_days: [1, 2, 3, 4, 5, 6], open_on_holidays: false });
    expect((await saveBrandProcessAction({ brand_id: brandId, process_id: "cs", calendar_rule: "ALL_365", working_days: [], open_on_holidays: true, min_staff: 1, day_overrides: {}, shift: "GENERAL", effort: 0.5, active: true })).ok).toBe(false);
    expect((await setAssignmentAction({ employee_id: "e-test-person", brand_process_id: bpId, role: "PRIMARY" })).ok).toBe(true);

    // New person isn't on the roster yet: a hard issue until repaired.
    expect((await hard()).some((i) => i.code === "NOT_ROSTERED")).toBe(true);
    expect((await repairMonthAction(DEMO_MONTH)).ok).toBe(true);
    const after = await hard();
    expect(after.some((i) => i.code === "NOT_ROSTERED")).toBe(false);
    expect(after.some((i) => i.brand_process_id === bpId)).toBe(false);

    expect((await deleteBrandAction(brandId)).ok).toBe(true);
    expect((await loadConfig(store)).brand_processes.some((x) => x.brand_id === brandId)).toBe(false);
  });

  it("validates setup input", async () => {
    expect((await saveEmployeeAction({ name: "", pod_id: null, offs_per_week: 1, max_consecutive: 6, preferred_off_days: [], skills: [], capacity: 1.5, comp_off_balance: 0, active: true })).ok).toBe(false);
    expect((await saveEmployeeAction({ name: "X", pod_id: "pod-nope", offs_per_week: 1, max_consecutive: 6, preferred_off_days: [], skills: [], capacity: 1.5, comp_off_balance: 0, active: true })).ok).toBe(false);
    expect((await saveProcessAction({ code: "CS", name: "Duplicate" })).ok).toBe(false);
    expect((await saveProcessAction({ code: "chat", name: "Live chat" })).ok).toBe(true);
    expect((await loadConfig(store)).processes.some((p) => p.id === "chat" && p.code === "CHAT")).toBe(true);
    expect((await saveHolidayAction({ date: "2027-01-26", name: "Duplicate" })).ok).toBe(false);
    expect((await saveLeaveAction({ employee_id: "e-priya", start_date: "2027-01-10", end_date: "2027-01-05", type: "PLANNED", status: "APPROVED" })).ok).toBe(false);
  });

  it("approving, adding and deleting leave re-plans the roster", async () => {
    const pending = (await loadConfig(store)).leaves.find((l) => l.status === "PENDING")!;
    expect((await setLeaveStatusAction(pending.id, "APPROVED")).ok).toBe(true);
    let jan = (await loadRoster(store, DEMO_MONTH))!.roster;
    expect(jan.entries.filter((e) => e.employee_id === pending.employee_id && e.date >= pending.start_date && e.date <= pending.end_date).every((e) => e.status === "LEAVE")).toBe(true);

    const added = await saveLeaveAction({ employee_id: "e-aditya", start_date: "2027-01-15", end_date: "2027-01-16", type: "PLANNED", status: "APPROVED", note: "wedding" });
    expect(added.ok).toBe(true);
    const leave = (await loadConfig(store)).leaves.find((l) => l.employee_id === "e-aditya" && l.note === "wedding")!;
    jan = (await loadRoster(store, DEMO_MONTH))!.roster;
    expect(jan.entries.find((e) => e.employee_id === "e-aditya" && e.date === "2027-01-15")?.status).toBe("LEAVE");

    expect((await deleteLeaveAction(leave.id)).ok).toBe(true);
    jan = (await loadRoster(store, DEMO_MONTH))!.roster;
    expect(jan.entries.find((e) => e.employee_id === "e-aditya" && e.date === "2027-01-16")?.status).not.toBe("LEAVE");
    expect((await listChanges(store, DEMO_MONTH)).filter((c) => c.kind === "LEAVE").length).toBe(3);
  });

  it("adding a holiday closes no-holiday processes in the roster", async () => {
    expect((await saveHolidayAction({ date: "2027-01-20", name: "Test holiday" })).ok).toBe(true);
    const cfg = await loadConfig(store);
    const jan = (await loadRoster(store, DEMO_MONTH))!.roster;
    expect(jan.entries.some((e) => e.date === "2027-01-20" && e.status === "HOLIDAY")).toBe(true);
    expect(validateRoster(cfg, jan).filter((i) => i.severity === "hard" && i.date === "2027-01-20")).toEqual([]);
  });
});

describe("AI explanation", () => {
  it("falls back to a template explanation without an API key", async () => {
    const issue = (await hard()).find((i) => i.brand_process_id === "bp-nimbus-ret")!;
    const res = await explainIssueAction({ month: DEMO_MONTH, issueKey: issue.key });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data?.source).toBe("template");
      expect(res.data?.text).toContain("Nimbus");
    }
  });

  it("uses Gemini when configured and falls back if it fails", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const issue = (await hard()).find((i) => i.brand_process_id === "bp-nimbus-ret")!;
    const ok = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: "**What is wrong** test" }] } }] }));
    vi.stubGlobal("fetch", ok);
    const res = await explainIssueAction({ month: DEMO_MONTH, issueKey: issue.key });
    expect(res.ok && res.data?.source).toBe("gemini");
    const body = JSON.parse((ok.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.contents[0].parts[0].text).toContain("Nimbus");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("quota", { status: 429 })));
    const other = (await hard()).length ? issue.key : "";
    // Same key is cached; change the roster version to force a new call.
    await saveEditsAction({ month: DEMO_MONTH, actions: [{ type: "SET_STATUS", employee_id: "e-yash", date: "2027-01-05", status: "WORK" }] });
    const fallback = await explainIssueAction({ month: DEMO_MONTH, issueKey: other });
    expect(fallback.ok && fallback.data?.source).toBe("template");
    vi.unstubAllGlobals();
    delete process.env.GEMINI_API_KEY;
  });
});
