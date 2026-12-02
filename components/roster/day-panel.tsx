"use client";

import type { Context } from "@/lib/engine/context";
import { formatDate } from "@/lib/engine/dates";
import { TIER_LABEL, type RosterModel } from "@/lib/engine/model";
import type { DayStatus, ISODate } from "@/lib/engine/types";
import { cx, STATUS_META } from "@/lib/ui/status";
import { Dialog } from "../dialog";
import { Badge } from "../ui";

/** Day drill-down: every open brand process with who covers it, and who is off. */
export function DayPanel({ ctx, model, date, bpIds, onClose, onPerson }: { ctx: Context; model: RosterModel; date: ISODate; bpIds: string[]; onClose: () => void; onPerson: (employeeId: string) => void }) {
  const open = bpIds.filter((b) => ctx.required(b, date) > 0);
  const closed = bpIds.length - open.length;
  const short = open.filter((b) => model.shortfall(b, date) > 0);
  const hol = ctx.holidays.get(date);
  const off = new Map<DayStatus, string[]>();
  for (const e of ctx.employees) {
    const st = model.status(e.id, date);
    if (!st || st === "WORK") continue;
    if (!off.has(st)) off.set(st, []);
    off.get(st)!.push(e.id);
  }
  const sorted = [...open].sort((a, b) => model.shortfall(b, date) - model.shortfall(a, date) || ctx.bpLabel(a).localeCompare(ctx.bpLabel(b)));

  return (
    <Dialog open onClose={onClose} wide title={formatDate(date)} description={`${hol ? `${hol.name} · ` : ""}${open.length} open, ${closed} closed · ${short.length ? `${short.length} short` : "all covered"}`}>
      <div className="space-y-4">
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {sorted.map((bpId) => {
            const req = ctx.required(bpId, date);
            const staff = model.staffList(bpId, date);
            const gap = req - staff.length;
            const candidates = gap > 0 ? model.backupCandidates(bpId, date).slice(0, 3) : [];
            const blockers = gap > 0 && candidates.length === 0 ? model.coverBlockers(bpId, date).slice(0, 4) : [];
            return (
              <li key={bpId} className={cx("px-3 py-2 text-sm", gap > 0 && "bg-red-50/60")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{ctx.bpLabel(bpId)}</span>
                  <span className={cx("text-xs tabular-nums", gap > 0 ? "font-semibold text-red-700" : "text-slate-600")}>
                    {staff.length}/{req}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {staff.map((s) => (
                    <button key={s} type="button" onClick={() => onPerson(s)} className="rounded bg-slate-100 px-1.5 py-0.5 text-xs hover:bg-slate-200">
                      {ctx.employeeName(s)}
                      {ctx.isPrimary(s, bpId) ? "" : " · backup"}
                    </button>
                  ))}
                  {ctx
                    .ownersOf(bpId)
                    .filter((o) => !staff.includes(o))
                    .map((o) => (
                      <span key={o} className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-900">
                        {ctx.employeeName(o)} (owner): {STATUS_META[model.status(o, date) ?? "WORK"].label.toLowerCase()}
                      </span>
                    ))}
                </div>
                {candidates.length ? (
                  <p className="mt-1 text-xs text-slate-600">
                    Could cover:{" "}
                    {candidates.map((c, i) => (
                      <span key={c.employee_id}>
                        {i ? ", " : ""}
                        <button type="button" className="font-medium text-indigo-700 hover:underline" onClick={() => onPerson(c.employee_id)}>
                          {ctx.employeeName(c.employee_id)}
                        </button>{" "}
                        ({TIER_LABEL[c.tier]})
                      </span>
                    ))}
                  </p>
                ) : null}
                {blockers.length ? <p className="mt-1 text-xs text-red-700">Nobody free: {blockers.map((b) => `${ctx.employeeName(b.employee_id)} is ${b.reason}`).join("; ")}.</p> : null}
                {gap > 0 && candidates.length === 0 && blockers.length === 0 ? <p className="mt-1 text-xs text-red-700">Nobody else is trained for this process.</p> : null}
              </li>
            );
          })}
          {sorted.length === 0 ? <li className="px-3 py-3 text-sm text-slate-500">Nothing in this view is open on this day.</li> : null}
        </ul>

        <div>
          <h3 className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">Not working</h3>
          {off.size === 0 ? <p className="text-sm text-slate-500">Everyone is working.</p> : null}
          <div className="space-y-1">
            {[...off.entries()].map(([st, ids]) => (
              <div key={st} className="flex flex-wrap items-center gap-1 text-sm">
                <Badge className={`${STATUS_META[st].cell} ring-slate-200`}>{STATUS_META[st].label}</Badge>
                {ids.map((id) => (
                  <button key={id} type="button" onClick={() => onPerson(id)} className="text-xs text-slate-700 hover:underline">
                    {ctx.employeeName(id)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
