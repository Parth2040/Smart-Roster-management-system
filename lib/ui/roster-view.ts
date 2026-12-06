import { Context } from "../engine/context";
import type { RosterModel } from "../engine/model";
import type { DayStatus, Employee, ISODate, Issue, Severity } from "../engine/types";
import type { CoverageState } from "./status";

/** Helpers shared by the roster views (pure functions, used on the client). */

// ── Which view, and what it is showing ───────────────────────────────────

export type RosterView = "company" | "coverage" | "pod" | "brand" | "process" | "employee";
/** Views that show one pod / brand / process / person at a time. */
export type ScopedView = "pod" | "brand" | "process" | "employee";

export const ROSTER_VIEWS: { id: RosterView; label: string }[] = [
  { id: "company", label: "Company" },
  { id: "coverage", label: "Coverage" },
  { id: "pod", label: "Pod" },
  { id: "brand", label: "Brand" },
  { id: "process", label: "Process" },
  { id: "employee", label: "Employee" },
];

export function parseRosterView(value: string | null | undefined): RosterView {
  return ROSTER_VIEWS.some((v) => v.id === value) ? (value as RosterView) : "company";
}

export function isScopedView(view: RosterView): view is ScopedView {
  return view === "pod" || view === "brand" || view === "process" || view === "employee";
}

