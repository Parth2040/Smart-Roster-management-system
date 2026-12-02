"use client";

import { useState } from "react";
import type { Context } from "@/lib/engine/context";
import { formatDate } from "@/lib/engine/dates";
import { fmt, type RosterModel } from "@/lib/engine/model";
import type { Action, DayStatus, ISODate, Issue } from "@/lib/engine/types";
import { ISSUE_TITLES } from "@/lib/engine/validate";
import { cx, SEVERITY_META, SHIFT_LABEL, STATUS_META, STATUS_ORDER } from "@/lib/ui/status";
import { Dialog } from "../dialog";
import { Badge, Button, inputBase } from "../ui";

/**
 * Edit one person's day. Every click becomes an action in the unsaved draft;
 * the workspace re-validates the whole roster after each one, so the impact
 * is visible before anything is saved.
 */
export function CellEditor({
  ctx,
  model,
  employeeId,
  date,
  issues,
  onAction,
  onClose,
}: {
  ctx: Context;
  model: RosterModel;
  employeeId: string;
  date: ISODate;
  issues: Issue[];
  onAction: (a: Action) => void;
  onClose: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const emp = ctx.employeeById.get(employeeId);
  const en = model.entry(employeeId, date);
  if (!emp) return null;
  const status = en?.status;
  const week = ctx.weeks.find((w) => w.days.includes(date));
  const leave = ctx.approvedLeave(employeeId, date);
  const pending = ctx.pendingLeave(employeeId, date);

  const own = ctx.primaryOf(employeeId);
  const coverOptions = ctx.bps
    .filter((bp) => !ctx.isPrimary(employeeId, bp.id) && ctx.isSkilled(employeeId, bp.id) && ctx.required(bp.id, date) > 0)
    .map((bp) => {
      const covering = en?.extra_cover.includes(bp.id) ?? false;
      const short = model.shortfall(bp.id, date);
      const blocker = covering ? null : model.coverBlocker(employeeId, bp.id, date);
      const designated = ctx.isBackup(employeeId, bp.id);
      const samePod = ctx.brandPodOf(bp.id) === emp.pod_id;
      return { bp, covering, short, blocker, designated, samePod };
    })
    .sort((a, b) => Number(b.covering) - Number(a.covering) || b.short - a.short || Number(b.designated) - Number(a.designated) || Number(b.samePod) - Number(a.samePod) || a.bp.id.localeCompare(b.bp.id));
  const visibleCover = showAll ? coverOptions : coverOptions.slice(0, 8);
  // Stale covers (e.g. for a process that has since closed) can still be removed.
  const staleCover = (en?.extra_cover ?? []).filter((b) => !coverOptions.some((o) => o.bp.id === b));
  const cellIssues = issues.filter((i) => i.date === date && i.employee_ids.includes(employeeId));
  const moveTargets = week ? week.days.filter((d) => d !== date && model.status(employeeId, d) === "WORK") : [];

  return (
    <Dialog
      open
      onClose={onClose}
      wide
      title={`${emp.name} · ${formatDate(date)}`}
      description={`${emp.pod_id ? (ctx.podNameById.get(emp.pod_id) ?? "") + " pod · " : ""}capacity ${fmt(emp.capacity)} · load today ${fmt(model.load(employeeId, date))}`}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-5">
        {leave || pending ? (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {leave ? `Approved ${leave.type === "COMP_OFF" ? "comp-off" : leave.type === "SICK" ? "sick leave" : "leave"} ${leave.start_date} to ${leave.end_date}${leave.note ? ` (${leave.note})` : ""}.` : ""}
            {pending ? ` Pending leave request ${pending.start_date} to ${pending.end_date}.` : ""}
          </p>
        ) : null}

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Status</h3>
          <div className="flex flex-wrap gap-2">
            {STATUS_ORDER.map((s: DayStatus) => (
              <button
                key={s}
                type="button"
                onClick={() => s !== status && onAction({ type: "SET_STATUS", employee_id: employeeId, date, status: s })}
                className={cx("rounded-md px-3 py-1.5 text-sm font-medium ring-1 ring-inset", s === status ? "ring-2 ring-indigo-500 " + STATUS_META[s].cell : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-50")}
              >
                {STATUS_META[s].label}
              </button>
            ))}
          </div>
          {status === "WEEK_OFF" && moveTargets.length > 0 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-600">Move this weekly off to</span>
              <select
                className={`${inputBase} h-9 w-auto`}
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) onAction({ type: "MOVE_OFF", employee_id: employeeId, from: date, to: e.target.value });
                }}
              >
                <option value="">choose a day…</option>
                {moveTargets.map((d) => (
                  <option key={d} value={d}>
                    {formatDate(d)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Own work</h3>
          {own.length === 0 ? (
            <p className="text-sm text-slate-500">Owns no brand process (floater): only works as a backup.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {own.map((bpId) => {
                const req = ctx.required(bpId, date);
                const staff = model.staff(bpId, date);
                return (
                  <li key={bpId} className="flex items-center justify-between gap-2">
                    <span>
                      {ctx.bpLabel(bpId)} <span className="text-xs text-slate-500">({SHIFT_LABEL[ctx.bpById.get(bpId)!.shift]})</span>
                    </span>
                    {req === 0 ? <span className="text-xs text-slate-400">closed</span> : <span className={cx("text-xs tabular-nums", staff < req ? "font-semibold text-red-700" : "text-slate-600")}>{staff}/{req} staffed</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {status === "WORK" ? (
          <section>
            <h3 className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">Cover as backup</h3>
            <p className="mb-2 text-xs text-slate-500">Processes this person is trained for that are open today. Short ones first.</p>
            {coverOptions.length === 0 && staleCover.length === 0 ? <p className="text-sm text-slate-500">Nothing they are trained for is open today.</p> : null}
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {staleCover.map((bpId) => (
                <li key={bpId} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>{ctx.bpLabel(bpId)} <span className="text-xs text-slate-500">(closed or no longer valid)</span></span>
                  <Button size="sm" variant="danger" onClick={() => onAction({ type: "REMOVE_COVER", employee_id: employeeId, date, brand_process_id: bpId })}>
                    Remove
                  </Button>
                </li>
              ))}
              {visibleCover.map(({ bp, covering, short, blocker, designated, samePod }) => {
                const req = ctx.required(bp.id, date);
                const staff = model.staff(bp.id, date);
                return (
                  <li key={bp.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium">
                        {ctx.bpLabel(bp.id)}{" "}
                        {designated ? <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-200">designated backup</Badge> : samePod ? <Badge>same pod</Badge> : <Badge className="bg-amber-50 text-amber-800 ring-amber-200">other pod</Badge>}
                      </div>
                      <div className="text-xs text-slate-500">
                        {SHIFT_LABEL[bp.shift]} · effort {fmt(bp.effort)} · <span className={short > 0 ? "font-semibold text-red-700" : ""}>{staff}/{req} staffed</span>
                        {blocker ? ` · can't: ${blocker}` : ""}
                      </div>
                    </div>
                    {covering ? (
                      <Button size="sm" variant="danger" onClick={() => onAction({ type: "REMOVE_COVER", employee_id: employeeId, date, brand_process_id: bp.id })}>
                        Stop covering
                      </Button>
                    ) : (
                      <Button size="sm" variant={short > 0 && !blocker ? "primary" : "secondary"} onClick={() => onAction({ type: "ADD_COVER", employee_id: employeeId, date, brand_process_id: bp.id })} title={blocker ? `This will be flagged: ${blocker}` : undefined}>
                        Cover
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {coverOptions.length > 8 ? (
              <button type="button" className="mt-1 text-xs font-medium text-indigo-700 hover:underline" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show fewer" : `Show all ${coverOptions.length}`}
              </button>
            ) : null}
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Checks for this day</h3>
          {cellIssues.length === 0 ? (
            <p className="text-sm text-emerald-700">No rule is broken for {emp.name.split(" ")[0]} on this day.</p>
          ) : (
            <ul className="space-y-2">
              {cellIssues.map((i) => (
                <li key={i.key} className="text-sm">
                  <Badge className={SEVERITY_META[i.severity].badge}>{ISSUE_TITLES[i.code]}</Badge> <span className="text-slate-800">{i.message}</span>
                  {i.details.length ? <p className="mt-0.5 text-xs text-slate-500">{i.details.join(" ")}</p> : null}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-slate-400">Edited cells are locked, so a later regenerate keeps them. Changes stay in your draft until you save.</p>
        </section>
      </div>
    </Dialog>
  );
}
