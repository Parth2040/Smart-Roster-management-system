import { Context } from "../engine/context";
import type { RosterModel } from "../engine/model";
import type { DayStatus, Employee, Issue, Severity } from "../engine/types";

/** Helpers shared by the roster views (pure functions, used on the client). */

const RANK: Record<Severity, number> = { hard: 3, soft: 2, info: 1 };

export function worse(a: Severity | undefined, b: Severity): Severity {
  return !a || RANK[b] > RANK[a] ? b : a;
}

export interface IssueIndex {
  /** employee|date → worst severity */
  cell: Map<string, Severity>;
  /** brand-process|date → worst severity */
  coverage: Map<string, Severity>;
}

export function indexIssues(issues: Issue[]): IssueIndex {
  const cell = new Map<string, Severity>();
  const coverage = new Map<string, Severity>();
  for (const i of issues) {
    if (i.severity === "info" || !i.date) continue;
    for (const e of i.employee_ids) cell.set(`${e}|${i.date}`, worse(cell.get(`${e}|${i.date}`), i.severity));
    if (i.brand_process_id) coverage.set(`${i.brand_process_id}|${i.date}`, worse(coverage.get(`${i.brand_process_id}|${i.date}`), i.severity));
  }
  return { cell, coverage };
}

/** People grouped by pod (pods in name order, then people without a pod). */
/** People grouped by pod, each pod's lead listed first. */
export function groupByPod(ctx: Context, people: Employee[]): { podId: string | null; name: string; leadId: string | null; people: Employee[] }[] {
  const groups = new Map<string | null, Employee[]>();
  for (const e of people) {
    const k = e.pod_id && ctx.podNameById.has(e.pod_id) ? e.pod_id : null;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(e);
  }
  return [...groups.entries()]
    .map(([podId, list]) => {
      const leadId = ctx.config.pods.find((p) => p.id === podId)?.lead_id ?? null;
      const rank = (e: Employee) => (e.id === leadId ? 0 : 1);
      return {
        podId,
        name: podId ? ctx.podNameById.get(podId)! : "No pod",
        leadId,
        people: list.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)),
      };
    })
    .sort((a, b) => (a.podId === null ? 1 : b.podId === null ? -1 : a.name.localeCompare(b.name)));
}

/** Short label for a brand-process ("Aurora CS"). */
export function shortBp(ctx: Context, bpId: string): string {
  return ctx.bpLabel(bpId).replace(" · ", " ");
}

export function rosterCsv(ctx: Context, model: RosterModel): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ["Employee", "Pod", ...ctx.days];
  const rows = [head.map(esc).join(",")];
  const label: Record<DayStatus, string> = { WORK: "Work", WEEK_OFF: "Off", LEAVE: "Leave", COMP_OFF: "Comp-off", HOLIDAY: "Holiday" };
  for (const e of [...ctx.employees].sort((a, b) => a.name.localeCompare(b.name))) {
    const cells = ctx.days.map((d) => {
      const en = model.entry(e.id, d);
      if (!en) return "";
      const cover = en.status === "WORK" && en.extra_cover.length ? ` + covers ${en.extra_cover.map((b) => shortBp(ctx, b)).join("; ")}` : "";
      return `${label[en.status]}${cover}`;
    });
    rows.push([e.name, e.pod_id ? (ctx.podNameById.get(e.pod_id) ?? "") : "", ...cells].map(esc).join(","));
  }
  return rows.join("\n");
}

export function downloadText(filename: string, text: string, type = "text/csv") {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
