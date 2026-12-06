"use client";

import type { ReactNode } from "react";
import { AlertOctagon, ArrowRight, CheckCircle2, UserX } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { recordAbsenceAction } from "@/app/actions/roster";
import { applyActions } from "@/lib/engine/apply";
import { Context } from "@/lib/engine/context";
import { daysInMonth, formatDate, formatMonth, monthOf } from "@/lib/engine/dates";
import { repairRoster } from "@/lib/engine/generate";
import { diffIssues, summarizeDiff } from "@/lib/engine/impact";
import type { Action, Config, Issue, LeaveType, MonthKey, PlanNote, Roster } from "@/lib/engine/types";
import { validateRoster } from "@/lib/engine/validate";
import type { RosterRow } from "@/lib/db/types";
import { relatedIds, rosterHref, type RosterView } from "@/lib/ui/roster-view";
import { cx } from "@/lib/ui/status";
import { Badge, Button, Card, CardHeader, Field, inputClass } from "./ui";
import { NoticeBar, useAction } from "./use-action";

export interface ScenarioPrefill {
  id: string;
  title: string;
  description: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  type: LeaveType;
}

interface Preview {
  dates: string[];
  mark: { issues: Issue[]; added: Issue[]; resolved: Issue[]; brandsHit: { brand_id: string; count: number }[] };
  repair: { issues: Issue[]; added: Issue[]; resolved: Issue[]; notes: PlanNote[]; cells: number };
  hardBefore: number;
}

const hardOf = (list: Issue[]) => list.filter((i) => i.severity === "hard");

/**
 * Record an absence after the roster was made and see its impact before
 * applying it. The preview runs the same engine the server uses, in the browser.
 */
