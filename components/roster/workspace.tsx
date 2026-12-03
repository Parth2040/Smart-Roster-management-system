"use client";

import { Download, Save, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { saveEditsAction } from "@/app/actions/roster";
import { applyActions } from "@/lib/engine/apply";
import { Context } from "@/lib/engine/context";
import { formatDate, WEEKDAY_SHORT, weekdayOf } from "@/lib/engine/dates";
import { diffIssues } from "@/lib/engine/impact";
import { RosterModel } from "@/lib/engine/model";
import type { Action, Config, ISODate, MonthKey, Roster } from "@/lib/engine/types";
import { ISSUE_TITLES, sortIssues, validateRoster } from "@/lib/engine/validate";
import type { RosterRow } from "@/lib/db/types";
import { downloadText, indexIssues, rosterCsv } from "@/lib/ui/roster-view";
import { cx, SEVERITY_META, STATUS_META } from "@/lib/ui/status";
import { Badge, Button, Card, inputBase } from "../ui";
import { NoticeBar, useAction } from "../use-action";
import { CellEditor } from "./cell-editor";
import { DayPanel } from "./day-panel";
import { CoverageGrid, EmployeeCalendar, Legend, PeopleGrid } from "./grids";

export type RosterView = "company" | "coverage" | "pod" | "brand" | "process" | "employee";
export const ROSTER_VIEWS: { id: RosterView; label: string }[] = [
  { id: "company", label: "Company" },
  { id: "coverage", label: "Coverage" },
  { id: "pod", label: "Pod" },
  { id: "brand", label: "Brand" },
  { id: "process", label: "Process" },
  { id: "employee", label: "Employee" },
];

export function describeAction(ctx: Context, a: Action): string {
  const who = ctx.employeeName(a.employee_id);
  switch (a.type) {
    case "ADD_COVER":
      return `${who} covers ${ctx.bpLabel(a.brand_process_id)} on ${formatDate(a.date)}`;
    case "REMOVE_COVER":
      return `${who} stops covering ${ctx.bpLabel(a.brand_process_id)} on ${formatDate(a.date)}`;
    case "MOVE_OFF":
      return `${who}: weekly off moved ${formatDate(a.from)} → ${formatDate(a.to)}`;
    case "SET_STATUS":
      return `${who}: ${STATUS_META[a.status].label.toLowerCase()} on ${formatDate(a.date)}`;
  }
}

export function RosterWorkspace({
  month,
  config,
  roster,
  row,
  initialView,
  initialId,
}: {
  month: MonthKey;
  config: Config;
  roster: Roster;
  row: RosterRow;
  initialView: RosterView;
  initialId: string | null;
}) {
  const ctx = useMemo(() => new Context(config, month), [config, month]);
  const [view, setView] = useState<RosterView>(initialView);
  const firstOf = (v: RosterView): string | null => {
    if (v === "pod") return config.pods[0]?.id ?? null;
    if (v === "brand") return [...config.brands].sort((a, b) => a.name.localeCompare(b.name))[0]?.id ?? null;
    if (v === "process") return config.processes[0]?.id ?? null;
    if (v === "employee") return [...ctx.employees].sort((a, b) => a.name.localeCompare(b.name))[0]?.id ?? null;
    return null;
  };
  const [ids, setIds] = useState<Partial<Record<RosterView, string>>>(() => (initialId ? { [initialView]: initialId } : {}));
  const selectedId = ids[view] ?? firstOf(view);

  const [draft, setDraft] = useState<Action[]>([]);
  const [cell, setCell] = useState<{ employeeId: string; date: ISODate } | null>(null);
  const [day, setDay] = useState<ISODate | null>(null);
  const [confirmRisk, setConfirmRisk] = useState(false);
  const { pending, notice, run } = useAction();

  // Unsaved edits live only in this tab: ask before the page is closed or reloaded.
  useEffect(() => {
    if (draft.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft.length]);

  const working = useMemo(() => (draft.length ? applyActions(roster, draft) : roster), [roster, draft]);
  const model = useMemo(() => new RosterModel(ctx, working.entries, working.prev_tail ?? []), [ctx, working]);
  const baseIssues = useMemo(() => validateRoster(config, roster), [config, roster]);
  const issues = useMemo(() => (draft.length ? validateRoster(config, working) : baseIssues), [config, working, draft.length, baseIssues]);
  const index = useMemo(() => indexIssues(issues), [issues]);
  const diff = useMemo(() => diffIssues(baseIssues, issues), [baseIssues, issues]);
  const edited = useMemo(() => {
    const s = new Set<string>();
    for (const a of draft) {
      if (a.type === "MOVE_OFF") {
        s.add(`${a.employee_id}|${a.from}`);
        s.add(`${a.employee_id}|${a.to}`);
      } else s.add(`${a.employee_id}|${a.date}`);
    }
    return s;
  }, [draft]);

  const syncUrl = (v: RosterView, id: string | null) => {
    const q = new URLSearchParams({ month, view: v });
    if (id && v !== "company" && v !== "coverage") q.set("id", id);
    window.history.replaceState(null, "", `?${q.toString()}`);
  };
  const choose = (v: RosterView, id?: string) => {
    setView(v);
    const next = id ?? ids[v] ?? firstOf(v);
    if (id) setIds((m) => ({ ...m, [v]: id }));
    syncUrl(v, next);
  };

  // ── Scope of the current view ──────────────────────────────────────────
  const scope = useMemo(() => {
    const allBps = ctx.bps.map((b) => b.id);
    const sortBps = (list: string[]) => [...list].sort((a, b) => ctx.bpLabel(a).localeCompare(ctx.bpLabel(b)));
    if (view === "pod" && selectedId) {
      const brands = new Set(config.brands.filter((b) => b.pod_id === selectedId).map((b) => b.id));
      const leadId = ctx.config.pods.find((p) => p.id === selectedId)?.lead_id;
      const people = ctx.employees.filter((e) => e.pod_id === selectedId).sort((a, b) => Number(b.id === leadId) - Number(a.id === leadId));
      const peopleIds = new Set(people.map((p) => p.id));
      return {
        bpIds: sortBps(ctx.bps.filter((b) => brands.has(b.brand_id)).map((b) => b.id)),
        people,
        issueFilter: (i: (typeof issues)[number]) => (i.brand_id ? brands.has(i.brand_id) : false) || i.employee_ids.some((e) => peopleIds.has(e)),
      };
    }
    if (view === "brand" && selectedId) {
      const bpIds = sortBps(ctx.bps.filter((b) => b.brand_id === selectedId).map((b) => b.id));
      const ids = new Set<string>();
      for (const bp of bpIds) {
        for (const o of ctx.ownersOf(bp)) ids.add(o);
        for (const b of ctx.backupsOf.get(bp) ?? []) ids.add(b);
      }
      for (const e of ctx.employees) for (const d of ctx.days) if (model.entry(e.id, d)?.extra_cover.some((b) => bpIds.includes(b))) ids.add(e.id);
      return { bpIds, people: ctx.employees.filter((e) => ids.has(e.id)), issueFilter: (i: (typeof issues)[number]) => i.brand_id === selectedId };
    }
    if (view === "process" && selectedId) {
      const bpIds = sortBps(ctx.bps.filter((b) => b.process_id === selectedId).map((b) => b.id));
      const owners = new Set(bpIds.flatMap((b) => ctx.ownersOf(b)));
      return {
        bpIds,
        people: ctx.employees.filter((e) => owners.has(e.id)),
        issueFilter: (i: (typeof issues)[number]) => (i.brand_process_id ? ctx.bpById.get(i.brand_process_id)?.process_id === selectedId : false),
      };
    }
    if (view === "employee" && selectedId) {
      return { bpIds: ctx.primaryOf(selectedId), people: ctx.employees.filter((e) => e.id === selectedId), issueFilter: (i: (typeof issues)[number]) => i.employee_ids.includes(selectedId) };
    }
    return { bpIds: sortBps(allBps), people: ctx.employees, issueFilter: () => true };
  }, [view, selectedId, ctx, config.brands, model]);

  const scopedIssues = useMemo(() => sortIssues(issues.filter((i) => i.severity !== "info" && scope.issueFilter(i))), [issues, scope]);
  const hardNow = issues.filter((i) => i.severity === "hard").length;
  const hardBefore = baseIssues.filter((i) => i.severity === "hard").length;
  const addedHard = diff.added.filter((i) => i.severity === "hard");

  const save = (acknowledged: boolean) => {
    const lines = draft.map((a) => describeAction(ctx, a));
    const summary = lines.length === 1 ? lines[0] : `${lines.length} edits: ${lines.slice(0, 2).join("; ")}${lines.length > 2 ? "; …" : ""}`;
    run(
      () => saveEditsAction({ month, actions: draft, summary: summary.slice(0, 200), acknowledged }),
      (res) => {
        if (res.ok) {
          setDraft([]);
          setConfirmRisk(false);
        }
      },
    );
  };

  const options =
    view === "pod"
      ? config.pods.map((p) => ({ id: p.id, name: p.name }))
      : view === "brand"
        ? [...config.brands].filter((b) => b.active).sort((a, b) => a.name.localeCompare(b.name)).map((b) => ({ id: b.id, name: b.name }))
        : view === "process"
          ? config.processes.map((p) => ({ id: p.id, name: `${p.name} (${p.code})` }))
          : view === "employee"
            ? [...ctx.employees].sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ id: e.id, name: e.name }))
            : [];

  const employee = view === "employee" && selectedId ? ctx.employeeById.get(selectedId) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Roster view">
            {ROSTER_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => choose(v.id)}
                className={cx("rounded-md px-3 py-1.5 text-sm font-medium", view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
              >
                {v.label}
              </button>
            ))}
          </div>
          {options.length ? (
            <select aria-label={`Choose ${view}`} className={`${inputBase} h-9 w-56`} value={selectedId ?? ""} onChange={(e) => choose(view, e.target.value)}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => downloadText(`roster-${month}.csv`, rosterCsv(ctx, model))}>
            <Download className="size-3.5" aria-hidden /> Export CSV
          </Button>
        </div>
      </div>

      {draft.length > 0 ? (
        <Card className="sticky top-14 z-30 border-fuchsia-200 bg-fuchsia-50/80 px-4 py-3 backdrop-blur md:top-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-sm">
              <div className="font-medium text-slate-900">
                {draft.length} unsaved edit{draft.length === 1 ? "" : "s"} · hard issues {hardBefore} → <span className={hardNow > hardBefore ? "text-red-700" : hardNow < hardBefore ? "text-emerald-700" : ""}>{hardNow}</span>
                {diff.resolved.length ? <span className="text-emerald-700"> · {diff.resolved.length} resolved</span> : null}
                {diff.added.length ? <span className="text-red-700"> · {diff.added.length} new</span> : null}
              </div>
              {addedHard.length ? <div className="mt-0.5 text-xs text-red-700">New: {addedHard.slice(0, 2).map((i) => i.message).join(" · ")}{addedHard.length > 2 ? ` · +${addedHard.length - 2} more` : ""}</div> : null}
              {row.status === "PUBLISHED" ? <div className="mt-0.5 text-xs text-amber-800">This roster is published. Saving creates version {row.version + 1} and is logged as a post-publish change.</div> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => setDraft((d) => d.slice(0, -1))} disabled={pending}>
                <Undo2 className="size-3.5" aria-hidden /> Undo
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft([])} disabled={pending}>
                <Trash2 className="size-3.5" aria-hidden /> Discard
              </Button>
              {addedHard.length && !confirmRisk ? (
                <Button size="sm" variant="danger" onClick={() => setConfirmRisk(true)} disabled={pending}>
                  Save anyway…
                </Button>
              ) : (
                <Button size="sm" variant="primary" onClick={() => save(addedHard.length > 0)} disabled={pending}>
                  <Save className="size-3.5" aria-hidden /> {pending ? "Saving…" : addedHard.length ? `Confirm: save with ${addedHard.length} new hard issue(s)` : "Save changes"}
                </Button>
              )}
            </div>
          </div>
        </Card>
      ) : null}
      <NoticeBar notice={notice} />

      {view === "company" ? (
        <>
          <Legend />
          <PeopleGrid ctx={ctx} model={model} people={scope.people} issues={index} onCell={(e, d) => setCell({ employeeId: e, date: d })} onDay={setDay} selectedDay={day} edited={edited} />
        </>
      ) : null}

      {view === "coverage" ? (
        <>
          <Legend coverage />
          <CoverageGrid ctx={ctx} model={model} bpIds={scope.bpIds} issues={index} onDay={setDay} selectedDay={day} />
        </>
      ) : null}

      {view === "pod" || view === "brand" || view === "process" ? (
        <>
          <Legend coverage />
          <CoverageGrid ctx={ctx} model={model} bpIds={scope.bpIds} issues={index} onDay={setDay} selectedDay={day} />
          <h3 className="pt-2 text-sm font-semibold text-slate-900">{view === "brand" ? "Owners, backups and anyone who covered" : view === "process" ? "Owners of this process" : podHeading(ctx, selectedId)}</h3>
          {scope.people.length ? (
            <PeopleGrid ctx={ctx} model={model} people={scope.people} grouped={view !== "pod"} issues={index} onCell={(e, d) => setCell({ employeeId: e, date: d })} onDay={setDay} selectedDay={day} edited={edited} />
          ) : (
            <p className="text-sm text-slate-500">Nobody yet.</p>
          )}
        </>
      ) : null}

      {view === "employee" && employee ? <EmployeeSummary ctx={ctx} model={model} employeeId={employee.id} /> : null}
      {view === "employee" && employee ? <EmployeeCalendar ctx={ctx} model={model} employee={employee} issues={index} onCell={(e, d) => setCell({ employeeId: e, date: d })} edited={edited} /> : null}

      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold">Issues in this view</h2>
          <Link href={`/issues?month=${month}`} className="text-xs font-medium text-indigo-700 hover:underline">
            Fix with suggestions →
          </Link>
        </div>
        {scopedIssues.length === 0 ? (
          <p className="px-4 py-4 text-sm text-emerald-700">No hard or preference issues here.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {scopedIssues.slice(0, 60).map((i) => (
              <li key={i.key} className="flex flex-wrap items-start gap-2 px-4 py-2 text-sm">
                <Badge className={SEVERITY_META[i.severity].badge}>{ISSUE_TITLES[i.code]}</Badge>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left text-slate-800 hover:underline"
                  onClick={() => {
                    if (i.date && i.employee_ids.length === 1) setCell({ employeeId: i.employee_ids[0], date: i.date });
                    else if (i.date) setDay(i.date);
                  }}
                >
                  {i.message}
                </button>
                {!draft.length ? (
                  <Link href={`/issues?month=${month}&issue=${encodeURIComponent(i.key)}`} className="text-xs font-medium text-indigo-700 hover:underline">
                    Suggestions
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {cell ? (
        <CellEditor
          ctx={ctx}
          model={model}
          employeeId={cell.employeeId}
          date={cell.date}
          issues={issues}
          onAction={(a) => setDraft((d) => [...d, a])}
          onClose={() => setCell(null)}
        />
      ) : null}
      {day && !cell ? (
        <DayPanel
          ctx={ctx}
          model={model}
          date={day}
          bpIds={view === "company" ? ctx.bps.map((b) => b.id) : scope.bpIds}
          onClose={() => setDay(null)}
          onPerson={(id) => setCell({ employeeId: id, date: day })}
        />
      ) : null}
    </div>
  );
}

function EmployeeSummary({ ctx, model, employeeId }: { ctx: Context; model: RosterModel; employeeId: string }) {
  const emp = ctx.employeeById.get(employeeId)!;
  const counts = { WORK: 0, WEEK_OFF: 0, LEAVE: 0, COMP_OFF: 0, HOLIDAY: 0 };
  let backupDays = 0;
  let sundaysOff = 0;
  for (const d of ctx.days) {
    const en = model.entry(employeeId, d);
    if (!en) continue;
    counts[en.status]++;
    if (en.status === "WORK" && en.extra_cover.length) backupDays++;
    if (en.status === "WEEK_OFF" && weekdayOf(d) === 0) sundaysOff++;
  }
  const runs = model.workRuns(employeeId);
  const longest = runs.reduce((m, r) => Math.max(m, r.length), 0);
  const own = ctx.primaryOf(employeeId);
  return (
    <Card className="px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-base font-semibold">{emp.name}</div>
          <div className="text-xs text-slate-500">
            {emp.pod_id ? `${ctx.podNameById.get(emp.pod_id)} pod` : "No pod"} · {emp.offs_per_week} off/week · max {emp.max_consecutive} days in a row
            {emp.preferred_off_days.length ? ` · prefers ${emp.preferred_off_days.map((d) => WEEKDAY_SHORT[d]).join("/")} off` : ""}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            {own.length ? own.map((b) => <Badge key={b}>{ctx.bpLabel(b)}</Badge>) : <Badge>Floater</Badge>}
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-x-6 gap-y-1 text-sm sm:grid-cols-6">
          <Metric label="Working" value={counts.WORK} />
          <Metric label="Weekly offs" value={counts.WEEK_OFF} />
          <Metric label="Leave" value={counts.LEAVE + counts.COMP_OFF} />
          <Metric label="Sundays off" value={sundaysOff} />
          <Metric label="Backup days" value={backupDays} />
          <Metric label="Longest run" value={longest} />
        </dl>
      </div>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function podHeading(ctx: Context, podId: string | null): string {
  const leadId = ctx.config.pods.find((p) => p.id === podId)?.lead_id;
  return leadId ? `People in this pod · Lead: ${ctx.employeeName(leadId)}` : "People in this pod";
}
