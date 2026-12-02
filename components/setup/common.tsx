"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Suspense, useState, type ReactNode } from "react";
import type { ActionResult } from "@/lib/server/result";
import { WEEKDAY_SHORT } from "@/lib/engine/dates";
import type { Weekday } from "@/lib/engine/types";
import { cx } from "@/lib/ui/status";
import { Dialog } from "../dialog";
import { Button } from "../ui";
import { NoticeBar, useAction } from "../use-action";

export const SETUP_TABS = [
  { href: "/setup", label: "People" },
  { href: "/setup/pods", label: "Pods" },
  { href: "/setup/brands", label: "Brands & calendars" },
  { href: "/setup/processes", label: "Processes" },
  { href: "/setup/holidays", label: "Holidays" },
  { href: "/setup/leaves", label: "Leave" },
];

export function SetupTabs() {
  return (
    <Suspense fallback={<TabLinks pathname={null} />}>
      <TabsWithPath />
    </Suspense>
  );
}

function TabsWithPath() {
  return <TabLinks pathname={usePathname()} />;
}

function TabLinks({ pathname }: { pathname: string | null }) {
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 md:px-6" aria-label="Setup sections">
      {SETUP_TABS.map((t) => {
        const active = pathname !== null && (t.href === "/setup" ? pathname === "/setup" : pathname.startsWith(t.href));
        return (
          <Link key={t.href} href={t.href} className={cx("shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium", active ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-600 hover:text-slate-900")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Weekday toggles, Monday first. */
export function WeekdayPicker({ value, onChange, disabled }: { value: Weekday[]; onChange: (v: Weekday[]) => void; disabled?: boolean }) {
  const order: Weekday[] = [1, 2, 3, 4, 5, 6, 0];
  return (
    <div className="flex flex-wrap gap-1">
      {order.map((d) => {
        const on = value.includes(d);
        return (
          <button
            key={d}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort((a, b) => a - b))}
            className={cx("h-8 w-10 rounded-md text-xs font-medium ring-1 ring-inset", on ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50", disabled && "opacity-60")}
          >
            {WEEKDAY_SHORT[d]}
          </button>
        );
      })}
    </div>
  );
}

/** A dialog with a form body and a Save button wired to a server action. */
export function EditDialog<T>({
  open,
  onClose,
  title,
  description,
  children,
  onSave,
  saveLabel = "Save",
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  onSave: () => Promise<ActionResult<T>>;
  saveLabel?: string;
  wide?: boolean;
}) {
  const { pending, notice, run, setNotice } = useAction();
  const close = () => {
    setNotice(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      wide={wide}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={pending} onClick={() => run(onSave, (res) => res.ok && close())}>
            {pending ? "Saving…" : saveLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">{children}</div>
      <NoticeBar notice={notice} className="mt-3" />
    </Dialog>
  );
}

/** Delete button with a confirmation step. */
export function DeleteButton({ label, what, consequence, onConfirm, size = "sm" }: { label?: string; what: string; consequence?: string; onConfirm: () => Promise<ActionResult>; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  const { pending, notice, run, setNotice } = useAction();
  return (
    <>
      <Button size={size} variant="ghost" onClick={() => setOpen(true)} aria-label={`Delete ${what}`} title={`Delete ${what}`}>
        <Trash2 className="size-3.5 text-red-600" aria-hidden />
        {label ? <span className="text-red-700">{label}</span> : null}
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setNotice(null);
          setOpen(false);
        }}
        title={`Delete ${what}?`}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="danger" disabled={pending} onClick={() => run(onConfirm, (res) => res.ok && setOpen(false))}>
              {pending ? "Deleting…" : "Delete"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">{consequence ?? "This can't be undone."}</p>
        <NoticeBar notice={notice} className="mt-3" />
      </Dialog>
    </>
  );
}

export function EditButton({ onClick, label = "Edit" }: { onClick: () => void; label?: string }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} aria-label={label} title={label}>
      <Pencil className="size-3.5" aria-hidden />
    </Button>
  );
}

export function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button variant="primary" size="sm" onClick={onClick}>
      <Plus className="size-3.5" aria-hidden /> {label}
    </Button>
  );
}

export const th = "px-3 py-2 text-left text-xs font-medium text-slate-500";
export const td = "px-3 py-2 align-top";

export function num(v: string, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
