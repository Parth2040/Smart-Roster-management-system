import { daysInMonth, shiftMonth } from "../engine/dates";
import { generateRoster } from "../engine/generate";
import { validateRoster } from "../engine/validate";
import type { Config, Entry, Issue, MonthKey, Roster } from "../engine/types";
import { buildDemoConfig, DEMO_MONTH, DEMO_PREV_MONTH } from "../seed/demo";
import { TABLE_ORDER, type ChangeRow, type EntryRow, type RosterRow, type RosterStatus, type Store } from "./types";

/**
 * Data access used by the app and the seed script. All cascading deletes are
 * done here explicitly, so the file store and Postgres behave the same way
 * (Postgres foreign keys are a second safety net).
 */

export const newId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
export const rosterIdFor = (month: MonthKey) => `roster-${month}`;
const now = () => new Date().toISOString();

// ── Config ───────────────────────────────────────────────────────────────

export async function loadConfig(store: Store): Promise<Config> {
  const [pods, employees, processes, brands, brand_processes, assignments, holidays, leaves] = await Promise.all([
    store.select("pods"),
    store.select("employees"),
    store.select("processes"),
    store.select("brands"),
    store.select("brand_processes"),
    store.select("assignments"),
    store.select("holidays"),
    store.select("leaves"),
  ]);
  const byId = <T extends { id: string }>(a: T, b: T) => a.id.localeCompare(b.id);
  return {
    pods: pods.map((p) => ({ id: p.id, name: p.name, lead_id: p.lead_id ?? null })).sort(byId),
    employees: employees
      .map((e) => ({
        id: e.id,
        name: e.name,
        pod_id: e.pod_id ?? null,
        offs_per_week: Number(e.offs_per_week ?? 1),
        max_consecutive: Number(e.max_consecutive ?? 6),
        preferred_off_days: (e.preferred_off_days ?? []).map(Number) as Config["employees"][number]["preferred_off_days"],
        skills: e.skills ?? [],
        capacity: Number(e.capacity ?? 1.5),
        comp_off_balance: Number(e.comp_off_balance ?? 0),
        active: e.active !== false,
      }))
      .sort(byId),
    processes: processes.map((p) => ({ id: p.id, code: p.code, name: p.name })).sort(byId),
    brands: brands.map((b) => ({ id: b.id, name: b.name, pod_id: b.pod_id ?? null, active: b.active !== false })).sort(byId),
    brand_processes: brand_processes
      .map((bp) => ({
        id: bp.id,
        brand_id: bp.brand_id,
        process_id: bp.process_id,
        calendar_rule: bp.calendar_rule,
        working_days: (bp.working_days ?? []).map(Number) as Config["brand_processes"][number]["working_days"],
        open_on_holidays: Boolean(bp.open_on_holidays),
        min_staff: Number(bp.min_staff ?? 1),
        day_overrides: (bp.day_overrides ?? {}) as Record<string, number>,
        shift: bp.shift ?? "GENERAL",
        effort: Number(bp.effort ?? 0.5),
        active: bp.active !== false,
      }))
      .sort(byId),
    assignments: assignments.map((a) => ({ id: a.id, employee_id: a.employee_id, brand_process_id: a.brand_process_id, role: a.role })).sort(byId),
    holidays: holidays.map((h) => ({ id: h.id, date: String(h.date).slice(0, 10), name: h.name })).sort((a, b) => a.date.localeCompare(b.date)),
    leaves: leaves
      .map((l) => ({
        id: l.id,
        employee_id: l.employee_id,
        start_date: String(l.start_date).slice(0, 10),
        end_date: String(l.end_date).slice(0, 10),
        type: l.type,
        status: l.status,
        note: l.note ?? "",
      }))
      .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.id.localeCompare(b.id)),
  };
}

// ── Rosters ──────────────────────────────────────────────────────────────

function toEntry(r: EntryRow): Entry {
  return {
    employee_id: r.employee_id,
    date: String(r.date).slice(0, 10),
    status: r.status,
    extra_cover: r.extra_cover ?? [],
    is_manual: Boolean(r.is_manual),
    locked: Boolean(r.locked),
    note: r.note ?? "",
  };
}

export async function getRosterRow(store: Store, month: MonthKey): Promise<RosterRow | null> {
  const [row] = await store.select("rosters", { id: rosterIdFor(month) });
  return row ?? null;
}

export async function listRosters(store: Store): Promise<RosterRow[]> {
  return (await store.select("rosters")).sort((a, b) => a.month.localeCompare(b.month));
}

