"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { applyPreset } from "@/lib/engine/calendar";
import type { Assignment, Brand, BrandProcess, Employee, Holiday, Leave, Pod, Process } from "@/lib/engine/types";
import { deleteBrand, deleteBrandProcess, deleteEmployee, deletePod, deleteProcess, loadConfig, newId } from "@/lib/db/repo";
import type { Store } from "@/lib/db/types";
import { runAction, UserError, type ActionResult } from "@/lib/server/result";
import { describeImpacts, openStore, replanMonths, rosterMonthsInRange } from "@/lib/server/roster-ops";
import { assignmentSchema, brandProcessSchema, brandSchema, employeeSchema, holidaySchema, idSchema, leaveSchema, podSchema, processSchema } from "@/lib/server/schemas";

/**
 * Setup changes (people, pods, brands, processes, calendars, holidays, leave).
 *
 * Structural changes (rules, assignments, people) never rewrite a roster on
 * their own: the roster is re-validated on the next page load and the manager
 * decides when to repair. Dated facts (approved leave, holidays) re-plan the
 * affected months straight away, with the change logged.
 */

const refreshAll = () => revalidatePath("/", "layout");

function slug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
}

/** Readable id from a name (e-priya), falling back to a random one if taken. */
function readableId(prefix: string, name: string, taken: Set<string>): string {
  const s = slug(name);
  const candidate = s ? `${prefix}-${s}` : "";
  return candidate && !taken.has(candidate) ? candidate : newId(prefix);
}

async function exists(store: Store, table: "pods" | "employees" | "processes" | "brands" | "brand_processes", id: string): Promise<boolean> {
  return (await store.select(table, { id })).length > 0;
}

// ── Employees ──────────────────────────────────────────────────────────────

export async function saveEmployeeAction(input: z.input<typeof employeeSchema>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const v = employeeSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    if (v.pod_id && !config.pods.some((p) => p.id === v.pod_id)) throw new UserError("That pod no longer exists.");
    const processIds = new Set(config.processes.map((p) => p.id));
    const unknown = v.skills.filter((s) => !processIds.has(s));
    if (unknown.length) throw new UserError(`Unknown skill(s): ${unknown.join(", ")}`);
    const existing = v.id ? config.employees.find((e) => e.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That employee no longer exists.");
    const id = existing?.id ?? readableId("e", v.name, new Set(config.employees.map((e) => e.id)));
    const row: Employee = { ...v, id };
    await store.upsert("employees", [row]);
    refreshAll();
    return { message: existing ? `Saved ${row.name}.` : `Added ${row.name}. Assign them to brand processes, then repair the roster to include them.`, data: { id } };
  });
}

export async function deleteEmployeeAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [emp] = await store.select("employees", { id });
    if (!emp) throw new UserError("That employee no longer exists.");
    await deleteEmployee(store, id);
    refreshAll();
    return { message: `Deleted ${emp.name}, with their assignments, leave and roster rows. Tip: deactivating keeps their history.` };
  });
}

// ── Pods ───────────────────────────────────────────────────────────────────

export async function savePodAction(input: z.input<typeof podSchema>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const v = podSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    if (v.lead_id && !config.employees.some((e) => e.id === v.lead_id)) throw new UserError("The chosen lead no longer exists.");
    const existing = v.id ? config.pods.find((p) => p.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That pod no longer exists.");
    if (config.pods.some((p) => p.name.toLowerCase() === v.name.toLowerCase() && p.id !== v.id)) throw new UserError(`A pod called ${v.name} already exists.`);
    const id = existing?.id ?? readableId("pod", v.name, new Set(config.pods.map((p) => p.id)));
    const row: Pod = { id, name: v.name, lead_id: v.lead_id };
    await store.upsert("pods", [row]);
    refreshAll();
    return { message: existing ? `Saved pod ${row.name}.` : `Added pod ${row.name}.`, data: { id } };
  });
}

