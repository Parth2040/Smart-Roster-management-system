import { describe, expect, it } from "vitest";
import { buildDemoConfig, DEMO_MONTH, DEMO_PREV_MONTH } from "../../seed/demo";
import { validateRoster } from "../../engine/validate";
import { MemoryStore } from "../memory-store";
import { deleteBrand, deleteEmployee, deleteProcess, listChanges, loadConfig, loadRoster, saveRoster, seedDemo } from "../repo";

describe("repository on the memory store", () => {
  it("seeds and reloads the demo exactly", async () => {
    const store = new MemoryStore();
    const res = await seedDemo(store);
    expect(res.rosters).toEqual([
      { month: DEMO_PREV_MONTH, hard: 0 },
      { month: DEMO_MONTH, hard: 1 },
    ]);
    const cfg = await loadConfig(store);
    const demo = buildDemoConfig();
    const sortById = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(cfg.employees).toEqual(sortById(demo.employees));
    expect(cfg.brand_processes).toEqual(sortById(demo.brand_processes));
    expect(cfg.pods.every((p) => p.lead_id)).toBe(true);

    const jan = await loadRoster(store, DEMO_MONTH);
    expect(jan?.row.status).toBe("DRAFT");
    expect(jan?.roster.entries.length).toBe(32 * 31);
    expect(jan?.roster.prev_tail?.length).toBe(32 * 14);
    expect(validateRoster(cfg, jan!.roster).filter((i) => i.severity === "hard").length).toBe(1);
    expect((await loadRoster(store, DEMO_PREV_MONTH))?.row.status).toBe("PUBLISHED");
    expect((await listChanges(store, DEMO_MONTH)).length).toBe(1);
  });

  it("upserts entries without duplicating them and bumps the version on request", async () => {
    const store = new MemoryStore();
    await seedDemo(store);
    const jan = (await loadRoster(store, DEMO_MONTH))!;
    const first = { ...jan.roster.entries[0], note: "edited" };
    const row = await saveRoster(store, DEMO_MONTH, [first], { bumpVersion: true });
    expect(row.version).toBe(2);
    const again = (await loadRoster(store, DEMO_MONTH))!;
    expect(again.roster.entries.length).toBe(32 * 31);
    expect(again.roster.entries.find((e) => e.employee_id === first.employee_id && e.date === first.date)?.note).toBe("edited");
  });

  it("cascades deletes the same way Postgres foreign keys would", async () => {
    const store = new MemoryStore();
    await seedDemo(store);
    await deleteEmployee(store, "e-rohan");
    let cfg = await loadConfig(store);
    expect(cfg.employees.some((e) => e.id === "e-rohan")).toBe(false);
    expect(cfg.assignments.some((a) => a.employee_id === "e-rohan")).toBe(false);
    expect(cfg.pods.find((p) => p.id === "pod-beacon")?.lead_id).toBeNull();
    expect((await loadRoster(store, DEMO_MONTH))!.roster.entries.some((e) => e.employee_id === "e-rohan")).toBe(false);

    await deleteBrand(store, "b-brewhaus");
    await deleteProcess(store, "ret");
    cfg = await loadConfig(store);
    expect(cfg.brand_processes.some((bp) => bp.brand_id === "b-brewhaus" || bp.process_id === "ret")).toBe(false);
    expect(cfg.employees.some((e) => e.skills.includes("ret"))).toBe(false);
    const entries = (await loadRoster(store, DEMO_MONTH))!.roster.entries;
    expect(entries.some((e) => e.extra_cover.some((b) => b.startsWith("bp-brewhaus") || b.endsWith("-ret")))).toBe(false);
    // The roster stays valid enough to validate without crashing.
    expect(() => validateRoster(cfg, { month: DEMO_MONTH, entries })).not.toThrow();
  });
});