/** The last 14 days of the previous month's roster, if one exists. */
export async function loadPrevTail(store: Store, month: MonthKey): Promise<Entry[]> {
  const prev = shiftMonth(month, -1);
  const prevRow = await getRosterRow(store, prev);
  if (!prevRow) return [];
  const days = daysInMonth(prev);
  const from = days[days.length - 14];
  const rows = await store.select("roster_entries", { roster_id: prevRow.id });
  return rows.map(toEntry).filter((e) => e.date >= from);
}

export interface StoredRoster {
  row: RosterRow;
  roster: Roster;
}

export async function loadRoster(store: Store, month: MonthKey): Promise<StoredRoster | null> {
  const row = await getRosterRow(store, month);
  if (!row) return null;
  const [rows, prev_tail] = await Promise.all([store.select("roster_entries", { roster_id: row.id }), loadPrevTail(store, month)]);
  const entries = rows.map(toEntry).sort((a, b) => a.employee_id.localeCompare(b.employee_id) || a.date.localeCompare(b.date));
  return { row, roster: { month, entries, prev_tail } };
}

/**
 * Save a roster. `replace` wipes the month's entries first (used by a full
 * regenerate); otherwise only the given entries are upserted.
 */
export async function saveRoster(
  store: Store,
  month: MonthKey,
  entries: Entry[],
  opts: { replace?: boolean; status?: RosterStatus; bumpVersion?: boolean; regenerated?: boolean } = {},
): Promise<RosterRow> {
  const id = rosterIdFor(month);
  const existing = await getRosterRow(store, month);
  const ts = now();
  const row: RosterRow = existing
    ? {
        ...existing,
        status: opts.status ?? existing.status,
        version: existing.version + (opts.bumpVersion ? 1 : 0),
        updated_at: ts,
        generated_at: opts.regenerated ? ts : existing.generated_at,
      }
    : { id, month, status: opts.status ?? "DRAFT", version: 1, generated_at: ts, updated_at: ts, published_at: null, publish_note: "" };
  await store.upsert("rosters", [row]);
  if (opts.replace) await store.remove("roster_entries", { roster_id: id });
  const rows: EntryRow[] = entries.map((e) => ({ ...e, roster_id: id, extra_cover: [...e.extra_cover] }));
  if (rows.length > 0) await store.upsert("roster_entries", rows);
  return row;
}

export async function setRosterStatus(store: Store, month: MonthKey, status: RosterStatus, note = ""): Promise<void> {
  const row = await getRosterRow(store, month);
  if (!row) throw new Error(`No roster for ${month}`);
  await store.update("rosters", { id: row.id }, {
    status,
    published_at: status === "PUBLISHED" ? now() : row.published_at,
    publish_note: status === "PUBLISHED" ? note : row.publish_note,
    updated_at: now(),
  });
}

export async function deleteRoster(store: Store, month: MonthKey): Promise<void> {
  const id = rosterIdFor(month);
  await store.remove("roster_changes", { roster_id: id });
  await store.remove("roster_entries", { roster_id: id });
  await store.remove("rosters", { id });
}

export async function logChange(
  store: Store,
  month: MonthKey,
  kind: string,
  summary: string,
  details: Record<string, unknown>,
  hardBefore: number,
  hardAfter: number,
): Promise<ChangeRow> {
  const row = await getRosterRow(store, month);
  if (!row) throw new Error(`No roster for ${month}`);
  const change: ChangeRow = {
    id: newId("chg"),
    roster_id: row.id,
    at: now(),
    kind,
    summary,
    details,
    hard_before: hardBefore,
    hard_after: hardAfter,
    after_publish: row.status === "PUBLISHED",
  };
  await store.insert("roster_changes", [change]);
  return change;
}