export async function deletePodAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [pod] = await store.select("pods", { id });
    if (!pod) throw new UserError("That pod no longer exists.");
    await deletePod(store, id);
    refreshAll();
    return { message: `Deleted pod ${pod.name}. Its people and brands are now unassigned to a pod.` };
  });
}

// ── Processes ──────────────────────────────────────────────────────────────

export async function saveProcessAction(input: z.input<typeof processSchema>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const v = processSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    const existing = v.id ? config.processes.find((p) => p.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That process no longer exists.");
    if (config.processes.some((p) => p.code === v.code && p.id !== v.id)) throw new UserError(`The code ${v.code} is already used.`);
    const taken = new Set(config.processes.map((p) => p.id));
    const id = existing?.id ?? (taken.has(v.code.toLowerCase()) ? newId("p") : v.code.toLowerCase());
    const row: Process = { id, code: v.code, name: v.name };
    await store.upsert("processes", [row]);
    refreshAll();
    return { message: existing ? `Saved ${row.name}.` : `Added process ${row.name} (${row.code}).`, data: { id } };
  });
}

export async function deleteProcessAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [proc] = await store.select("processes", { id });
    if (!proc) throw new UserError("That process no longer exists.");
    await deleteProcess(store, id);
    refreshAll();
    return { message: `Deleted ${proc.name}, with its brand calendars, assignments and skills.` };
  });
}

// ── Brands ─────────────────────────────────────────────────────────────────

export async function saveBrandAction(input: z.input<typeof brandSchema>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const v = brandSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    if (v.pod_id && !config.pods.some((p) => p.id === v.pod_id)) throw new UserError("That pod no longer exists.");
    const existing = v.id ? config.brands.find((b) => b.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That brand no longer exists.");
    if (config.brands.some((b) => b.name.toLowerCase() === v.name.toLowerCase() && b.id !== v.id)) throw new UserError(`A brand called ${v.name} already exists.`);
    const id = existing?.id ?? readableId("b", v.name, new Set(config.brands.map((b) => b.id)));
    const row: Brand = { id, name: v.name, pod_id: v.pod_id, active: v.active };
    await store.upsert("brands", [row]);
    refreshAll();
    return { message: existing ? `Saved ${row.name}.` : `Added ${row.name}. Now add the processes it needs.`, data: { id } };
  });
}

export async function deleteBrandAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [brand] = await store.select("brands", { id });
    if (!brand) throw new UserError("That brand no longer exists.");
    await deleteBrand(store, id);
    refreshAll();
    return { message: `Deleted ${brand.name} and its processes. Backup cover for it was removed from rosters.` };
  });
}

/** Create or update a brand's process calendar (the operating rules for one brand × process). */
export async function saveBrandProcessAction(input: z.input<typeof brandProcessSchema>): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const v = brandProcessSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    const brand = config.brands.find((b) => b.id === v.brand_id);
    const proc = config.processes.find((p) => p.id === v.process_id);
    if (!brand) throw new UserError("That brand no longer exists.");
    if (!proc) throw new UserError("That process no longer exists.");
    const existing = v.id ? config.brand_processes.find((bp) => bp.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That brand process no longer exists.");
    if (existing && (existing.brand_id !== v.brand_id || existing.process_id !== v.process_id)) throw new UserError("Brand and process can't be changed; add a new one instead.");
    if (config.brand_processes.some((bp) => bp.brand_id === v.brand_id && bp.process_id === v.process_id && bp.id !== v.id)) {
      throw new UserError(`${brand.name} already has ${proc.name}.`);
    }
    // Presets define the days; only CUSTOM uses the days chosen by hand.
    const days = v.calendar_rule === "CUSTOM" ? { working_days: v.working_days, open_on_holidays: v.open_on_holidays } : applyPreset(v.calendar_rule, v);
    if (days.working_days.length === 0) throw new UserError("Pick at least one working day.");
    const taken = new Set(config.brand_processes.map((bp) => bp.id));
    const base = `bp-${v.brand_id.replace(/^b-/, "")}-${v.process_id}`;
    const id = existing?.id ?? (taken.has(base) || !/^[A-Za-z0-9_-]+$/.test(base) || base.length > 80 ? newId("bp") : base);
    const row: BrandProcess = { ...v, ...days, id };
    await store.upsert("brand_processes", [row]);
    refreshAll();
    return { message: existing ? `Saved ${brand.name} · ${proc.code}. Repair the roster if this changes coverage.` : `Added ${proc.name} for ${brand.name}. Assign an owner next.`, data: { id } };
  });
}

