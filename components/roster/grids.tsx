"use client";

import { Lock } from "lucide-react";
import type { Context } from "@/lib/engine/context";
import { formatDate, WEEKDAY_SHORT, weekdayOf } from "@/lib/engine/dates";
import type { RosterModel } from "@/lib/engine/model";
import type { Employee, ISODate } from "@/lib/engine/types";
import { coverageLabel, coverageState, groupByPod, shortBp, type IssueIndex } from "@/lib/ui/roster-view";
import { COVERAGE_META, cx, SEVERITY_META, SHIFT_LABEL, STATUS_META, STATUS_ORDER } from "@/lib/ui/status";

const dayNum = (d: ISODate) => Number(d.slice(8));

function DayHeader({ ctx, onDay, selectedDay, marked }: { ctx: Context; onDay?: (d: ISODate) => void; selectedDay?: ISODate | null; marked?: Set<ISODate> }) {
  return (
    <>
      {ctx.days.map((d) => {
        const wd = weekdayOf(d);
        const hol = ctx.holidays.get(d);
        return (
          <th key={d} scope="col" className={cx("sticky top-0 z-10 border-b border-slate-200 p-0 font-normal", marked?.has(d) ? "bg-amber-200" : wd === 0 ? "bg-slate-100" : "bg-white")}>
            <button
              type="button"
              onClick={() => onDay?.(d)}
              title={`${formatDate(d)}${hol ? ` · ${hol.name}` : ""}${marked?.has(d) ? " · highlighted" : ""} · click for the day's coverage`}
              className={cx("flex h-10 w-8 flex-col items-center justify-center text-[10px] leading-tight hover:bg-indigo-50", selectedDay === d && "bg-indigo-100")}
            >
              <span className={cx("font-medium", hol ? "text-emerald-700" : "text-slate-500")}>{WEEKDAY_SHORT[wd].slice(0, 2)}</span>
              <span className={cx("tabular-nums", hol ? "font-semibold text-emerald-700" : "text-slate-800")}>{dayNum(d)}</span>
            </button>
          </th>
        );
      })}
    </>
  );
}

function cellTitle(ctx: Context, model: RosterModel, emp: Employee, d: ISODate): string {
  const en = model.entry(emp.id, d);
  if (!en) return `${emp.name} · ${formatDate(d)} · not rostered`;
  const parts = [`${emp.name} · ${formatDate(d)} · ${STATUS_META[en.status].label}`];
  if (en.status === "WORK") {
    const own = ctx.primaryOf(emp.id).filter((bp) => ctx.required(bp, d) > 0);
    if (own.length) parts.push(`Own: ${own.map((b) => shortBp(ctx, b)).join(", ")}`);
    if (en.extra_cover.length) parts.push(`Covering: ${en.extra_cover.map((b) => shortBp(ctx, b)).join(", ")}`);
  }
  const leave = ctx.approvedLeave(emp.id, d);
  if (leave?.note) parts.push(leave.note);
  if (ctx.pendingLeave(emp.id, d)) parts.push("Pending leave request");
  if (en.is_manual) parts.push(en.locked ? "Edited by hand (locked)" : "Edited by hand");
  return parts.join("\n");
}

