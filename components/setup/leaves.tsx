"use client";

import { Check, Undo2 } from "lucide-react";
import { useState } from "react";
import { deleteLeaveAction, saveLeaveAction, setLeaveStatusAction } from "@/app/actions/setup";
import { formatDate } from "@/lib/engine/dates";
import type { Config, Leave, LeaveStatus, LeaveType } from "@/lib/engine/types";
import { cx } from "@/lib/ui/status";
import { Badge, Button, Card, Field, inputBase, inputClass } from "../ui";
import { NoticeBar, useAction } from "../use-action";
import { AddButton, DeleteButton, EditButton, EditDialog, td, th } from "./common";

const TYPE_LABEL: Record<LeaveType, string> = { PLANNED: "Planned", SICK: "Sick", COMP_OFF: "Comp-off" };

export function LeavesManager({ config, today }: { config: Config; today: string }) {
  const [editing, setEditing] = useState<Leave | null>(null);
  const [filter, setFilter] = useState<"all" | LeaveStatus>("all");
  const approve = useAction();
  const name = (id: string) => config.employees.find((e) => e.id === id)?.name ?? id;
  const rows = config.leaves.filter((l) => filter === "all" || l.status === filter).sort((a, b) => b.start_date.localeCompare(a.start_date));
  const pendingCount = config.leaves.filter((l) => l.status === "PENDING").length;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Leave</h2>
          <p className="text-xs text-slate-500">Approved leave is a hard fact: rosters that cover it are re-planned straight away. Pending requests are shown but don&apos;t change the roster.</p>
        </div>
        <div className="flex items-center gap-2">
          <select className={`${inputBase} h-9 w-40`} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter leave">
            <option value="all">All ({config.leaves.length})</option>
            <option value="PENDING">Pending ({pendingCount})</option>
            <option value="APPROVED">Approved</option>
          </select>
          <AddButton
            label="Add leave"
            onClick={() => setEditing({ id: "", employee_id: config.employees.find((e) => e.active)?.id ?? "", start_date: today, end_date: today, type: "PLANNED", status: "APPROVED", note: "" })}
          />
        </div>
      </div>
      <NoticeBar notice={approve.notice} className="m-3" />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th}>Person</th>
              <th className={th}>Dates</th>
              <th className={th}>Type</th>
              <th className={th}>Status</th>
              <th className={th}>Note</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((l) => (
              <tr key={l.id}>
                <td className={`${td} font-medium`}>{name(l.employee_id)}</td>
                <td className={`${td} tabular-nums`}>
                  {formatDate(l.start_date)}
                  {l.end_date !== l.start_date ? ` – ${formatDate(l.end_date)}` : ""} <span className="text-xs text-slate-400">{l.start_date.slice(0, 4)}</span>
                </td>
                <td className={td}>{TYPE_LABEL[l.type]}</td>
                <td className={td}>
                  <Badge className={cx(l.status === "APPROVED" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200")}>{l.status === "APPROVED" ? "Approved" : "Pending"}</Badge>
                </td>
                <td className={`${td} max-w-xs text-xs text-slate-600`}>{l.note}</td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  {l.status === "PENDING" ? (
                    <Button size="sm" variant="secondary" disabled={approve.pending} onClick={() => approve.run(() => setLeaveStatusAction(l.id, "APPROVED"))}>
                      <Check className="size-3.5" aria-hidden /> Approve
                    </Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={approve.pending} onClick={() => approve.run(() => setLeaveStatusAction(l.id, "PENDING"))} title="Move back to pending">
                      <Undo2 className="size-3.5" aria-hidden />
                    </Button>
                  )}
                  <EditButton onClick={() => setEditing(l)} />
                  <DeleteButton what="this leave" consequence={l.status === "APPROVED" ? "The person goes back on the roster for these days, and affected rosters are re-planned." : "The request is removed."} onConfirm={() => deleteLeaveAction(l.id)} />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-sm text-slate-500">
                  Nothing here.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {editing ? <LeaveForm key={editing.id || "new"} config={config} initial={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function LeaveForm({ config, initial, onClose }: { config: Config; initial: Leave; onClose: () => void }) {
  const [v, setV] = useState<Leave>(initial);
  const set = <K extends keyof Leave>(k: K, val: Leave[K]) => setV((x) => ({ ...x, [k]: val }));
  return (
    <EditDialog
      open
      onClose={onClose}
      title={initial.id ? "Edit leave" : "Add leave"}
      description="Saving approved leave re-plans every roster that covers these dates, with the fewest possible changes."
      onSave={() => saveLeaveAction({ ...v, id: v.id || undefined })}
    >
      <Field label="Person">
        <select className={inputClass} value={v.employee_id} onChange={(e) => set("employee_id", e.target.value)}>
          {[...config.employees]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {e.active ? "" : " (inactive)"}
              </option>
            ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="From">
          <input type="date" className={inputClass} value={v.start_date} onChange={(e) => set("start_date", e.target.value)} />
        </Field>
        <Field label="To">
          <input type="date" className={inputClass} value={v.end_date} min={v.start_date} onChange={(e) => set("end_date", e.target.value)} />
        </Field>
        <Field label="Type">
          <select className={inputClass} value={v.type} onChange={(e) => set("type", e.target.value as LeaveType)}>
            <option value="PLANNED">Planned</option>
            <option value="SICK">Sick</option>
            <option value="COMP_OFF">Comp-off</option>
          </select>
        </Field>
        <Field label="Status">
          <select className={inputClass} value={v.status} onChange={(e) => set("status", e.target.value as LeaveStatus)}>
            <option value="APPROVED">Approved</option>
            <option value="PENDING">Pending</option>
          </select>
        </Field>
      </div>
      <Field label="Note">
        <input className={inputClass} value={v.note} maxLength={200} onChange={(e) => set("note", e.target.value)} />
      </Field>
    </EditDialog>
  );
}