export function ChangeDesk({ month, config, roster, row, scenarios, prefill }: { month: MonthKey; config: Config; roster: Roster | null; row: RosterRow | null; scenarios: ScenarioPrefill[]; prefill: ScenarioPrefill | null }) {
  const ctx = useMemo(() => new Context(config, month), [config, month]);
  const people = useMemo(() => [...ctx.employees].sort((a, b) => a.name.localeCompare(b.name)), [ctx]);
  const days = daysInMonth(month);
  const [employeeId, setEmployeeId] = useState(prefill?.employee_id ?? people[0]?.id ?? "");
  const [start, setStart] = useState(prefill?.start_date ?? days[0]);
  const [end, setEnd] = useState(prefill?.end_date ?? days[0]);
  const [type, setType] = useState<LeaveType>(prefill?.type ?? "SICK");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"repair" | "mark">("repair");
  const { pending, notice, run } = useAction();
  /** The absence that was just applied: offers links to see it in each roster view. */
  const [applied, setApplied] = useState<{ employeeId: string; start: string; end: string } | null>(null);

  const pick = (s: ScenarioPrefill) => {
    setEmployeeId(s.employee_id);
    setStart(s.start_date);
    setEnd(s.end_date);
    setType(s.type);
    setNote("");
  };

  const valid = Boolean(employeeId) && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end >= start;
  const alreadyOut = useMemo(
    () => config.leaves.some((l) => l.employee_id === employeeId && l.status === "APPROVED" && l.start_date <= start && l.end_date >= end),
    [config.leaves, employeeId, start, end],
  );

  const preview = useMemo<Preview | null>(() => {
    if (!roster || !valid || alreadyOut) return null;
    const dates = days.filter((d) => d >= start && d <= end);
    if (dates.length === 0) return null;
    const nextConfig: Config = { ...config, leaves: [...config.leaves, { id: "preview", employee_id: employeeId, start_date: start, end_date: end, type, status: "APPROVED", note: "" }] };
    const before = validateRoster(config, roster);
    const status = type === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
    const marked = applyActions(roster, dates.map((date): Action => ({ type: "SET_STATUS", employee_id: employeeId, date, status })), { manual: true, lock: false });
    const markIssues = validateRoster(nextConfig, marked);
    const markDiff = diffIssues(before, markIssues);
    const repaired = repairRoster(nextConfig, roster);
    const repDiff = diffIssues(before, repaired.issues);
    const changed = repaired.roster.entries.filter((e) => {
      const o = roster.entries.find((x) => x.employee_id === e.employee_id && x.date === e.date);
      return !o || o.status !== e.status || o.extra_cover.join() !== e.extra_cover.join();
    }).length;
    return {
      dates,
      hardBefore: hardOf(before).length,
      mark: { issues: markIssues, added: markDiff.added, resolved: markDiff.resolved, brandsHit: summarizeDiff(markDiff).brandsHit },
      repair: { issues: repaired.issues, added: repDiff.added, resolved: repDiff.resolved, notes: repaired.notes, cells: changed },
    };
  }, [roster, valid, alreadyOut, days, start, end, config, employeeId, type]);

  const emp = ctx.employeeById.get(employeeId);
  const owns = emp ? ctx.primaryOf(emp.id) : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <CardHeader title="Record an absence" description="Someone is unavailable after the roster was made: a sick call, an emergency, an approved leave." />
          <div className="space-y-3 px-4 py-4">
            {scenarios.length ? (
              <div className="flex flex-wrap gap-1.5">
                {scenarios.map((s) => (
                  <button key={s.id} type="button" onClick={() => pick(s)} className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100" title={s.description}>
                    {s.title}
                  </button>
                ))}
              </div>
            ) : null}
            <Field label="Who">
              <select className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            {emp ? <p className="-mt-1 text-xs text-slate-500">{owns.length ? `Owns ${owns.map((b) => ctx.bpLabel(b)).join(", ")}` : "Floater: owns no brand process."}</p> : null}
            <div className="grid grid-cols-2 gap-3">
              <Field label="From">
                <input type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
              </Field>
              <Field label="To">
                <input type="date" className={inputClass} value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">
                <select className={inputClass} value={type} onChange={(e) => setType(e.target.value as LeaveType)}>
                  <option value="SICK">Sick</option>
                  <option value="PLANNED">Planned / emergency leave</option>
                  <option value="COMP_OFF">Comp-off</option>
                </select>
              </Field>
              <Field label="Note (optional)">
                <input className={inputClass} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. called in at 8am" />
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-slate-600">How to handle it</legend>
              <label className={cx("flex cursor-pointer gap-2 rounded-md p-2 ring-1", mode === "repair" ? "bg-indigo-50 ring-indigo-300" : "ring-slate-200")}>
                <input type="radio" name="mode" checked={mode === "repair"} onChange={() => setMode("repair")} className="mt-1" />
                <span className="text-sm">
                  <span className="font-medium">Re-plan automatically</span>
                  <span className="block text-xs text-slate-500">Find backups and move weekly offs with the fewest changes. Everyone else&apos;s days stay as they are.</span>
                </span>
              </label>
              <label className={cx("flex cursor-pointer gap-2 rounded-md p-2 ring-1", mode === "mark" ? "bg-indigo-50 ring-indigo-300" : "ring-slate-200")}>
                <input type="radio" name="mode" checked={mode === "mark"} onChange={() => setMode("mark")} className="mt-1" />
                <span className="text-sm">
                  <span className="font-medium">Only mark the days</span>
                  <span className="block text-xs text-slate-500">Record the absence and leave the gaps for you to resolve on the Conflicts page.</span>
                </span>
              </label>
            </fieldset>
            {!valid ? <p className="text-xs text-red-700">Choose a person and a valid date range.</p> : null}
            {alreadyOut ? <p className="text-xs text-amber-800">{emp?.name} already has approved leave covering these dates.</p> : null}
            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="primary"
                disabled={pending || !valid || alreadyOut}
                onClick={() => {
                  setApplied(null);
                  run(
                    () => recordAbsenceAction({ employee_id: employeeId, start_date: start, end_date: end, type, note, mode }),
                    (res) => {
                      if (res.ok) setApplied({ employeeId, start, end });
                    },
                  );
                }}
              >
                <UserX className="size-4" aria-hidden /> {pending ? "Applying…" : "Apply change"}
              </Button>
              {row?.status === "PUBLISHED" ? <span className="text-[11px] text-amber-800">Published roster: this creates a new version and is logged.</span> : null}
            </div>
            <NoticeBar notice={notice} />
            {applied ? <AppliedLinks ctx={ctx} month={month} applied={applied} /> : null}
          </div>
        </Card>

        <Card>
          <CardHeader title="Impact preview" description={roster ? `Computed on ${formatMonth(month)} before anything is saved.` : `There is no roster for ${formatMonth(month)} yet; the absence is still recorded as leave.`} />
          {!preview ? (
            <p className="px-4 py-6 text-sm text-slate-500">{roster ? (valid && !alreadyOut ? `No days of ${formatMonth(month)} fall in this range.` : "Fill in the form to see the impact.") : "Generate the month to preview impact."}</p>
          ) : (
            <div className="grid gap-0 md:grid-cols-2 md:divide-x divide-slate-100">
              <ImpactColumn
                title="If nobody steps in"
                subtitle={`${emp?.name} marked out on ${preview.dates.length} day(s); nothing else moves.`}
                hardBefore={preview.hardBefore}
                issues={preview.mark.issues}
                added={preview.mark.added}
                resolved={preview.mark.resolved}
                footer={
                  preview.mark.brandsHit.length ? (
                    <p className="text-xs text-slate-600">
                      Brands hit: {preview.mark.brandsHit.map((b) => `${ctx.brandById.get(b.brand_id)?.name ?? b.brand_id} (${b.count})`).join(", ")}
                    </p>
                  ) : (
                    <p className="text-xs text-emerald-700">No brand loses coverage: others already cover these days.</p>
                  )
                }
                active={mode === "mark"}
              />
              <ImpactColumn
                title="After automatic re-plan"
                subtitle={`${preview.repair.cells} cell(s) change.`}
                hardBefore={preview.hardBefore}
                issues={preview.repair.issues}
                added={preview.repair.added}
                resolved={preview.repair.resolved}
                footer={
                  preview.repair.notes.length ? (
                    <ul className="max-h-48 space-y-1 overflow-y-auto text-xs text-slate-600">
                      {preview.repair.notes.slice(0, 20).map((n, i) => (
                        <li key={i} className="flex gap-1.5">
                          <ArrowRight className="mt-0.5 size-3 shrink-0 text-indigo-500" aria-hidden />
                          <span>{n.message}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null
                }
                active={mode === "repair"}
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

/** After an absence is applied: one click to each roster view, opened on that person with the dates highlighted. */
function AppliedLinks({ ctx, month, applied }: { ctx: Context; month: MonthKey; applied: { employeeId: string; start: string; end: string } }) {
  const emp = ctx.employeeById.get(applied.employeeId);
  if (!emp) return null;
  // The roster month to open: the one on screen if the absence touches it, else the month the absence starts in.
  const days = daysInMonth(month);
  const target = applied.start <= days[days.length - 1] && applied.end >= days[0] ? month : monthOf(applied.start);
  const focus = { view: "employee" as const, id: emp.id };
  const link = (view: RosterView, id: string | null, label: string) => ({ label, href: rosterHref(target, { view, id, from: applied.start, to: applied.end }) });
  const links = [link("employee", emp.id, emp.name), link("coverage", null, "Coverage")];
  const pod = ctx.config.pods.find((p) => p.id === emp.pod_id);
  if (pod) links.push(link("pod", pod.id, pod.name));
  for (const id of (relatedIds(ctx, "brand", focus) ?? []).slice(0, 3)) links.push(link("brand", id, ctx.brandById.get(id)?.name ?? id));
  for (const id of (relatedIds(ctx, "process", focus) ?? []).slice(0, 2)) links.push(link("process", id, ctx.processById.get(id)?.name ?? id));
  links.push(link("company", null, "Whole company"));
  return (
    <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200" data-testid="applied-links">
      <div className="font-medium text-slate-800">
        {emp.name} is out {applied.start === applied.end ? formatDate(applied.start) : `${formatDate(applied.start)} – ${formatDate(applied.end)}`}. See it in the roster:
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="rounded-full bg-white px-2.5 py-1 font-medium text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50">
            {l.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

function ImpactColumn({ title, subtitle, hardBefore, issues, added, resolved, footer, active }: { title: string; subtitle: string; hardBefore: number; issues: Issue[]; added: Issue[]; resolved: Issue[]; footer: ReactNode; active: boolean }) {
  const hardAfter = hardOf(issues).length;
  const newHard = hardOf(added);
  const newSoft = added.filter((i) => i.severity === "soft");
  return (
    <div className={cx("space-y-3 px-4 py-4", active && "bg-indigo-50/40")}>
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold">
          {title} {active ? <Badge className="bg-indigo-100 text-indigo-700 ring-indigo-200">selected</Badge> : null}
        </div>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-slate-500">Hard issues</span>
        <span className="text-lg font-semibold tabular-nums">
          {hardBefore} → <span className={hardAfter > hardBefore ? "text-red-700" : hardAfter < hardBefore ? "text-emerald-700" : ""}>{hardAfter}</span>
        </span>
      </div>
      {newHard.length ? (
        <ul className="space-y-1">
          {newHard.slice(0, 6).map((i) => (
            <li key={i.key} className="flex gap-1.5 text-xs text-red-800">
              <AlertOctagon className="mt-0.5 size-3 shrink-0" aria-hidden />
              <span>
                {i.message}
                {i.details.length ? <span className="block text-[11px] text-slate-500">{i.details[0]}</span> : null}
              </span>
            </li>
          ))}
          {newHard.length > 6 ? <li className="text-xs text-slate-500">+{newHard.length - 6} more</li> : null}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="size-3.5" aria-hidden /> No new hard issues
        </p>
      )}
      {newSoft.length ? <p className="text-xs text-amber-800">{newSoft.length} new preference issue(s): {newSoft.slice(0, 2).map((i) => i.message).join(" · ")}</p> : null}
      {resolved.filter((i) => i.severity !== "info").length ? <p className="text-xs text-emerald-700">{resolved.filter((i) => i.severity !== "info").length} existing issue(s) resolved.</p> : null}
      {footer}
    </div>
  );
}
