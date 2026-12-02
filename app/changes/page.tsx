import type { Metadata } from "next";
import { Suspense } from "react";
import { ChangeDesk, type ScenarioPrefill } from "@/components/change-desk";
import { ChangeLog } from "@/components/change-log";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/ui";
import { DEMO_MONTH, DEMO_SCENARIOS } from "@/lib/seed/demo";
import { getWorkspace, resolveMonth } from "@/lib/server/data";

export const metadata: Metadata = { title: "Changes" };

export default function ChangesPage(props: PageProps<"/changes">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Changes searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Changes({ searchParams }: { searchParams: PageProps<"/changes">["searchParams"] }) {
  const sp = await searchParams;
  const month = resolveMonth(sp.month);
  const scenarioId = Array.isArray(sp.scenario) ? sp.scenario[0] : sp.scenario;
  const ws = await getWorkspace(month);
  const ids = new Set(ws.config.employees.filter((e) => e.active).map((e) => e.id));
  // The brief's scenarios only make sense on the demo month with the demo people present.
  const scenarios: ScenarioPrefill[] = month === DEMO_MONTH ? DEMO_SCENARIOS.filter((s) => ids.has(s.employee_id)).map((s) => ({ ...s })) : [];
  const prefill = scenarios.find((s) => s.id === scenarioId) ?? null;

  return (
    <>
      <PageHeader
        title="Changes after generation"
        description="Absences that arrive after the roster is made, with their impact shown before anything is saved."
        month={month}
        path="/changes"
        rosters={ws.rosters}
        rosterRow={ws.rosterRow}
        storeKind={ws.storeKind}
      />
      <div className="space-y-4 p-4 md:p-6">
        <ChangeDesk key={`${month}-${prefill?.id ?? ""}`} month={month} config={ws.config} roster={ws.roster} row={ws.rosterRow} scenarios={scenarios} prefill={prefill} />
        <ChangeLog changes={ws.changes} />
      </div>
    </>
  );
}
