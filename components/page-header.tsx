import { ChevronLeft, ChevronRight, Database, HardDrive } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatMonth, formatTimestamp, shiftMonth } from "@/lib/engine/dates";
import type { MonthKey } from "@/lib/engine/types";
import type { RosterRow } from "@/lib/db/types";
import type { StoreKind } from "@/lib/server/data";
import { Badge } from "./ui";

function monthHref(path: string, month: MonthKey, query: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...query, month });
  return `${path}?${q.toString()}`;
}

export function MonthSwitcher({ path, month, rosters, query }: { path: string; month: MonthKey; rosters: RosterRow[]; query?: Record<string, string> }) {
  const known = rosters.map((r) => r.month);
  return (
    <div className="flex items-center gap-1">
      <Link href={monthHref(path, shiftMonth(month, -1), query)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Previous month">
        <ChevronLeft className="size-4" />
      </Link>
      <details key={month} className="relative">
        <summary className="cursor-pointer list-none rounded-md px-2 py-1 text-sm font-semibold text-slate-900 hover:bg-slate-100">{formatMonth(month)}</summary>
        <div className="absolute left-0 z-30 mt-1 w-48 rounded-md border border-slate-200 bg-white p-1 shadow-lg">
          <div className="px-2 py-1 text-[11px] font-medium text-slate-500 uppercase">Rosters</div>
          {known.length === 0 ? <div className="px-2 py-1 text-xs text-slate-500">None yet</div> : null}
          {known.map((m) => (
            <Link key={m} href={monthHref(path, m, query)} className="block rounded px-2 py-1 text-sm hover:bg-slate-100">
              {formatMonth(m)}
              {m === month ? " ✓" : ""}
            </Link>
          ))}
        </div>
      </details>
      <Link href={monthHref(path, shiftMonth(month, 1), query)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Next month">
        <ChevronRight className="size-4" />
      </Link>
    </div>
  );
}

export function RosterStatusBadge({ row }: { row: RosterRow | null }) {
  if (!row) return <Badge>No roster</Badge>;
  return row.status === "PUBLISHED" ? (
    <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-200">Published · v{row.version}</Badge>
  ) : (
    <Badge className="bg-slate-100 text-slate-700 ring-slate-200">Draft · v{row.version}</Badge>
  );
}

export function StorageNote({ kind }: { kind: StoreKind }) {
  if (kind === "supabase")
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
        <Database className="size-3" aria-hidden /> Supabase
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-amber-700" title={kind === "file" ? "Saved to data/local-db.json. Add Supabase keys to use Postgres." : "Demo mode: changes live in server memory and may reset. Add Supabase keys to persist."}>
      <HardDrive className="size-3" aria-hidden /> {kind === "file" ? "Local file store" : "Demo memory store (may reset)"}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  month,
  path,
  rosters,
  rosterRow,
  storeKind,
  query,
  actions,
}: {
  title: string;
  description?: ReactNode;
  month?: MonthKey;
  path?: string;
  rosters?: RosterRow[];
  rosterRow?: RosterRow | null;
  storeKind?: StoreKind;
  query?: Record<string, string>;
  actions?: ReactNode;
}) {
  return (
    <header className="border-b border-slate-200 bg-white px-4 py-4 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
            {month && path ? <MonthSwitcher path={path} month={month} rosters={rosters ?? []} query={query} /> : null}
            {month ? <RosterStatusBadge row={rosterRow ?? null} /> : null}
            {storeKind ? <StorageNote kind={storeKind} /> : null}
          </div>
          {description ? <p className="mt-1 text-sm text-slate-500">{description}</p> : null}
          {rosterRow ? (
            <p className="mt-0.5 text-[11px] text-slate-400">
              Updated {formatTimestamp(rosterRow.updated_at)}
              {rosterRow.status === "PUBLISHED" && rosterRow.published_at ? ` · published ${formatTimestamp(rosterRow.published_at)}` : ""}
            </p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