export function PeopleGrid({
  ctx,
  model,
  people,
  grouped = true,
  issues,
  onCell,
  onDay,
  selectedDay,
  marked,
  edited,
}: {
  ctx: Context;
  model: RosterModel;
  people: Employee[];
  grouped?: boolean;
  issues: IssueIndex;
  onCell?: (employeeId: string, date: ISODate) => void;
  onDay?: (date: ISODate) => void;
  selectedDay?: ISODate | null;
  /** Dates to highlight as a column (e.g. the days of an absence just recorded). */
  marked?: Set<ISODate>;
  edited?: Set<string>;
}) {
  const groups = grouped ? groupByPod(ctx, people) : [{ podId: "all", name: "", people }];
  return (
    <div className="print-full scroll-thin overflow-auto rounded-lg border border-slate-200 bg-white" style={{ maxHeight: "70vh" }}>
      <table className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 left-0 z-20 min-w-44 border-r border-b border-slate-200 bg-white px-3 text-left font-medium text-slate-500">
              Person
            </th>
            <DayHeader ctx={ctx} onDay={onDay} selectedDay={selectedDay} marked={marked} />
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <PodRows key={g.podId ?? "none"} ctx={ctx} model={model} group={g} showGroup={grouped} issues={issues} onCell={onCell} selectedDay={selectedDay} marked={marked} edited={edited} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PodRows({
  ctx,
  model,
  group,
  showGroup,
  issues,
  onCell,
  selectedDay,
  marked,
  edited,
}: {
  ctx: Context;
  model: RosterModel;
  group: { name: string; leadId?: string | null; people: Employee[] };
  showGroup: boolean;
  issues: IssueIndex;
  onCell?: (employeeId: string, date: ISODate) => void;
  selectedDay?: ISODate | null;
  marked?: Set<ISODate>;
  edited?: Set<string>;
}) {
  return (
    <>
      {showGroup ? (
        <tr>
          <th scope="rowgroup" colSpan={ctx.days.length + 1} className="sticky left-0 border-b border-slate-200 bg-slate-50 px-3 py-1 text-left text-[11px] font-semibold tracking-wide text-slate-600 uppercase">
            {group.name}
            {group.leadId ? <span className="ml-2 font-normal tracking-normal normal-case text-slate-500">Lead: {ctx.employeeName(group.leadId)}</span> : null}
          </th>
        </tr>
      ) : null}
      {group.people.map((emp) => {
        const owned = ctx.primaryOf(emp.id).length;
        return (
          <tr key={emp.id}>
            <th scope="row" className="sticky left-0 z-10 border-r border-b border-slate-100 bg-white px-3 py-0 text-left font-normal">
              <div className="w-40 truncate text-[12px] font-medium text-slate-800" title={emp.name}>
                {emp.name}
              </div>
              <div className="text-[10px] text-slate-500">
                {ctx.config.pods.some((p) => p.lead_id === emp.id) ? "pod lead · " : ""}
                {owned ? `owns ${owned}` : "floater"}
              </div>
            </th>
            {ctx.days.map((d) => {
              const en = model.entry(emp.id, d);
              const sev = issues.cell.get(`${emp.id}|${d}`);
              const meta = en ? STATUS_META[en.status] : null;
              const covers = en?.status === "WORK" ? en.extra_cover.length : 0;
              return (
                <td key={d} className={cx("border-b border-slate-100 p-0.5", selectedDay === d ? "bg-indigo-100" : marked?.has(d) ? "bg-amber-200" : weekdayOf(d) === 0 && "bg-slate-50")}>
                  <button
                    type="button"
                    onClick={() => onCell?.(emp.id, d)}
                    title={cellTitle(ctx, model, emp, d)}
                    className={cx(
                      "relative flex h-7 w-7 items-center justify-center rounded text-[10px] font-semibold",
                      covers > 0 ? "bg-indigo-100 text-indigo-800" : meta ? meta.cell : "bg-red-50 text-red-700",
                      sev ? SEVERITY_META[sev].ring : "ring-1 ring-slate-200/70",
                      "hover:brightness-95",
                    )}
                  >
                    {!en ? "?" : covers > 0 ? `+${covers}` : meta!.short}
                    {en?.locked ? <Lock className="absolute -top-0.5 -right-0.5 size-2.5 text-slate-500" aria-label="locked" /> : null}
                    {edited?.has(`${emp.id}|${d}`) ? <span className="absolute -bottom-0.5 -left-0.5 size-1.5 rounded-full bg-fuchsia-500" aria-label="unsaved" /> : null}
                  </button>
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );
}

export function CoverageGrid({
  ctx,
  model,
  bpIds,
  issues,
  onDay,
  selectedDay,
  marked,
  title,
}: {
  ctx: Context;
  model: RosterModel;
  bpIds: string[];
  issues: IssueIndex;
  onDay?: (date: ISODate) => void;
  selectedDay?: ISODate | null;
  marked?: Set<ISODate>;
  title?: string;
}) {
  if (bpIds.length === 0) return <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">No active brand processes here.</p>;
  return (
    <div className="print-full scroll-thin overflow-auto rounded-lg border border-slate-200 bg-white" style={{ maxHeight: "70vh" }}>
      <table className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th scope="col" className="sticky top-0 left-0 z-20 min-w-44 border-r border-b border-slate-200 bg-white px-3 text-left font-medium text-slate-500">
              {title ?? "Brand · process"}
            </th>
            <DayHeader ctx={ctx} onDay={onDay} selectedDay={selectedDay} marked={marked} />
          </tr>
        </thead>
        <tbody>
          {bpIds.map((bpId) => {
            const bp = ctx.bpById.get(bpId)!;
            const owners = ctx.ownersOf(bpId);
            return (
              <tr key={bpId}>
                <th scope="row" className="sticky left-0 z-10 border-r border-b border-slate-100 bg-white px-3 py-0 text-left font-normal">
                  <div className="w-40 truncate text-[12px] font-medium text-slate-800" title={ctx.bpLabel(bpId)}>
                    {ctx.bpLabel(bpId)}
                  </div>
                  <div className="truncate text-[10px] text-slate-500">
                    {SHIFT_LABEL[bp.shift]} · {owners.length === 1 ? "1 owner" : `${owners.length} owners`}
                  </div>
                </th>
                {ctx.days.map((d) => {
                  const req = ctx.requirement(bpId, d);
                  const staff = model.staffList(bpId, d);
                  const backups = staff.filter((s) => !ctx.isPrimary(s, bpId));
                  const sev = issues.coverage.get(`${bpId}|${d}`);
                  // Quiet when all is well, loud when it is not: a day covered by its
                  // owners is a plain green cell; only backups ("B"), shortfalls and
                  // multi-person headcounts carry text.
                  const state = coverageState(req.required, staff.length, backups.length);
                  const cls = COVERAGE_META[state].cell;
                  const label = coverageLabel(req.required, staff.length, backups.length);
                  const closed = { INACTIVE: "inactive", OVERRIDE: "closed by a date override", NOT_A_WORKING_DAY: "not a working day", PUBLIC_HOLIDAY: "public holiday" } as const;
                  const tip =
                    req.required > 0
                      ? `${ctx.bpLabel(bpId)} · ${formatDate(d)}\n${COVERAGE_META[state].label}: needs ${req.required}, has ${staff.length}${staff.length ? `: ${staff.map((s) => `${ctx.employeeName(s)}${ctx.isPrimary(s, bpId) ? "" : " (backup)"}`).join(", ")}` : ""}${absentOwners(ctx, model, bpId, d)}`
                      : `${ctx.bpLabel(bpId)} · ${formatDate(d)}\nClosed: ${req.closedReason ? closed[req.closedReason] : "closed"}`;
                  return (
                    <td key={d} className={cx("border-b border-slate-100 p-0.5", selectedDay === d ? "bg-indigo-100" : marked?.has(d) && "bg-amber-200")}>
                      <button type="button" onClick={() => onDay?.(d)} title={tip} data-coverage={state} className={cx("flex h-7 w-7 items-center justify-center rounded text-[10px] tabular-nums", cls, sev ? SEVERITY_META[sev].ring : "")}>
                        {label}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** "Owner away: Priya Nair (leave)" line for the tooltip of a cell whose owner is not working. */
function absentOwners(ctx: Context, model: RosterModel, bpId: string, d: ISODate): string {
  const away = ctx
    .ownersOf(bpId)
    .filter((o) => !model.isWorking(o, d))
    .map((o) => {
      const st = model.status(o, d);
      return `${ctx.employeeName(o)} (${st ? STATUS_META[st].label.toLowerCase() : "not rostered"})`;
    });
  return away.length ? `\nOwner away: ${away.join(", ")}` : "";
}

/** One compact legend line for a grid: `people` for the person × day grid, `coverage` for the heatmap. */
export function Legend({ kind }: { kind: "people" | "coverage" }) {
  return (
    <div className="no-print flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
      {kind === "coverage" ? (
        <>
          <LegendItem cls={COVERAGE_META.owners.cell} label="Covered" text="" />
          <LegendItem cls={COVERAGE_META.backup.cell} label="Backup covering" text="B" />
          <LegendItem cls={COVERAGE_META.short.cell} label="Short" text="0/1" />
          <LegendItem cls={COVERAGE_META.closed.cell} label="Closed" text="" />
        </>
      ) : (
        <>
          {STATUS_ORDER.filter((s) => s !== "WORK").map((s) => (
            <LegendItem key={s} cls={STATUS_META[s].cell} label={STATUS_META[s].label} text={STATUS_META[s].short} />
          ))}
          <LegendItem cls="bg-indigo-100 text-indigo-800" label="Covering others" text="+1" />
        </>
      )}
      <span className="inline-flex items-center gap-1">
        <span className="size-3.5 rounded ring-2 ring-red-500" /> Hard issue
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="size-3.5 rounded ring-2 ring-amber-400" /> Preference
      </span>
    </div>
  );
}

function LegendItem({ cls, label, text }: { cls: string; label: string; text: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cx("flex h-4 min-w-5 items-center justify-center rounded px-0.5 text-[9px] font-semibold ring-1 ring-slate-200", cls)}>{text}</span>
      {label}
    </span>
  );
}

export function EmployeeCalendar({
  ctx,
  model,
  employee,
  issues,
  onCell,
  marked,
  edited,
}: {
  ctx: Context;
  model: RosterModel;
  employee: Employee;
  issues: IssueIndex;
  onCell?: (employeeId: string, date: ISODate) => void;
  marked?: Set<ISODate>;
  edited?: Set<string>;
}) {
  const ORDER = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[640px] grid-cols-7 gap-1.5">
        {ORDER.map((wd) => (
          <div key={wd} className="px-1 text-xs font-medium text-slate-500">
            {WEEKDAY_SHORT[wd]}
          </div>
        ))}
        {ctx.weeks.map((w) =>
          ORDER.map((wd) => {
            const d = w.days.find((x) => weekdayOf(x) === wd);
            if (!d) return <div key={`${w.monday}-${wd}`} />;
            const en = model.entry(employee.id, d);
            const sev = issues.cell.get(`${employee.id}|${d}`);
            const own = en?.status === "WORK" ? ctx.primaryOf(employee.id).filter((bp) => ctx.required(bp, d) > 0) : [];
            const cover = en?.status === "WORK" ? en.extra_cover : [];
            const hol = ctx.holidays.get(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onCell?.(employee.id, d)}
                className={cx(
                  "relative flex min-h-24 flex-col items-start gap-1 rounded-lg border border-slate-200 p-2 text-left hover:border-indigo-300",
                  en ? STATUS_META[en.status].cell : "bg-red-50",
                  sev ? SEVERITY_META[sev].ring : "",
                  // An outline, so a highlighted day still shows its issue ring.
                  marked?.has(d) && "outline-3 outline-offset-1 outline-amber-400",
                )}
                data-marked={marked?.has(d) ? "" : undefined}
              >
                <div className="flex w-full items-center justify-between text-xs">
                  <span className="font-semibold tabular-nums">{dayNum(d)}</span>
                  <span className="text-[10px] font-medium">{en ? (en.status === "WORK" ? (own.length || cover.length ? "Working" : "Idle") : STATUS_META[en.status].label) : "Not rostered"}</span>
                </div>
                {hol ? <span className="text-[10px] text-emerald-700">{hol.name}</span> : null}
                <div className="flex flex-wrap gap-1">
                  {own.map((bp) => (
                    <span key={bp} className="rounded bg-slate-100 px-1 text-[10px] text-slate-700">
                      {shortBp(ctx, bp)}
                    </span>
                  ))}
                  {cover.map((bp) => (
                    <span key={bp} className="rounded bg-indigo-600 px-1 text-[10px] text-white">
                      + {shortBp(ctx, bp)}
                    </span>
                  ))}
                </div>
                {en?.locked ? <Lock className="absolute right-1.5 bottom-1.5 size-3 text-slate-400" aria-label="locked" /> : null}
                {edited?.has(`${employee.id}|${d}`) ? <span className="absolute bottom-1.5 left-1.5 size-2 rounded-full bg-fuchsia-500" aria-label="unsaved" /> : null}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}