export async function deleteBrandProcessAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    if (!(await exists(store, "brand_processes", id))) throw new UserError("That brand process no longer exists.");
    await deleteBrandProcess(store, id);
    refreshAll();
    return { message: "Removed the process from the brand." };
  });
}

// ── Assignments ────────────────────────────────────────────────────────────

/** Set someone's role on a brand process (PRIMARY owner or designated BACKUP), or remove it with role null. */
export async function setAssignmentAction(input: { employee_id: string; brand_process_id: string; role: "PRIMARY" | "BACKUP" | null }): Promise<ActionResult> {
  return runAction(async () => {
    const parsed = z.object({ employee_id: idSchema, brand_process_id: idSchema, role: assignmentSchema.shape.role.nullable() }).parse(input);
    const store = await openStore();
    if (!(await exists(store, "employees", parsed.employee_id))) throw new UserError("That employee no longer exists.");
    if (!(await exists(store, "brand_processes", parsed.brand_process_id))) throw new UserError("That brand process no longer exists.");
    const current = await store.select("assignments", { employee_id: parsed.employee_id, brand_process_id: parsed.brand_process_id });
    if (parsed.role === null) {
      if (current.length) await store.remove("assignments", { employee_id: parsed.employee_id, brand_process_id: parsed.brand_process_id });
      refreshAll();
      return { message: "Assignment removed. Repair the roster to apply it." };
    }
    const row: Assignment = { id: current[0]?.id ?? newId("as"), employee_id: parsed.employee_id, brand_process_id: parsed.brand_process_id, role: parsed.role };
    await store.upsert("assignments", [row]);
    refreshAll();
    return { message: `Saved as ${parsed.role === "PRIMARY" ? "owner" : "designated backup"}. Repair the roster to apply it.` };
  });
}

// ── Holidays ───────────────────────────────────────────────────────────────

export async function saveHolidayAction(input: z.input<typeof holidaySchema>): Promise<ActionResult> {
  return runAction(async () => {
    const v = holidaySchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    const existing = v.id ? config.holidays.find((h) => h.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That holiday no longer exists.");
    if (config.holidays.some((h) => h.date === v.date && h.id !== v.id)) throw new UserError(`There is already a holiday on ${v.date}.`);
    const row: Holiday = { id: existing?.id ?? `hol-${v.date}`, date: v.date, name: v.name };
    if (config.holidays.some((h) => h.id === row.id && h.id !== v.id)) row.id = newId("hol");
    await store.upsert("holidays", [row]);
    const dates = existing && existing.date !== v.date ? [existing.date, v.date].sort() : [v.date, v.date];
    const impacts = await replanMonths(store, await rosterMonthsInRange(store, dates[0], dates[1]), "HOLIDAY", `Holiday ${row.name} on ${row.date}`, config);
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `Saved holiday ${row.name}.${detail ? ` Re-planned ${detail}.` : ""}` };
  });
}

export async function deleteHolidayAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [hol] = await store.select("holidays", { id });
    if (!hol) throw new UserError("That holiday no longer exists.");
    const before = await loadConfig(store);
    await store.remove("holidays", { id });
    const impacts = await replanMonths(store, await rosterMonthsInRange(store, hol.date, hol.date), "HOLIDAY", `Holiday ${hol.name} on ${hol.date} removed`, before);
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `Removed ${hol.name}.${detail ? ` Re-planned ${detail}.` : ""}` };
  });
}