/** What the manager last looked at, so the other views can open on the same pod, brand, process or person. */
export interface Focus {
  view: ScopedView;
  id: string;
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
const unique = <T,>(list: T[]) => [...new Set(list)];

/** The entries a scoped view's selector offers, in menu order. */
export function viewOptions(ctx: Context, view: RosterView): { id: string; name: string }[] {
  switch (view) {
    case "pod":
      return ctx.config.pods.map((p) => ({ id: p.id, name: p.name }));
    case "brand":
      return ctx.config.brands.filter((b) => b.active).sort(byName).map((b) => ({ id: b.id, name: b.name }));
    case "process":
      return ctx.config.processes.map((p) => ({ id: p.id, name: `${p.name} (${p.code})` }));
    case "employee":
      return [...ctx.employees].sort(byName).map((e) => ({ id: e.id, name: e.name }));
    default:
      return [];
  }
}

/**
 * The pods / brands / processes / people that belong with a focus, best match
 * first: a person's pod, the brands they own, a brand's owners, and so on.
 * Null means the focus says nothing about this view.
 */
export function relatedIds(ctx: Context, view: ScopedView, focus: Focus | null): string[] | null {
  if (!focus) return null;
  if (focus.view === view) return [focus.id];
  const bpsOf = (pred: (bpId: string) => boolean) => ctx.bps.filter((bp) => pred(bp.id));
  const brandName = (id: string) => ctx.brandById.get(id)?.name ?? id;
  const sortBrands = (ids: string[]) => unique(ids).sort((a, b) => brandName(a).localeCompare(brandName(b)));
  const sortPeople = (ids: string[]) => unique(ids).sort((a, b) => ctx.employeeName(a).localeCompare(ctx.employeeName(b)));

  if (focus.view === "employee") {
    const emp = ctx.employeeById.get(focus.id);
    if (!emp) return null;
    // What they own first; a floater falls back to what they are the designated backup for.
    let bps = ctx.primaryOf(emp.id).map((id) => ctx.bpById.get(id)!);
    if (bps.length === 0) bps = ctx.bps.filter((bp) => ctx.isBackup(emp.id, bp.id));
    if (view === "pod") return emp.pod_id ? [emp.pod_id] : null;
    if (view === "brand") return bps.length ? unique(bps.map((bp) => bp.brand_id)) : null;
    const procs = unique(bps.map((bp) => bp.process_id));
    return procs.length ? procs : emp.skills.length ? [...emp.skills] : null;
  }

  if (focus.view === "pod") {
    const brands = ctx.config.brands.filter((b) => b.active && b.pod_id === focus.id).map((b) => b.id);
    if (view === "brand") return sortBrands(brands);
    if (view === "process") return unique(bpsOf((id) => brands.includes(ctx.bpById.get(id)!.brand_id)).map((bp) => bp.process_id));
    const leadId = ctx.config.pods.find((p) => p.id === focus.id)?.lead_id;
    const people = sortPeople(ctx.employees.filter((e) => e.pod_id === focus.id).map((e) => e.id));
    return leadId && people.includes(leadId) ? [leadId, ...people.filter((id) => id !== leadId)] : people;
  }

  if (focus.view === "brand") {
    const bps = bpsOf((id) => ctx.bpById.get(id)!.brand_id === focus.id);
    if (view === "pod") {
      const pod = ctx.brandById.get(focus.id)?.pod_id;
      return pod ? [pod] : null;
    }
    if (view === "process") return unique(bps.map((bp) => bp.process_id));
    return sortPeople(bps.flatMap((bp) => ctx.ownersOf(bp.id)));
  }

  // focus.view === "process"
  const bps = bpsOf((id) => ctx.bpById.get(id)!.process_id === focus.id);
  if (view === "brand") return sortBrands(bps.map((bp) => bp.brand_id));
  if (view === "employee") return sortPeople(bps.flatMap((bp) => ctx.ownersOf(bp.id)));
  return null;
}

/**
 * Which pod / brand / process / person a scoped view should open on.
 * It follows the focus (so after looking at a person, the Pod tab opens their
 * pod and the Brand tab their brand); the remembered choice is kept when it
 * still fits the focus, and used as it is when there is no focus.
 */
export function pickSelection(ctx: Context, view: ScopedView, opts: { focus?: Focus | null; remembered?: string | null } = {}): string | null {
  const options = viewOptions(ctx, view).map((o) => o.id);
  if (options.length === 0) return null;
  const remembered = opts.remembered && options.includes(opts.remembered) ? opts.remembered : null;
  const related = relatedIds(ctx, view, opts.focus ?? null)?.filter((id) => options.includes(id)) ?? [];
  if (related.length > 0) return remembered && related.includes(remembered) ? remembered : related[0];
  return remembered ?? options[0];
}

export interface ViewScope {
  /** Brand-processes shown in the coverage grid, sorted by label. */
  bpIds: string[];
  /** People shown in the people grid. */
  people: Employee[];
  /** Whether an issue belongs to this view. */
  includesIssue: (issue: Issue) => boolean;
}

/**
 * What a view shows. Every scoped view lists its own people plus anyone who
 * covers one of its brand-processes as a backup this month, so a backup found
 * by a re-plan is visible wherever the gap was.
 */
export function viewScope(ctx: Context, model: RosterModel, view: RosterView, id: string | null): ViewScope {
  const sortBps = (list: string[]) => [...list].sort((a, b) => ctx.bpLabel(a).localeCompare(ctx.bpLabel(b)));
  const all: ViewScope = { bpIds: sortBps(ctx.bps.map((b) => b.id)), people: ctx.employees, includesIssue: () => true };
  if (!isScopedView(view) || !id) return all;

  if (view === "employee") {
    return { bpIds: sortBps(ctx.primaryOf(id)), people: ctx.employees.filter((e) => e.id === id), includesIssue: (i) => i.employee_ids.includes(id) };
  }

  const inScope = (bp: { brand_id: string; process_id: string }) =>
    view === "pod" ? ctx.brandById.get(bp.brand_id)?.pod_id === id : view === "brand" ? bp.brand_id === id : bp.process_id === id;
  const bps = ctx.bps.filter(inScope);
  const bpSet = new Set(bps.map((bp) => bp.id));

  const ids = new Set<string>();
  if (view === "pod") for (const e of ctx.employees) if (e.pod_id === id) ids.add(e.id);
  for (const bp of bps) {
    for (const o of ctx.ownersOf(bp.id)) ids.add(o);
    if (view === "brand") for (const b of ctx.backupsOf.get(bp.id) ?? []) ids.add(b);
  }
  for (const e of ctx.employees) {
    if (ids.has(e.id)) continue;
    if (ctx.days.some((d) => model.entry(e.id, d)?.extra_cover.some((b) => bpSet.has(b)))) ids.add(e.id);
  }

  const brandIds = new Set(bps.map((bp) => bp.brand_id));
  const podPeople = view === "pod" ? new Set(ctx.employees.filter((e) => e.pod_id === id).map((e) => e.id)) : null;
  return {
    bpIds: sortBps([...bpSet]),
    people: ctx.employees.filter((e) => ids.has(e.id)),
    includesIssue: (i) => {
      if (view === "pod") return (i.brand_id ? brandIds.has(i.brand_id) : false) || i.employee_ids.some((e) => podPeople!.has(e));
      if (view === "brand") return i.brand_id === id;
      return i.brand_process_id ? bpSet.has(i.brand_process_id) : false;
    },
  };
}

export function coverageState(required: number, staffed: number, backups: number): CoverageState {
  if (required === 0) return "closed";
  if (staffed < required) return "short";
  return backups > 0 ? "backup" : "owners";
}

/**
 * Text inside a coverage cell. A day covered by its owner is left blank so
 * the exceptions stand out: "B" when a backup is covering, the count when
 * it is short or more than one person is needed.
 */
export function coverageLabel(required: number, staffed: number, backups: number): string {
  const state = coverageState(required, staffed, backups);
  if (state === "closed") return "";
  if (state === "short" || required > 1) return `${staffed}/${required}`;
  return state === "backup" ? "B" : "";
}

/** The dates of a highlight range (from..to, inclusive) that fall in the month shown. */
export function highlightDays(days: ISODate[], from: string | null | undefined, to: string | null | undefined): ISODate[] {
  const ok = (v: string | null | undefined): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!ok(from)) return [];
  const end = ok(to) && to >= from ? to : from;
  return days.filter((d) => d >= from && d <= end);
}

/** Link to the roster, optionally on a view and with a date range highlighted. */
export function rosterHref(month: string, opts: { view?: RosterView; id?: string | null; from?: string | null; to?: string | null } = {}): string {
  const q = new URLSearchParams({ month });
  const view = opts.view ?? "company";
  q.set("view", view);
  if (opts.id && isScopedView(view)) q.set("id", opts.id);
  if (opts.from) {
    q.set("from", opts.from);
    if (opts.to && opts.to !== opts.from) q.set("to", opts.to);
  }
  return `/roster?${q.toString()}`;
}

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

/** People grouped by pod (pods in name order, then people without a pod), each pod's lead listed first. */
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
