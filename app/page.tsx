import { Suspense } from "react";
import { AlertOctagon, ArrowRight, FlaskConical } from "lucide-react";
import Link from "next/link";
import { FairnessTable } from "@/components/fairness-table";
import { PageHeader } from "@/components/page-header";
import { ResetDemoButton } from "@/components/reset-demo";
import { RosterControls } from "@/components/roster-controls";
import { Badge, Card, CardHeader, EmptyState, LinkButton, PageSkeleton, Stat } from "@/components/ui";
import { Context } from "@/lib/engine/context";
import { formatMonth, formatTimestamp } from "@/lib/engine/dates";
import { RosterModel } from "@/lib/engine/model";
import { summarize } from "@/lib/engine/stats";
import { ISSUE_TITLES, sortIssues } from "@/lib/engine/validate";
import { DEMO_MONTH, DEMO_SCENARIOS } from "@/lib/seed/demo";
import { getWorkspace, resolveMonth } from "@/lib/server/data";
import { CHANGE_KIND_LABEL, SEVERITY_META } from "@/lib/ui/status";

export default function OverviewPage(props: PageProps<"/">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Overview searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const month = resolveMonth((await searchParams).month);
  const ws = await getWorkspace(month);
  const { config, roster, issues } = ws;
  const hard = issues.filter((i) => i.severity === "hard");
  const soft = issues.filter((i) => i.severity === "soft");

  const header = (
    <PageHeader
      title="Overview"
      month={month}
      path="/"
      rosters={ws.rosters}
      rosterRow={ws.rosterRow}
      storeKind={ws.storeKind}
      actions={<RosterControls month={month} row={ws.rosterRow} hard={hard.length} />}
    />
  );

  if (!roster) {
    return (
      <>
        {header}
        <div className="p-4 md:p-6">
          <EmptyState title={`No roster for ${formatMonth(month)} yet`}>
            Generate one from the current setup ({config.employees.filter((e) => e.active).length} active people, {config.brands.filter((b) => b.active).length} active brands). It takes well under a second and every decision is explained.
          </EmptyState>
          <div className="mt-3 flex justify-end">
            <ResetDemoButton />
          </div>
        </div>
      </>
    );
  }

  const ctx = new Context(config, month);
  const model = new RosterModel(ctx, roster.entries, roster.prev_tail ?? []);
  const summary = summarize(ctx, model, issues);
  const ordered = sortIssues(hard);

  // Brands with at least one hard issue, worst first.
  const brandHits = new Map<string, number>();
  for (const i of hard) if (i.brand_id) brandHits.set(i.brand_id, (brandHits.get(i.brand_id) ?? 0) + 1);
  const brandsAtRisk = [...brandHits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  // Per pod: people, brands, hard issues touching the pod's brands or people.
  const pods = config.pods.map((p) => {
    const people = ctx.employees.filter((e) => e.pod_id === p.id);
    const brands = config.brands.filter((b) => b.pod_id === p.id && b.active);
    const ids = new Set([...people.map((e) => e.id)]);
    const brandIds = new Set(brands.map((b) => b.id));
    const podHard = hard.filter((i) => (i.brand_id && brandIds.has(i.brand_id)) || i.employee_ids.some((id) => ids.has(id))).length;
    const lead = config.employees.find((e) => e.id === p.lead_id);
    return { pod: p, people: people.length, brands: brands.length, hard: podHard, lead: lead?.name ?? "No lead" };
  });

  // Brand level, as in the brief: how many brands are run by one person.
  const activeBrands = config.brands.filter((b) => b.active);
  const singleOwner = activeBrands.filter((b) => new Set(ctx.bps.filter((bp) => bp.brand_id === b.id).flatMap((bp) => ctx.ownersOf(bp.id))).size === 1).length;

  return (
    <>
      {header}
      <div className="space-y-4 p-4 md:p-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Coverage" value={`${summary.coveragePct}%`} hint={`${summary.slotsMet} of ${summary.slotsRequired} required slots`} tone={summary.coveragePct === 100 ? "good" : summary.coveragePct >= 99 ? "warn" : "bad"} />
          <Stat label="Hard issues" value={summary.issueCounts.hard} hint="Rules that must not break" tone={summary.issueCounts.hard ? "bad" : "good"} />
          <Stat label="Preference issues" value={summary.issueCounts.soft} hint="Soft rules, best effort" tone={summary.issueCounts.soft ? "warn" : "good"} />
          <Stat label="Backup assignments" value={summary.backupAssignments} hint="Person-days covering others" />
          <Stat label="Fully covered days" value={`${summary.daysFullyCovered}/${ctx.days.length}`} hint={`${ctx.employees.length} people · ${ctx.bps.length} brand processes`} />
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="xl:col-span-2">
            <CardHeader
              title="Needs attention"
              description={hard.length ? "Hard-rule conflicts, earliest first. Each one comes with checked fixes." : "No hard-rule conflicts in this roster."}
              actions={
                <LinkButton href={`/issues?month=${month}`} size="sm">
                  All conflicts <ArrowRight className="size-3.5" aria-hidden />
                </LinkButton>
              }
            />
            {ordered.length === 0 ? (
              <p className="px-4 py-6 text-sm text-emerald-700">Every brand process is covered on every operating day, and every person gets their rest.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {ordered.slice(0, 6).map((i) => (
                  <li key={i.key}>
                    <Link href={`/issues?month=${month}&issue=${encodeURIComponent(i.key)}`} className="flex items-start gap-3 px-4 py-3 hover:bg-slate-50">
                      <AlertOctagon className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900">{i.message}</div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">{i.details.join(" ")}</div>
                      </div>
                      <Badge className={`ml-auto ${SEVERITY_META.hard.badge}`}>{ISSUE_TITLES[i.code]}</Badge>
                    </Link>
                  </li>
                ))}
                {ordered.length > 6 ? <li className="px-4 py-2 text-xs text-slate-500">and {ordered.length - 6} more…</li> : null}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Try a change" description="The brief's scenarios on the demo month. Preview the impact before applying." />
            <ul className="divide-y divide-slate-100">
              {DEMO_SCENARIOS.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex items-start gap-2">
                    <FlaskConical className="mt-0.5 size-4 shrink-0 text-indigo-600" aria-hidden />
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{s.title}</div>
                      <p className="mt-0.5 text-xs text-slate-500">{s.description}</p>
                      <Link href={`/changes?month=${DEMO_MONTH}&scenario=${s.id}`} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline">
                        Preview impact <ArrowRight className="size-3" aria-hidden />
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Card>
            <CardHeader title="Pods" description="People, brands and open hard issues per pod" />
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Pod</th>
                  <th className="px-2 py-2 text-right font-medium">People</th>
                  <th className="px-2 py-2 text-right font-medium">Brands</th>
                  <th className="px-4 py-2 text-right font-medium">Hard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pods.map(({ pod, people, brands, hard: h, lead }) => (
                  <tr key={pod.id}>
                    <td className="px-4 py-2">
                      <Link href={`/roster?month=${month}&view=pod&id=${pod.id}`} className="font-medium text-slate-900 hover:underline">
                        {pod.name}
                      </Link>
                      <div className="text-xs text-slate-500">Lead: {lead}</div>
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{people}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{brands}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${h ? "font-semibold text-red-700" : "text-slate-400"}`}>{h}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card>
            <CardHeader title="Brands at risk" description={`${singleOwner} of ${activeBrands.length} brands are run by one person, so a single absence can leave them uncovered`} />
            {brandsAtRisk.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">No brand has an open hard issue.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {brandsAtRisk.map(([brandId, n]) => (
                  <li key={brandId} className="flex items-center justify-between px-4 py-2 text-sm">
                    <Link href={`/roster?month=${month}&view=brand&id=${brandId}`} className="font-medium hover:underline">
                      {ctx.brandById.get(brandId)?.name ?? brandId}
                    </Link>
                    <Badge className={SEVERITY_META.hard.badge}>{n} hard</Badge>
                  </li>
                ))}
              </ul>
            )}
            {soft.length ? <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{soft.length} preference issue(s) are listed on the Conflicts page.</p> : null}
          </Card>

          <Card>
            <CardHeader
              title="Setup checks"
              description="Problems in the setup itself, found before planning"
              actions={
                <LinkButton href="/setup" size="sm">
                  Setup
                </LinkButton>
              }
            />
            {ws.setupIssues.length === 0 ? (
              <p className="px-4 py-6 text-sm text-emerald-700">Every active brand process has an owner and a possible backup.</p>
            ) : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {ws.setupIssues.map((s) => (
                  <li key={s.key} className="px-4 py-2 text-sm">
                    <Badge className={SEVERITY_META[s.severity].badge}>{SEVERITY_META[s.severity].label}</Badge>
                    <p className="mt-1 text-slate-700">{s.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <FairnessTable ctx={ctx} month={month} stats={summary.employees} />

        <Card>
          <CardHeader
            title="Recent changes"
            actions={
              <LinkButton href={`/changes?month=${month}`} size="sm">
                Change log
              </LinkButton>
            }
          />
          {ws.changes.length === 0 ? (
            <p className="px-4 py-4 text-sm text-slate-500">No changes recorded for this month.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {ws.changes.slice(0, 5).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
                  <Badge>{CHANGE_KIND_LABEL[c.kind] ?? c.kind}</Badge>
                  <span className="min-w-0 flex-1 text-slate-800">{c.summary}</span>
                  {c.after_publish ? <Badge className="bg-amber-50 text-amber-800 ring-amber-200">After publish</Badge> : null}
                  <span className="text-xs text-slate-500 tabular-nums">
                    hard {c.hard_before} → {c.hard_after} · {formatTimestamp(c.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            {issues.some((i) => i.code === "PENDING_LEAVE") ? "Pending leave requests are shown as information only. Approve them in Setup → Leave and the roster is re-planned around them." : ""}
          </p>
          <ResetDemoButton />
        </div>
      </div>
    </>
  );
}