export async function listChanges(store: Store, month: MonthKey): Promise<ChangeRow[]> {
  const rows = await store.select("roster_changes", { roster_id: rosterIdFor(month) });
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

// ── Cascading deletes ────────────────────────────────────────────────────

/** Remove references to deleted brand-processes from every roster's backup cover. */
async function stripCover(store: Store, bpIds: Set<string>): Promise<void> {
  if (bpIds.size === 0) return;
  for (const r of await store.select("rosters")) {
    const rows = await store.select("roster_entries", { roster_id: r.id });
    const changed = rows.filter((e) => (e.extra_cover ?? []).some((b) => bpIds.has(b))).map((e) => ({ ...e, extra_cover: e.extra_cover.filter((b) => !bpIds.has(b)) }));
    if (changed.length) await store.upsert("roster_entries", changed);
  }
}

export async function deleteBrandProcess(store: Store, id: string): Promise<void> {
  await store.remove("assignments", { brand_process_id: id });
  await store.remove("brand_processes", { id });
  await stripCover(store, new Set([id]));
}

export async function deleteBrand(store: Store, id: string): Promise<void> {
  const bps = await store.select("brand_processes", { brand_id: id });
  for (const bp of bps) await store.remove("assignments", { brand_process_id: bp.id });
  await store.remove("brand_processes", { brand_id: id });
  await store.remove("brands", { id });
  await stripCover(store, new Set(bps.map((b) => b.id)));
}

export async function deleteProcess(store: Store, id: string): Promise<void> {
  const bps = await store.select("brand_processes", { process_id: id });
  for (const bp of bps) await store.remove("assignments", { brand_process_id: bp.id });
  await store.remove("brand_processes", { process_id: id });
  await store.remove("processes", { id });
  for (const e of await store.select("employees")) {
    if ((e.skills ?? []).includes(id)) await store.update("employees", { id: e.id }, { skills: e.skills.filter((s) => s !== id) });
  }
  await stripCover(store, new Set(bps.map((b) => b.id)));
}

export async function deleteEmployee(store: Store, id: string): Promise<void> {
  await store.remove("assignments", { employee_id: id });
  await store.remove("leaves", { employee_id: id });
  await store.remove("roster_entries", { employee_id: id });
  await store.update("pods", { lead_id: id }, { lead_id: null });
  await store.remove("employees", { id });
}

export async function deletePod(store: Store, id: string): Promise<void> {
  await store.update("employees", { pod_id: id }, { pod_id: null });
  await store.update("brands", { pod_id: id }, { pod_id: null });
  await store.remove("pods", { id });
}

// ── Demo data ────────────────────────────────────────────────────────────

export interface SeedResult {
  employees: number;
  brands: number;
  rosters: { month: MonthKey; hard: number }[];
}

/** Wipe everything and load the demo company with December (published) and January (draft) rosters. */
export async function seedDemo(store: Store): Promise<SeedResult> {
  for (const t of [...TABLE_ORDER].reverse()) await store.clear(t);
  const cfg = buildDemoConfig();
  // Pods reference their lead (an employee), so insert pods without leads first.
  await store.insert("pods", cfg.pods.map((p) => ({ ...p, lead_id: null })));
  await store.insert("employees", cfg.employees);
  for (const p of cfg.pods) await store.update("pods", { id: p.id }, { lead_id: p.lead_id });
  await store.insert("processes", cfg.processes);
  await store.insert("brands", cfg.brands);
  await store.insert("brand_processes", cfg.brand_processes);
  await store.insert("assignments", cfg.assignments);
  await store.insert("holidays", cfg.holidays);
  await store.insert("leaves", cfg.leaves);

  const rosters: SeedResult["rosters"] = [];
  const dec = generateRoster(cfg, DEMO_PREV_MONTH);
  await saveRoster(store, DEMO_PREV_MONTH, dec.roster.entries, { replace: true, regenerated: true });
  await setRosterStatus(store, DEMO_PREV_MONTH, "PUBLISHED", "Demo data");
  rosters.push({ month: DEMO_PREV_MONTH, hard: countHard(dec.issues) });

  const tail = await loadPrevTail(store, DEMO_MONTH);
  const jan = generateRoster(cfg, DEMO_MONTH, { prevTail: tail });
  await saveRoster(store, DEMO_MONTH, jan.roster.entries, { replace: true, regenerated: true });
  rosters.push({ month: DEMO_MONTH, hard: countHard(jan.issues) });
  await logChange(store, DEMO_MONTH, "GENERATE", "Roster generated from the demo data", { notes: jan.notes.length }, 0, countHard(jan.issues));
  return { employees: cfg.employees.length, brands: cfg.brands.length, rosters };
}

let seeding: Promise<void> | null = null;

/** Seed the demo data the first time an empty database is used. */
export async function ensureSeeded(store: Store): Promise<void> {
  if (seeding) return seeding;
  seeding = (async () => {
    const [emps, procs] = await Promise.all([store.select("employees"), store.select("processes")]);
    if (emps.length === 0 && procs.length === 0) await seedDemo(store);
  })().catch((e) => {
    seeding = null;
    throw e;
  });
  return seeding;
}

export const countHard = (issues: Issue[]) => issues.filter((i) => i.severity === "hard").length;

/** Validate a stored roster against the current setup. */
export function checkRoster(config: Config, roster: Roster): Issue[] {
  return validateRoster(config, roster);
}
