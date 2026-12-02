import type { SetupIssue } from "@/lib/engine/types";
import { SEVERITY_META } from "@/lib/ui/status";
import { Badge } from "../ui";

export function SetupChecks({ issues }: { issues: SetupIssue[] }) {
  if (issues.length === 0) return <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Setup checks pass: every active brand process has an owner and someone who could back them up.</p>;
  return (
    <details className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm" open={issues.some((i) => i.severity === "hard")}>
      <summary className="cursor-pointer font-medium text-amber-900">
        {issues.length} setup check{issues.length === 1 ? "" : "s"} to review ({issues.filter((i) => i.severity === "hard").length} hard)
      </summary>
      <ul className="mt-2 space-y-1">
        {issues.map((i) => (
          <li key={i.key} className="flex gap-2">
            <Badge className={SEVERITY_META[i.severity].badge}>{SEVERITY_META[i.severity].label}</Badge>
            <span className="text-slate-700">{i.message}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
