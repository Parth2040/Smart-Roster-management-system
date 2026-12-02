"use client";

import { useMemo, useState } from "react";
import { deleteEmployeeAction, saveEmployeeAction } from "@/app/actions/setup";
import { Context } from "@/lib/engine/context";
import { WEEKDAY_SHORT } from "@/lib/engine/dates";
import type { Config, Employee, MonthKey } from "@/lib/engine/types";
import { cx } from "@/lib/ui/status";
import { Badge, Card, Field, inputBase, inputClass } from "../ui";
import { AddButton, DeleteButton, EditButton, EditDialog, num, td, th, WeekdayPicker } from "./common";

const blank = (podId: string | null): Employee => ({
  id: "",
  name: "",
  pod_id: podId,
  offs_per_week: 1,
  max_consecutive: 6,
  preferred_off_days: [],
  skills: [],
  capacity: 1.5,
  comp_off_balance: 0,
  active: true,
});

export function EmployeesManager({ config, month }: { config: Config; month: MonthKey }) {
  const ctx = useMemo(() => new Context(config, month), [config, month]);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [query, setQuery] = useState("");
  const rows = [...config.employees]
    .filter((e) => !query || e.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active) || (ctx.podNameById.get(a.pod_id ?? "") ?? "~").localeCompare(ctx.podNameById.get(b.pod_id ?? "") ?? "~") || a.name.localeCompare(b.name));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">People ({config.employees.filter((e) => e.active).length} active)</h2>
          <p className="text-xs text-slate-500">Owners are set per brand process on the Brands page. Skills let someone back up a process they don&apos;t own.</p>
        </div>
        <div className="flex items-center gap-2">
          <input className={`${inputBase} h-9 w-48`} placeholder="Search people" value={query} onChange={(e) => setQuery(e.target.value)} />
          <AddButton label="Add person" onClick={() => setEditing(blank(config.pods[0]?.id ?? null))} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th}>Name</th>
              <th className={th}>Pod</th>
              <th className={th}>Owns</th>
              <th className={th}>Can back up</th>
              <th className={th}>Rest rules</th>
              <th className={th}>Prefers off</th>
              <th className={th}>Capacity</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((e) => {
              const own = config.assignments.filter((a) => a.employee_id === e.id && a.role === "PRIMARY").map((a) => a.brand_process_id);
              return (
                <tr key={e.id} className={cx(!e.active && "opacity-50")}>
                  <td className={td}>
                    <div className="font-medium">{e.name}</div>
                    {!e.active ? <Badge>Inactive</Badge> : null}
                    {config.pods.some((p) => p.lead_id === e.id) ? <Badge className="bg-indigo-50 text-indigo-700 ring-indigo-200">Pod lead</Badge> : null}
                  </td>
                  <td className={td}>{e.pod_id ? ctx.podNameById.get(e.pod_id) : <span className="text-slate-400">none</span>}</td>
                  <td className={td}>
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {own.length ? own.map((b) => <Badge key={b}>{ctx.bpLabel(b)}</Badge>) : <span className="text-xs text-slate-500">floater</span>}
                    </div>
                  </td>
                  <td className={td}>
                    <span className="text-xs">{e.skills.map((s) => ctx.processById.get(s)?.code ?? s).join(", ") || "—"}</span>
                  </td>
                  <td className={`${td} text-xs`}>
                    {e.offs_per_week} off/week · max {e.max_consecutive} in a row
                  </td>
                  <td className={`${td} text-xs`}>{e.preferred_off_days.map((d) => WEEKDAY_SHORT[d]).join(", ") || "—"}</td>
                  <td className={`${td} text-xs tabular-nums`}>{e.capacity}</td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    <EditButton onClick={() => setEditing(e)} />
                    <DeleteButton what={e.name} consequence={`Deletes ${e.name} with their assignments, leave and roster rows. To keep history, edit them and untick Active instead.`} onConfirm={() => deleteEmployeeAction(e.id)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing ? <EmployeeForm key={editing.id || "new"} config={config} initial={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function EmployeeForm({ config, initial, onClose }: { config: Config; initial: Employee; onClose: () => void }) {
  const [v, setV] = useState<Employee>(initial);
  const set = <K extends keyof Employee>(k: K, val: Employee[K]) => setV((x) => ({ ...x, [k]: val }));
  return (
    <EditDialog
      open
      onClose={onClose}
      wide
      title={initial.id ? `Edit ${initial.name}` : "Add a person"}
      onSave={() => saveEmployeeAction({ ...v, id: v.id || undefined })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name">
          <input className={inputClass} value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={80} autoFocus />
        </Field>
        <Field label="Pod">
          <select className={inputClass} value={v.pod_id ?? ""} onChange={(e) => set("pod_id", e.target.value || null)}>
            <option value="">No pod</option>
            {config.pods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Weekly offs" hint="Per Monday–Sunday week">
          <input type="number" min={0} max={3} className={inputClass} value={v.offs_per_week} onChange={(e) => set("offs_per_week", num(e.target.value, 1))} />
        </Field>
        <Field label="Max working days in a row">
          <input type="number" min={1} max={13} className={inputClass} value={v.max_consecutive} onChange={(e) => set("max_consecutive", num(e.target.value, 6))} />
        </Field>
        <Field label="Daily capacity" hint="Workload units; each brand process has an effort (0.5 = half a day)">
          <input type="number" min={0.25} max={5} step={0.25} className={inputClass} value={v.capacity} onChange={(e) => set("capacity", num(e.target.value, 1.5))} />
        </Field>
        <Field label="Comp-off balance" hint="Days available at the start of the month">
          <input type="number" min={0} max={60} className={inputClass} value={v.comp_off_balance} onChange={(e) => set("comp_off_balance", num(e.target.value, 0))} />
        </Field>
      </div>
      <Field label="Preferred weekly-off days" hint="A preference: met when coverage allows">
        <WeekdayPicker value={v.preferred_off_days} onChange={(d) => set("preferred_off_days", d)} />
      </Field>
      <div>
        <div className="mb-1 text-xs font-medium text-slate-600">Can back up (skills)</div>
        <div className="flex flex-wrap gap-2">
          {config.processes.map((p) => (
            <label key={p.id} className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 text-sm ring-1 ring-slate-200">
              <input type="checkbox" checked={v.skills.includes(p.id)} onChange={(e) => set("skills", e.target.checked ? [...v.skills, p.id] : v.skills.filter((s) => s !== p.id))} />
              {p.name} <span className="text-xs text-slate-500">({p.code})</span>
            </label>
          ))}
        </div>
      </div>
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => set("active", e.target.checked)} /> Active (included in rosters)
      </label>
    </EditDialog>
  );
}
