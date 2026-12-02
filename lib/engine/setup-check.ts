import { requirementOn } from "./calendar";
import { WEEKDAY_CODES } from "./dates";
import { fmt } from "./model";
import type { Config, SetupIssue, Weekday } from "./types";

/**
 * Problems with the setup itself (not with any roster). These are shown
 * before generation because no scheduling algorithm can fix them.
 */
export function validateSetup(config: Config): SetupIssue[] {
  const out: SetupIssue[] = [];
  const emp = new Map(config.employees.map((e) => [e.id, e]));
  const brands = new Map(config.brands.map((b) => [b.id, b]));
  const procs = new Map(config.processes.map((p) => [p.id, p]));
  const pods = new Map(config.pods.map((p) => [p.id, p]));
  const bps = new Map(config.brand_processes.map((b) => [b.id, b]));
  const label = (bpId: string) => {
    const bp = bps.get(bpId);
    if (!bp) return bpId;
    return `${brands.get(bp.brand_id)?.name ?? "?"} · ${procs.get(bp.process_id)?.code ?? "?"}`;
  };
  const activeBps = config.brand_processes.filter((bp) => bp.active && brands.get(bp.brand_id)?.active && procs.has(bp.process_id));

  // Broken references
  for (const a of config.assignments) {
    if (!emp.has(a.employee_id) || !bps.has(a.brand_process_id)) {
      out.push({ key: `UNKNOWN_REFERENCE|${a.id}`, code: "UNKNOWN_REFERENCE", severity: "soft", message: `Assignment ${a.id} points to a deleted employee or brand-process and is ignored.` });
    }
  }
  for (const e of config.employees) {
    if (e.pod_id && !pods.has(e.pod_id)) {
      out.push({ key: `UNKNOWN_REFERENCE|pod|${e.id}`, code: "UNKNOWN_REFERENCE", severity: "soft", message: `${e.name} belongs to a pod that no longer exists.`, employee_id: e.id });
    }
  }
  for (const b of config.brand_processes) {
    if (!brands.has(b.brand_id) || !procs.has(b.process_id)) {
      out.push({ key: `UNKNOWN_REFERENCE|bp|${b.id}`, code: "UNKNOWN_REFERENCE", severity: "soft", message: `Brand-process ${b.id} points to a deleted brand or process and is ignored.`, brand_process_id: b.id });
    }
  }
  for (const p of config.pods) {
    if (p.lead_id) {
      const lead = emp.get(p.lead_id);
      if (!lead) out.push({ key: `POD_LEAD_MISMATCH|${p.id}`, code: "POD_LEAD_MISMATCH", severity: "soft", message: `${p.name}'s lead no longer exists.` });
      else if (lead.pod_id !== p.id) out.push({ key: `POD_LEAD_MISMATCH|${p.id}`, code: "POD_LEAD_MISMATCH", severity: "soft", message: `${lead.name} leads ${p.name} but is a member of another pod.`, employee_id: lead.id });
    }
  }

  const activeEmp = (id: string) => emp.get(id)?.active === true;
  const ownersOf = (bpId: string) => config.assignments.filter((a) => a.role === "PRIMARY" && a.brand_process_id === bpId && activeEmp(a.employee_id)).map((a) => a.employee_id);

  for (const bp of activeBps) {
    const owners = [...new Set(ownersOf(bp.id))];
    if (owners.length === 0) {
      out.push({ key: `NO_OWNER|${bp.id}`, code: "NO_OWNER", severity: "hard", message: `${label(bp.id)} has no active owner, so it can only be covered by backups.`, brand_process_id: bp.id });
      continue;
    }
    // Highest regular headcount (weekday overrides included; date overrides are one-offs).
    let peak = bp.min_staff;
    for (const wd of bp.working_days) {
      const key = WEEKDAY_CODES[wd as Weekday];
      if (bp.day_overrides && key in bp.day_overrides) peak = Math.max(peak, Number(bp.day_overrides[key]) || 0);
    }
    if (peak > owners.length) {
      out.push({
        key: `STRUCTURAL_SHORTAGE|${bp.id}`,
        code: "STRUCTURAL_SHORTAGE",
        severity: "soft",
        message: `${label(bp.id)} needs up to ${peak} people but has ${owners.length} owner(s): backups will be needed on every such day.`,
        brand_process_id: bp.id,
      });
    }
    const process = bp.process_id;
    const others = config.employees.filter(
      (e) =>
        e.active &&
        !owners.includes(e.id) &&
        ((e.skills ?? []).includes(process) ||
          config.assignments.some((a) => a.employee_id === e.id && a.brand_process_id === bp.id && a.role === "BACKUP") ||
          config.assignments.some((a) => a.employee_id === e.id && a.role === "PRIMARY" && bps.get(a.brand_process_id)?.process_id === process)),
    );
    const daysOpen = bp.working_days.length;
    if (others.length === 0 && daysOpen === 7 && owners.length <= bp.min_staff) {
      out.push({
        key: `NO_BACKUP_POSSIBLE|${bp.id}`,
        code: "NO_BACKUP_POSSIBLE",
        severity: "soft",
        message: `${label(bp.id)} runs ${daysOpen} days a week and nobody outside its owner(s) can do ${procs.get(process)?.code}: every weekly off or leave will leave it uncovered.`,
        brand_process_id: bp.id,
      });
    }
  }

  for (const e of config.employees.filter((x) => x.active)) {
    const own = config.assignments.filter((a) => a.role === "PRIMARY" && a.employee_id === e.id).map((a) => bps.get(a.brand_process_id)).filter((bp) => bp && activeBps.includes(bp));
    const shifts = new Set(own.map((bp) => bp!.shift));
    if (shifts.size > 1) {
      out.push({ key: `PRIMARY_SHIFT_CLASH|${e.id}`, code: "PRIMARY_SHIFT_CLASH", severity: "hard", message: `${e.name} owns processes on different shifts (${[...shifts].join(", ").toLowerCase()}), which clash on every day both operate.`, employee_id: e.id });
    }
    // Worst ordinary day: the weekday where the most of their own work is open.
    let worst = 0;
    for (let wd = 0 as Weekday; wd < 7; wd = (wd + 1) as Weekday) {
      const probe = probeDate(wd);
      const load = own.reduce((n, bp) => n + (requirementOn(bp!, probe, false).required > 0 ? bp!.effort : 0), 0);
      worst = Math.max(worst, load);
    }
    if (worst > e.capacity + 1e-9) {
      out.push({ key: `PRIMARY_OVERLOAD|${e.id}`, code: "PRIMARY_OVERLOAD", severity: "hard", message: `${e.name}'s own processes add up to ${fmt(worst)} workload units on a busy day, above their limit of ${fmt(e.capacity)}.`, employee_id: e.id });
    }
  }
  return out;
}

/** A fixed date for each weekday, used only to evaluate weekday rules (2024-01-07 is a Sunday). */
function probeDate(wd: Weekday): string {
  return `2024-01-${String(7 + wd).padStart(2, "0")}`;
}