// ── Leave ──────────────────────────────────────────────────────────────────

/** Months touched by a leave before and after an edit. */
function leaveSpan(a: Leave | undefined, b: { start_date: string; end_date: string } | undefined): [string, string] | null {
  const dates = [a?.start_date, a?.end_date, b?.start_date, b?.end_date].filter((d): d is string => Boolean(d)).sort();
  return dates.length ? [dates[0], dates[dates.length - 1]] : null;
}

export async function saveLeaveAction(input: z.input<typeof leaveSchema>): Promise<ActionResult> {
  return runAction(async () => {
    const v = leaveSchema.parse(input);
    const store = await openStore();
    const config = await loadConfig(store);
    const emp = config.employees.find((e) => e.id === v.employee_id);
    if (!emp) throw new UserError("That employee no longer exists.");
    const existing = v.id ? config.leaves.find((l) => l.id === v.id) : undefined;
    if (v.id && !existing) throw new UserError("That leave no longer exists.");
    const row: Leave = { id: existing?.id ?? newId("lv"), employee_id: v.employee_id, start_date: v.start_date, end_date: v.end_date, type: v.type, status: v.status, note: v.note };
    await store.upsert("leaves", [row]);
    // Only approved leave changes the roster; pending leave is shown as information.
    const affects = row.status === "APPROVED" || existing?.status === "APPROVED";
    const span = affects ? leaveSpan(existing, row) : null;
    const impacts = span
      ? await replanMonths(store, await rosterMonthsInRange(store, span[0], span[1]), "LEAVE", `${emp.name}: ${row.status === "APPROVED" ? "approved" : "pending"} ${row.type.toLowerCase().replace("_", "-")} ${row.start_date} to ${row.end_date}`, config)
      : [];
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `Saved leave for ${emp.name}.${detail ? ` Re-planned ${detail}.` : row.status === "PENDING" ? " Pending leave doesn't change the roster until approved." : ""}` };
  });
}

export async function setLeaveStatusAction(idIn: string, statusIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const status = z.enum(["APPROVED", "PENDING"]).parse(statusIn);
    const store = await openStore();
    const [leave] = await store.select("leaves", { id });
    if (!leave) throw new UserError("That leave no longer exists.");
    if (leave.status === status) return { message: "No change." };
    const before = await loadConfig(store);
    await store.update("leaves", { id }, { status });
    const [emp] = await store.select("employees", { id: leave.employee_id });
    const impacts = await replanMonths(
      store,
      await rosterMonthsInRange(store, String(leave.start_date).slice(0, 10), String(leave.end_date).slice(0, 10)),
      "LEAVE",
      `${emp?.name ?? "Leave"}: leave ${leave.start_date} to ${leave.end_date} ${status === "APPROVED" ? "approved" : "set back to pending"}`,
      before,
    );
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `${status === "APPROVED" ? "Approved" : "Moved back to pending"}.${detail ? ` Re-planned ${detail}.` : ""}` };
  });
}

export async function deleteLeaveAction(idIn: string): Promise<ActionResult> {
  return runAction(async () => {
    const id = idSchema.parse(idIn);
    const store = await openStore();
    const [leave] = await store.select("leaves", { id });
    if (!leave) throw new UserError("That leave no longer exists.");
    const before = await loadConfig(store);
    await store.remove("leaves", { id });
    const [emp] = await store.select("employees", { id: leave.employee_id });
    const impacts =
      leave.status === "APPROVED"
        ? await replanMonths(
            store,
            await rosterMonthsInRange(store, String(leave.start_date).slice(0, 10), String(leave.end_date).slice(0, 10)),
            "LEAVE",
            `${emp?.name ?? "Leave"}: leave ${leave.start_date} to ${leave.end_date} cancelled`,
            before,
          )
        : [];
    refreshAll();
    const detail = describeImpacts(impacts);
    return { message: `Leave deleted.${detail ? ` Re-planned ${detail}.` : ""}` };
  });
}
