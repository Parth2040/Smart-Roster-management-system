"use client";

import { ArrowLeft, ChevronRight, Plus, UserMinus, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { deleteBrandAction, deleteBrandProcessAction, saveBrandAction, saveBrandProcessAction, setAssignmentAction } from "@/app/actions/setup";
import { applyPreset, CALENDAR_RULE_LABELS, MON_TO_SAT } from "@/lib/engine/calendar";
import { isISODate, WEEKDAY_CODES, WEEKDAY_SHORT } from "@/lib/engine/dates";
import type { Brand, BrandProcess, CalendarRule, Config, Shift } from "@/lib/engine/types";
import { cx, SHIFT_LABEL } from "@/lib/ui/status";
import { Badge, Button, Card, Field, inputBase, inputClass } from "../ui";
import { NoticeBar, useAction } from "../use-action";
import { AddButton, DeleteButton, EditDialog, num, td, th, WeekdayPicker } from "./common";

const RULES: CalendarRule[] = ["ALL_365", "NO_PH", "NO_SUN_PH", "CUSTOM"];
const RULE_SHORT: Record<CalendarRule, string> = { ALL_365: "365", NO_PH: "No PH", NO_SUN_PH: "No Sun/PH", CUSTOM: "Custom" };

// ── Brand list ─────────────────────────────────────────────────────────────

export function BrandsManager({ config }: { config: Config }) {
  const [adding, setAdding] = useState(false);
  const name = (id: string) => config.employees.find((e) => e.id === id)?.name ?? id;
  const brands = [...config.brands].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const single = brands.filter((b) => {
    const owners = new Set(config.assignments.filter((a) => a.role === "PRIMARY" && config.brand_processes.some((bp) => bp.id === a.brand_process_id && bp.brand_id === b.id)).map((a) => a.employee_id));
    return owners.size === 1;
  }).length;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold">Brands ({brands.length})</h2>
          <p className="text-xs text-slate-500">
            {single} of {brands.length} brands are run by a single person. Open a brand to set each process&apos;s calendar, staffing and owners.
          </p>
        </div>
        <AddButton label="Add brand" onClick={() => setAdding(true)} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={th}>Brand</th>
              <th className={th}>Pod</th>
              <th className={th}>Processes (calendar · min staff)</th>
              <th className={th}>People</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {brands.map((b) => {
              const bps = config.brand_processes.filter((bp) => bp.brand_id === b.id);
              const owners = [...new Set(config.assignments.filter((a) => a.role === "PRIMARY" && bps.some((bp) => bp.id === a.brand_process_id)).map((a) => a.employee_id))];
              return (
                <tr key={b.id} className={cx(!b.active && "opacity-50")}>
                  <td className={td}>
                    <Link href={`/setup/brands/${b.id}`} className="font-medium hover:underline">
                      {b.name}
                    </Link>
                    {!b.active ? <Badge>Inactive</Badge> : null}
                  </td>
                  <td className={td}>{config.pods.find((p) => p.id === b.pod_id)?.name ?? <span className="text-slate-400">none</span>}</td>
                  <td className={td}>
                    <div className="flex flex-wrap gap-1">
                      {bps.map((bp) => (
                        <Badge key={bp.id} className={cx(bp.active ? "bg-slate-100 text-slate-700 ring-slate-200" : "bg-white text-slate-400 ring-slate-200 line-through")}>
                          {config.processes.find((p) => p.id === bp.process_id)?.code} · {RULE_SHORT[bp.calendar_rule]} · {bp.min_staff}
                        </Badge>
                      ))}
                      {bps.length === 0 ? <span className="text-xs text-red-700">No processes yet</span> : null}
                    </div>
                  </td>
                  <td className={`${td} text-xs`}>{owners.length ? owners.map(name).join(", ") : <span className="text-red-700">No owner</span>}</td>
                  <td className={`${td} text-right`}>
                    <Link href={`/setup/brands/${b.id}`} className="inline-flex items-center text-xs font-medium text-indigo-700 hover:underline">
                      Open <ChevronRight className="size-3.5" aria-hidden />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {adding ? <BrandForm config={config} initial={{ id: "", name: "", pod_id: config.pods[0]?.id ?? null, active: true }} onClose={() => setAdding(false)} /> : null}
    </Card>
  );
}

function BrandForm({ config, initial, onClose }: { config: Config; initial: Brand; onClose: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <EditDialog open onClose={onClose} title={initial.id ? `Edit ${initial.name}` : "Add a brand"} onSave={() => saveBrandAction({ ...v, id: v.id || undefined })}>
      <Field label="Name">
        <input className={inputClass} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={80} autoFocus />
      </Field>
      <Field label="Pod" hint="Backups come from this pod first">
        <select className={inputClass} value={v.pod_id ?? ""} onChange={(e) => setV({ ...v, pod_id: e.target.value || null })}>
          <option value="">No pod</option>
          {config.pods.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <label className="inline-flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Active
      </label>
    </EditDialog>
  );
}

// ── Brand detail ───────────────────────────────────────────────────────────

export function BrandDetail({ config, brandId }: { config: Config; brandId: string }) {
  const brand = config.brands.find((b) => b.id === brandId);
  const [editing, setEditing] = useState(false);
  const add = useAction();
  const [newProcess, setNewProcess] = useState("");
  if (!brand) {
    return (
      <Card className="p-6 text-sm">
        This brand no longer exists.{" "}
        <Link href="/setup/brands" className="text-indigo-700 hover:underline">
          Back to brands
        </Link>
      </Card>
    );
  }
  const bps = config.brand_processes.filter((bp) => bp.brand_id === brand.id).sort((a, b) => a.process_id.localeCompare(b.process_id));
  const unused = config.processes.filter((p) => !bps.some((bp) => bp.process_id === p.id));
  const pod = config.pods.find((p) => p.id === brand.pod_id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/setup/brands" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
            <ArrowLeft className="size-3" aria-hidden /> All brands
          </Link>
          <h2 className="mt-1 text-lg font-semibold">
            {brand.name} {!brand.active ? <Badge>Inactive</Badge> : null}
          </h2>
          <p className="text-sm text-slate-500">{pod ? `${pod.name} pod` : "No pod"} · each process below has its own calendar, staffing and owners.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setEditing(true)}>
            Edit brand
          </Button>
          <DeleteButton label="Delete brand" what={brand.name} consequence={`Deletes ${brand.name}, its ${bps.length} process calendar(s) and assignments, and any backup cover for it in rosters.`} onConfirm={() => deleteBrandAction(brand.id)} />
        </div>
      </div>

      {bps.map((bp) => (
        <BrandProcessCard key={bp.id} config={config} bp={bp} />
      ))}

      <Card className="flex flex-wrap items-end gap-2 px-4 py-3">
        <Field label="Add a process to this brand" className="w-64">
          <select className={inputClass} value={newProcess} onChange={(e) => setNewProcess(e.target.value)}>
            <option value="">Choose a process…</option>
            {unused.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
        </Field>
        <Button
          variant="primary"
          disabled={!newProcess || add.pending}
          onClick={() =>
            add.run(
              () =>
                saveBrandProcessAction({
                  brand_id: brand.id,
                  process_id: newProcess,
                  calendar_rule: "NO_SUN_PH",
                  working_days: MON_TO_SAT,
                  open_on_holidays: false,
                  min_staff: 1,
                  day_overrides: {},
                  shift: "GENERAL",
                  effort: 0.5,
                  active: true,
                }),
              (res) => res.ok && setNewProcess(""),
            )
          }
        >
          <Plus className="size-4" aria-hidden /> Add
        </Button>
        {unused.length === 0 ? <span className="text-xs text-slate-500">This brand already has every process. Add new kinds of work under Processes.</span> : null}
        <NoticeBar notice={add.notice} className="w-full" />
      </Card>

      {editing ? <BrandForm config={config} initial={brand} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

function BrandProcessCard({ config, bp }: { config: Config; bp: BrandProcess }) {
  const proc = config.processes.find((p) => p.id === bp.process_id);
  const [v, setV] = useState<BrandProcess>(bp);
  const save = useAction();
  const dirty = JSON.stringify(v) !== JSON.stringify(bp);
  const set = <K extends keyof BrandProcess>(k: K, val: BrandProcess[K]) => setV((x) => ({ ...x, [k]: val }));
  const setRule = (rule: CalendarRule) => setV((x) => ({ ...x, calendar_rule: rule, ...applyPreset(rule, x) }));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">{proc?.name ?? bp.process_id}</h3>
          <Badge>{proc?.code}</Badge>
          {!bp.active ? <Badge>Inactive</Badge> : null}
        </div>
        <DeleteButton what={`${proc?.name ?? "this process"} for this brand`} consequence="Removes this process calendar and its owners/backups. Rosters lose any backup cover for it." onConfirm={() => deleteBrandProcessAction(bp.id)} />
      </div>
      <div className="grid gap-5 p-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Operating calendar">
            <select className={inputClass} value={v.calendar_rule} onChange={(e) => setRule(e.target.value as CalendarRule)}>
              {RULES.map((r) => (
                <option key={r} value={r}>
                  {CALENDAR_RULE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Working days" hint={v.calendar_rule === "CUSTOM" ? "Pick the days this process runs" : "Set by the calendar above; choose Custom to change"}>
            <WeekdayPicker value={v.working_days} onChange={(d) => set("working_days", d)} disabled={v.calendar_rule !== "CUSTOM"} />
          </Field>
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.open_on_holidays} disabled={v.calendar_rule !== "CUSTOM"} onChange={(e) => set("open_on_holidays", e.target.checked)} /> Open on public holidays
          </label>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Min staff">
              <input type="number" min={0} max={20} className={inputClass} value={v.min_staff} onChange={(e) => set("min_staff", num(e.target.value, 1))} />
            </Field>
            <Field label="Shift">
              <select className={inputClass} value={v.shift} onChange={(e) => set("shift", e.target.value as Shift)}>
                {(Object.keys(SHIFT_LABEL) as Shift[]).map((s) => (
                  <option key={s} value={s}>
                    {SHIFT_LABEL[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Effort" hint="Share of a day">
              <input type="number" min={0.05} max={5} step={0.05} className={inputClass} value={v.effort} onChange={(e) => set("effort", num(e.target.value, 0.5))} />
            </Field>
          </div>
          <OverridesEditor value={v.day_overrides} onChange={(o) => set("day_overrides", o)} />
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.active} onChange={(e) => set("active", e.target.checked)} /> Active
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={!dirty || save.pending}
              onClick={() => save.run(() => saveBrandProcessAction({ ...v }))}
            >
              {save.pending ? "Saving…" : "Save calendar"}
            </Button>
            {dirty ? (
              <Button size="sm" variant="ghost" onClick={() => setV(bp)}>
                Reset
              </Button>
            ) : null}
          </div>
          <NoticeBar notice={save.notice} />
        </div>
        <AssignmentEditor config={config} bp={bp} />
      </div>
    </Card>
  );
}

function OverridesEditor({ value, onChange }: { value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  const [key, setKey] = useState("SAT");
  const [date, setDate] = useState("");
  const [count, setCount] = useState(2);
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  const k = key === "DATE" ? date : key;
  const valid = key === "DATE" ? isISODate(date) : (WEEKDAY_CODES as readonly string[]).includes(key);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-600">Day overrides</div>
      <p className="mb-2 text-[11px] text-slate-500">Change headcount on a weekday (e.g. 3 on Saturdays) or a date. A date set to 0 closes that day; a date above 0 opens it even if normally closed.</p>
      <div className="flex flex-wrap gap-1">
        {entries.map(([kk, n]) => (
          <span key={kk} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs">
            {kk.length === 3 ? WEEKDAY_SHORT[WEEKDAY_CODES.indexOf(kk as (typeof WEEKDAY_CODES)[number])] : kk}: {n === 0 ? "closed" : n}
            <button
              type="button"
              aria-label={`Remove override ${kk}`}
              onClick={() => {
                const next = { ...value };
                delete next[kk];
                onChange(next);
              }}
              className="text-slate-500 hover:text-red-600"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        {entries.length === 0 ? <span className="text-xs text-slate-400">None</span> : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select className={`${inputBase} h-9 w-28`} value={key} onChange={(e) => setKey(e.target.value)} aria-label="Override day">
          {WEEKDAY_CODES.map((c, i) => (
            <option key={c} value={c}>
              {WEEKDAY_SHORT[i]}
            </option>
          ))}
          <option value="DATE">A date…</option>
        </select>
        {key === "DATE" ? <input type="date" className={`${inputBase} h-9 w-40`} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Override date" /> : null}
        <input type="number" min={0} max={20} className={`${inputBase} h-9 w-20`} value={count} onChange={(e) => setCount(num(e.target.value, 0))} aria-label="Headcount" />
        <Button size="sm" disabled={!valid} onClick={() => onChange({ ...value, [k]: Math.max(0, Math.min(20, Math.round(count))) })}>
          Add
        </Button>
      </div>
    </div>
  );
}

function AssignmentEditor({ config, bp }: { config: Config; bp: BrandProcess }) {
  const act = useAction();
  const [person, setPerson] = useState("");
  const [role, setRole] = useState<"PRIMARY" | "BACKUP">("PRIMARY");
  const name = (id: string) => config.employees.find((e) => e.id === id)?.name ?? id;
  const rows = config.assignments.filter((a) => a.brand_process_id === bp.id);
  const owners = rows.filter((a) => a.role === "PRIMARY");
  const backups = rows.filter((a) => a.role === "BACKUP");
  const assigned = new Set(rows.map((a) => a.employee_id));
  const proc = config.processes.find((p) => p.id === bp.process_id);
  const brand = config.brands.find((b) => b.id === bp.brand_id);
  const candidates = config.employees.filter((e) => e.active && !assigned.has(e.id)).sort((a, b) => Number(b.pod_id === brand?.pod_id) - Number(a.pod_id === brand?.pod_id) || a.name.localeCompare(b.name));
  const trained = config.employees.filter((e) => e.active && !assigned.has(e.id) && e.skills.includes(bp.process_id));

  const renderList = (title: string, list: typeof rows, empty: string) => (
    <div>
      <div className="text-xs font-medium text-slate-600">{title}</div>
      <ul className="mt-1 space-y-1">
        {list.map((a) => (
          <li key={a.id} className="flex items-center justify-between rounded-md bg-slate-50 px-2 py-1 text-sm">
            <span>{name(a.employee_id)}</span>
            <Button size="sm" variant="ghost" disabled={act.pending} aria-label={`Remove ${name(a.employee_id)}`} onClick={() => act.run(() => setAssignmentAction({ employee_id: a.employee_id, brand_process_id: bp.id, role: null }))}>
              <UserMinus className="size-3.5 text-slate-500" aria-hidden />
            </Button>
          </li>
        ))}
        {list.length === 0 ? <li className="text-xs text-slate-500">{empty}</li> : null}
      </ul>
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 p-3">
      {renderList("Owners (primary)", owners, "No owner: this process can't be covered.")}
      {renderList("Designated backups", backups, "None: backups are found by skill, same pod first.")}
      <p className="text-[11px] text-slate-500">
        Also trained for {proc?.code ?? "this process"}: {trained.length ? trained.map((e) => e.name).join(", ") : "nobody else"}.
      </p>
      <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        <Field label="Add person" className="min-w-40 flex-1">
          <select className={inputClass} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Choose…</option>
            {candidates.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
                {e.pod_id === brand?.pod_id ? "" : ` (${config.pods.find((p) => p.id === e.pod_id)?.name ?? "no pod"})`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="As">
          <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as "PRIMARY" | "BACKUP")}>
            <option value="PRIMARY">Owner</option>
            <option value="BACKUP">Backup</option>
          </select>
        </Field>
        <Button size="md" disabled={!person || act.pending} onClick={() => act.run(() => setAssignmentAction({ employee_id: person, brand_process_id: bp.id, role }), (res) => res.ok && setPerson(""))}>
          Add
        </Button>
      </div>
      <NoticeBar notice={act.notice} />
    </div>
  );
}
