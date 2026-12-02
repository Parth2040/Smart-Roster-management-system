import Link from "next/link";
import type { Context } from "@/lib/engine/context";
import { weekdayOf } from "@/lib/engine/dates";
import type { EmployeeStats } from "@/lib/engine/stats";
import type { MonthKey } from "@/lib/engine/types";
import { groupByPod } from "@/lib/ui/roster-view";
import { cx } from "@/lib/ui/status";
import { Card, CardHeader } from "./ui";

/**
 * Fairness report: how the month's load is shared. Weekly offs and Sundays
 * off show rest; backup days and holidays worked show who absorbs extra work.
 */
export function FairnessTable({ ctx, month, stats }: { ctx: Context; month: MonthKey; stats: EmployeeStats[] }) {
  const byId = new Map(stats.map((s) => [s.employee_id, s]));
  const maxBackup = Math.max(1, ...stats.map((s) => s.backupDays));
  const avg = (f: (s: EmployeeStats) => number) => (stats.length ? stats.reduce((n, s) => n + f(s), 0) / stats.length : 0);
  const avgSundays = avg((s) => s.sundaysOff);
  const avgBackup = avg((s) => s.backupDays);
  const groups = groupByPod(ctx, ctx.employees);
  const sundays = ctx.days.filter((d) => weekdayOf(d) === 0).length;

  return (
    <Card>
      <CardHeader
        title="Fairness"
        description={`How rest and extra work are shared this month. Average: ${avgSundays.toFixed(1)} of ${sundays} Sundays off, ${avgBackup.toFixed(1)} backup days per person.`}
      />
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Person</th>
              <th className="px-2 py-2 text-right font-medium">Working</th>
              <th className="px-2 py-2 text-right font-medium">Weekly offs</th>
              <th className="px-2 py-2 text-right font-medium">Leave</th>
              <th className="px-2 py-2 text-right font-medium">Sundays off</th>
              <th className="px-2 py-2 text-left font-medium">Backup days</th>
              <th className="px-4 py-2 text-right font-medium">Holidays worked</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.podId ?? "none"} className="divide-y divide-slate-100">
              <tr>
                <th colSpan={7} className="bg-slate-50/60 px-4 py-1 text-left text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  {g.name}
                </th>
              </tr>
              {g.people.map((e) => {
                const s = byId.get(e.id);
                if (!s) return null;
                return (
                  <tr key={e.id}>
                    <td className="px-4 py-1.5">
                      <Link href={`/roster?month=${month}&view=employee&id=${e.id}`} className="hover:underline">
                        {e.name}
                      </Link>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.counts.WORK}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.counts.WEEK_OFF}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-slate-500">{s.counts.LEAVE + s.counts.COMP_OFF || "–"}</td>
                    <td className={cx("px-2 py-1.5 text-right tabular-nums", s.sundaysOff === 0 && "font-semibold text-amber-700")} title={s.sundaysOff === 0 ? "No Sunday off this month" : undefined}>
                      {s.sundaysOff}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 rounded-full bg-slate-100">
                          <div className="h-1.5 rounded-full bg-indigo-400" style={{ width: `${(s.backupDays / maxBackup) * 100}%` }} />
                        </div>
                        <span className="tabular-nums">{s.backupDays}</span>
                      </div>
                    </td>
                    <td className="px-4 py-1.5 text-right tabular-nums">{s.holidaysWorked || "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
        Each public holiday worked earns a comp-off. Amber means no Sunday off this month; owners of 365-day processes are the most likely to have none.
      </p>
    </Card>
  );
}
