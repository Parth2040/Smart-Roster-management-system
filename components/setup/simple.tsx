"use client";

import { useState, type ReactNode } from "react";
import { deleteHolidayAction, deletePodAction, deleteProcessAction, saveHolidayAction, savePodAction, saveProcessAction } from "@/app/actions/setup";
import { formatDate } from "@/lib/engine/dates";
import type { Config, Holiday, Pod, Process } from "@/lib/engine/types";
import { Card, Field, inputClass } from "../ui";
import { AddButton, DeleteButton, EditButton, EditDialog, td, th } from "./common";

function Header({ title, description, action }: { title: string; description: string; action: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
      {action}
    </div>
  );
}

// ── Pods ───────────────────────────────────────────────────────────────────

export function PodsManager({ config }: { config: Config }) {
  const [editing, setEditing] = useState<Pod | null>(null);
  return (
    <Card>
      <Header title="Pods" description="Teams that share brands and back each other up first." action={<AddButton label="Add pod" onClick={() => setEditing({ id: "", name: "", lead_id: null })} />} />
      <table className="w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className={th}>Pod</th>
            <th className={th}>Lead</th>
            <th className={th}>People</th>
            <th className={th}>Brands</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {config.pods.map((p) => (
            <tr key={p.id}>
              <td className={`${td} font-medium`}>{p.name}</td>
              <td className={td}>{config.employees.find((e) => e.id === p.lead_id)?.name ?? <span className="text-slate-400">none</span>}</td>
              <td className={`${td} tabular-nums`}>{config.employees.filter((e) => e.pod_id === p.id && e.active).length}</td>
              <td className={`${td} tabular-nums`}>{config.brands.filter((b) => b.pod_id === p.id).length}</td>
              <td className={`${td} text-right whitespace-nowrap`}>
                <EditButton onClick={() => setEditing(p)} />
                <DeleteButton what={`pod ${p.name}`} consequence="Its people and brands stay, but no longer belong to a pod (backups then come from any pod)." onConfirm={() => deletePodAction(p.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing ? <PodForm key={editing.id || "new"} config={config} initial={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function PodForm({ config, initial, onClose }: { config: Config; initial: Pod; onClose: () => void }) {
  const [name, setName] = useState(initial.name);
  const [lead, setLead] = useState(initial.lead_id ?? "");
  const members = config.employees.filter((e) => e.active && (!initial.id || e.pod_id === initial.id));
  return (
    <EditDialog open onClose={onClose} title={initial.id ? `Edit ${initial.name}` : "Add a pod"} onSave={() => savePodAction({ id: initial.id || undefined, name, lead_id: lead || null })}>
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
      </Field>
      <Field label="Lead" hint={initial.id ? "Choose from the pod's members" : "Add people to the pod first, then pick a lead"}>
        <select className={inputClass} value={lead} onChange={(e) => setLead(e.target.value)}>
          <option value="">No lead</option>
          {members.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </Field>
    </EditDialog>
  );
}

// ── Processes ──────────────────────────────────────────────────────────────

export function ProcessesManager({ config }: { config: Config }) {
  const [editing, setEditing] = useState<Process | null>(null);
  return (
    <Card>
      <Header title="Processes" description="Kinds of work a brand can need (CS, accounts, NDR, returns…). Add new ones at any time." action={<AddButton label="Add process" onClick={() => setEditing({ id: "", code: "", name: "" })} />} />
      <table className="w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className={th}>Code</th>
            <th className={th}>Name</th>
            <th className={th}>Brands using it</th>
            <th className={th}>Trained people</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {config.processes.map((p) => {
            const bps = config.brand_processes.filter((bp) => bp.process_id === p.id);
            const owners = new Set(config.assignments.filter((a) => bps.some((bp) => bp.id === a.brand_process_id)).map((a) => a.employee_id));
            const trained = config.employees.filter((e) => e.active && (e.skills.includes(p.id) || owners.has(e.id))).length;
            return (
              <tr key={p.id}>
                <td className={`${td} font-mono text-xs font-semibold`}>{p.code}</td>
                <td className={td}>{p.name}</td>
                <td className={`${td} tabular-nums`}>{bps.length}</td>
                <td className={`${td} tabular-nums`}>{trained}</td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  <EditButton onClick={() => setEditing(p)} />
                  <DeleteButton what={p.name} consequence={`Removes ${p.name} from ${bps.length} brand(s), with its assignments and skills, and its backup cover from rosters.`} onConfirm={() => deleteProcessAction(p.id)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {editing ? <ProcessForm key={editing.id || "new"} initial={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function ProcessForm({ initial, onClose }: { initial: Process; onClose: () => void }) {
  const [code, setCode] = useState(initial.code);
  const [name, setName] = useState(initial.name);
  return (
    <EditDialog open onClose={onClose} title={initial.id ? `Edit ${initial.name}` : "Add a process"} onSave={() => saveProcessAction({ id: initial.id || undefined, code, name })}>
      <Field label="Code" hint="2–8 letters or digits, e.g. CHAT">
        <input className={`${inputClass} uppercase`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} autoFocus />
      </Field>
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>
    </EditDialog>
  );
}

// ── Holidays ───────────────────────────────────────────────────────────────

export function HolidaysManager({ config }: { config: Config }) {
  const [editing, setEditing] = useState<Holiday | null>(null);
  return (
    <Card>
      <Header
        title="Public holidays"
        description="Processes with a no-holiday calendar close on these days; 365-day processes stay open. Changing a holiday re-plans the affected rosters."
        action={<AddButton label="Add holiday" onClick={() => setEditing({ id: "", date: "", name: "" })} />}
      />
      <table className="w-full text-sm">
        <thead className="bg-slate-50">
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Name</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {config.holidays.map((h) => (
            <tr key={h.id}>
              <td className={`${td} tabular-nums`}>
                {formatDate(h.date)} {h.date.slice(0, 4)}
              </td>
              <td className={td}>{h.name}</td>
              <td className={`${td} text-right whitespace-nowrap`}>
                <EditButton onClick={() => setEditing(h)} />
                <DeleteButton what={h.name} consequence="Rosters covering this date are re-planned: people who had the day off as a holiday go back on the roster." onConfirm={() => deleteHolidayAction(h.id)} />
              </td>
            </tr>
          ))}
          {config.holidays.length === 0 ? (
            <tr>
              <td colSpan={3} className="px-3 py-4 text-sm text-slate-500">
                No holidays.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {editing ? <HolidayForm key={editing.id || "new"} initial={editing} onClose={() => setEditing(null)} /> : null}
    </Card>
  );
}

function HolidayForm({ initial, onClose }: { initial: Holiday; onClose: () => void }) {
  const [date, setDate] = useState(initial.date);
  const [name, setName] = useState(initial.name);
  return (
    <EditDialog open onClose={onClose} title={initial.id ? `Edit ${initial.name}` : "Add a holiday"} onSave={() => saveHolidayAction({ id: initial.id || undefined, date, name })}>
      <Field label="Date">
        <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
      </Field>
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>
    </EditDialog>
  );
}
