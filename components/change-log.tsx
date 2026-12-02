import { formatTimestamp } from "@/lib/engine/dates";
import type { PlanNote } from "@/lib/engine/types";
import type { ChangeRow } from "@/lib/db/types";
import { CHANGE_KIND_LABEL } from "@/lib/ui/status";
import { Badge, Card, CardHeader } from "./ui";

const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const asNotes = (v: unknown): PlanNote[] => (Array.isArray(v) ? v.filter((x): x is PlanNote => typeof x === "object" && x !== null && typeof (x as PlanNote).message === "string") : []);

/** Audit trail of every change to a month's roster, newest first. */
export function ChangeLog({ changes }: { changes: ChangeRow[] }) {
  return (
    <Card>
      <CardHeader title="Change log" description="Every generate, repair, edit, absence and publish, with hard issues before → after." />
      {changes.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-500">Nothing recorded for this month yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {changes.map((c) => {
            const added = asStrings(c.details?.added);
            const resolved = asStrings(c.details?.resolved);
            const notes = asNotes(c.details?.notes);
            const cells = typeof c.details?.cells === "number" ? c.details.cells : null;
            const hasMore = added.length + resolved.length + notes.length > 0;
            const delta = c.hard_after - c.hard_before;
            return (
              <li key={c.id} className="px-4 py-2.5">
                <details className="group">
                  <summary className={`flex list-none flex-wrap items-center gap-x-3 gap-y-1 text-sm ${hasMore ? "cursor-pointer" : ""}`}>
                    <Badge>{CHANGE_KIND_LABEL[c.kind] ?? c.kind}</Badge>
                    <span className="min-w-0 flex-1 text-slate-800">{c.summary}</span>
                    {c.after_publish ? <Badge className="bg-amber-50 text-amber-800 ring-amber-200">After publish</Badge> : null}
                    <span className={`text-xs tabular-nums ${delta > 0 ? "text-red-700" : delta < 0 ? "text-emerald-700" : "text-slate-500"}`}>
                      hard {c.hard_before} → {c.hard_after}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">{formatTimestamp(c.at)}</span>
                    {hasMore ? <span className="text-xs text-indigo-700 group-open:hidden">details</span> : null}
                  </summary>
                  {hasMore ? (
                    <div className="mt-2 grid gap-3 rounded-md bg-slate-50 p-3 text-xs md:grid-cols-3">
                      <div>
                        <div className="font-semibold text-slate-700">What the engine did{cells !== null ? ` (${cells} cell(s))` : ""}</div>
                        {notes.length ? (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                            {notes.slice(0, 25).map((n, i) => (
                              <li key={i}>{n.message}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-slate-500">No automatic moves.</p>
                        )}
                      </div>
                      <div>
                        <div className="font-semibold text-red-800">New issues</div>
                        {added.length ? (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                            {added.map((m, i) => (
                              <li key={i}>{m}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-slate-500">None.</p>
                        )}
                      </div>
                      <div>
                        <div className="font-semibold text-emerald-800">Resolved</div>
                        {resolved.length ? (
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                            {resolved.map((m, i) => (
                              <li key={i}>{m}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-slate-500">None.</p>
                        )}
                      </div>
                    </div>
                  ) : null}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
