"use client";

import { Download, Save, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { saveEditsAction } from "@/app/actions/roster";
import { applyActions } from "@/lib/engine/apply";
import { Context } from "@/lib/engine/context";
import { formatDate, WEEKDAY_SHORT, weekdayOf } from "@/lib/engine/dates";
import { diffIssues } from "@/lib/engine/impact";
import { RosterModel } from "@/lib/engine/model";
import type { Action, Config, ISODate, MonthKey, Roster } from "@/lib/engine/types";
import { ISSUE_TITLES, sortIssues, validateRoster } from "@/lib/engine/validate";
import type { RosterRow } from "@/lib/db/types";
import {
  downloadText,
  highlightDays,
  indexIssues,
  isScopedView,
  parseRosterView,
  pickSelection,
  ROSTER_VIEWS,
  rosterCsv,
  viewOptions,
  viewScope,
  type Focus,
  type RosterView,
  type ScopedView,
} from "@/lib/ui/roster-view";
import { cx, SEVERITY_META, STATUS_META } from "@/lib/ui/status";
import { PrintButton } from "../print-button";
import { Badge, Button, Card, inputBase } from "../ui";
import { NoticeBar, useAction } from "../use-action";
import { CellEditor } from "./cell-editor";
import { DayPanel } from "./day-panel";
import { CoverageGrid, EmployeeCalendar, Legend, PeopleGrid } from "./grids";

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

/**
 * The roster page: six views over one roster.
 *
 * The URL is the single source of truth for which view is open and what it
 * shows (?view=pod&id=pod-atlas), so a link from anywhere in the app always
 * lands on the view it names. (The page stays mounted while you visit other
 * pages, so anything kept only in component state would ignore such links.)
 *
 * Every view is drawn from the same roster model, so a saved change, or an
 * unsaved edit in the draft, shows in all six at once.
 */
export function RosterWorkspace({ month, config, roster, row }: { month: MonthKey; config: Config; roster: Roster; row: RosterRow }) {
  const ctx = useMemo(() => new Context(config, month), [config, month]);
  const params = useSearchParams();
  const view = parseRosterView(params.get("view"));
  const urlId = params.get("id");
  const from = params.get("from");
  const to = params.get("to");

  /**
   * The last pod / brand / process / person the user chose themselves (a
   * selector pick, a clicked cell, a link that names one). Every tab opens on
   * what belongs with it: click a person, and Pod shows their pod, Brand
   * their brand. A tab click only follows the focus; it does not replace it.
   */
  const [focus, setFocus] = useState<Focus | null>(null);
  /** The last choice made in each scoped view. */
  const [remembered, setRemembered] = useState<Partial<Record<ScopedView, string>>>({});

  const options = useMemo(() => viewOptions(ctx, view), [ctx, view]);
  const urlChoice = isScopedView(view) && urlId && options.some((o) => o.id === urlId) ? urlId : null;
  const selectedId = isScopedView(view) ? (urlChoice ?? pickSelection(ctx, view, { focus, remembered: remembered[view] })) : null;

  // A view + selection that arrives in the address (a link, Back, a reload)
  // counts as the user's choice, unless a tab click here just put it there.
  const urlKey = `${view}|${urlChoice ?? ""}`;
  const [seenKey, setSeenKey] = useState<string | null>(null);
  const [followedKey, setFollowedKey] = useState<string | null>(null);
  if (urlKey !== seenKey) {
    setSeenKey(urlKey);
    if (urlKey !== followedKey) {
      if (followedKey) setFollowedKey(null);
      if (isScopedView(view) && urlChoice) {
        setFocus({ view, id: urlChoice });
        setRemembered((m) => ({ ...m, [view]: urlChoice }));
      }
    }
  }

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
  const markedList = useMemo(() => highlightDays(ctx.days, from, to), [ctx, from, to]);
  const marked = useMemo(() => new Set(markedList), [markedList]);

  /** Update the address bar; the view re-renders from it (no server round trip). */
  const writeUrl = (v: RosterView, id: string | null, keepHighlight = true) => {
    const q = new URLSearchParams({ month, view: v });
    if (id && isScopedView(v)) q.set("id", id);
    if (keepHighlight && from) {
      q.set("from", from);
      if (to) q.set("to", to);
    }
    window.history.replaceState(null, "", `?${q.toString()}`);
  };

  /** Tab click: open the view on whatever belongs with the focus. */
  const openView = (v: RosterView) => {
    const next = isScopedView(v) ? pickSelection(ctx, v, { focus, remembered: remembered[v] }) : null;
    setFollowedKey(`${v}|${next ?? ""}`);
    writeUrl(v, next);
  };

  /** Selector: the user picks a pod / brand / process / person, which becomes the focus. */
  const pick = (v: ScopedView, id: string) => {
    setRemembered((m) => ({ ...m, [v]: id }));
    setFocus({ view: v, id });
    setFollowedKey(null);
    writeUrl(v, id);
  };

  /** Open a person's day, and make them the focus so the other tabs follow. */
  const openCell = (employeeId: string, date: ISODate) => {
    setCell({ employeeId, date });
    setFocus({ view: "employee", id: employeeId });
    setRemembered((m) => ({ ...m, employee: employeeId }));
  };

  const scope = useMemo(() => viewScope(ctx, model, view, selectedId), [ctx, model, view, selectedId]);
  const scopedIssues = useMemo(() => sortIssues(issues.filter((i) => i.severity !== "info" && scope.includesIssue(i))), [issues, scope]);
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

  const employee = view === "employee" && selectedId ? ctx.employeeById.get(selectedId) : undefined;
  const peopleHeading =
    view === "pod" ? podHeading(ctx, selectedId) : view === "brand" ? "Owners, backups and anyone covering" : view === "process" ? "Owners of this process and anyone covering" : "Everyone, by pod";
  const peopleGrid = (
    <PeopleGrid ctx={ctx} model={model} people={scope.people} issues={index} onCell={openCell} onDay={setDay} selectedDay={day} marked={marked} edited={edited} />
  );
  const coverageGrid = <CoverageGrid ctx={ctx} model={model} bpIds={scope.bpIds} issues={index} onDay={setDay} selectedDay={day} marked={marked} />;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label="Roster view">
            {ROSTER_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => openView(v.id)}
                className={cx("rounded-md px-3 py-1.5 text-sm font-medium", view === v.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}
              >
                {v.label}
              </button>
            ))}
          </div>
          {isScopedView(view) && options.length ? (
            <select aria-label={`Choose ${view}`} className={`${inputBase} h-9 w-56`} value={selectedId ?? ""} onChange={(e) => pick(view, e.target.value)}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => downloadText(`roster-${month}.csv`, rosterCsv(ctx, model))}>
            <Download className="size-3.5" aria-hidden /> CSV
          </Button>
          <PrintButton />
        </div>
      </div>

      {markedList.length > 0 ? (
        <div className="no-print flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-900 ring-1 ring-amber-200" data-testid="highlight-bar">
          <span className="size-3 rounded-sm bg-amber-300" aria-hidden />
          <span>
            Highlighting {formatDate(markedList[0])}
            {markedList.length > 1 ? ` – ${formatDate(markedList[markedList.length - 1])}` : ""} in every view.
          </span>
          <button type="button" className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-amber-100" onClick={() => writeUrl(view, selectedId, false)}>
            <X className="size-3" aria-hidden /> Clear
          </button>
        </div>
      ) : null}

      {draft.length > 0 ? (
        <Card className="no-print sticky top-14 z-30 border-fuchsia-200 bg-fuchsia-50/80 px-4 py-3 backdrop-blur md:top-2">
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
        <GridSection title={peopleHeading} hint="Click a cell to edit a day, or a date to see who covers what." legend="people">
          {peopleGrid}
        </GridSection>
      ) : null}

      {view === "coverage" ? (
        <GridSection title="Every brand process, day by day" hint="Click a cell or a date to see who covers that day." legend="coverage">
          {coverageGrid}
        </GridSection>
      ) : null}

      {view === "pod" || view === "brand" || view === "process" ? (
        <>
          <GridSection title="Coverage" legend="coverage">
            {coverageGrid}
          </GridSection>
          <GridSection title={peopleHeading} legend="people">
            {scope.people.length ? peopleGrid : <p className="text-sm text-slate-500">Nobody yet.</p>}
          </GridSection>
        </>
      ) : null}

      {view === "employee" && employee ? <EmployeeSummary ctx={ctx} model={model} employeeId={employee.id} /> : null}
      {view === "employee" && employee ? <EmployeeCalendar ctx={ctx} model={model} employee={employee} issues={index} onCell={openCell} marked={marked} edited={edited} /> : null}

      <Card className="no-print">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold">
            Issues in this view <span className="font-normal text-slate-500 tabular-nums">({scopedIssues.length})</span>
          </h2>
          <Link href={`/issues?month=${month}`} className="text-xs font-medium text-indigo-700 hover:underline">
            Fix with suggestions →
          </Link>
        </div>
        {scopedIssues.length === 0 ? (
          <p className="px-4 py-3 text-sm text-emerald-700">No hard or preference issues here.</p>
        ) : (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {scopedIssues.slice(0, 60).map((i) => (
              <li key={i.key} className="flex flex-wrap items-start gap-2 px-4 py-2 text-sm">
                <Badge className={SEVERITY_META[i.severity].badge}>{ISSUE_TITLES[i.code]}</Badge>
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left text-slate-800 hover:underline"
                  onClick={() => {
                    if (i.date && i.employee_ids.length === 1) openCell(i.employee_ids[0], i.date);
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
          onPerson={(id) => openCell(id, day)}
        />
      ) : null}
    </div>
  );
}

/** A grid with its title and legend on one line. */
function GridSection({ title, hint, legend, children }: { title: string; hint?: string; legend: "people" | "coverage"; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold text-slate-900">
          {title}
          {hint ? <span className="no-print ml-2 text-xs font-normal text-slate-500">{hint}</span> : null}
        </h2>
        <Legend kind={legend} />
      </div>
      {children}
    </section>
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
