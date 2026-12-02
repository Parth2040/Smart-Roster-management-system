import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { PrintButton } from "@/components/print-button";
import { RosterControls } from "@/components/roster-controls";
import { RosterWorkspace, type RosterView } from "@/components/roster/workspace";
import { EmptyState, PageSkeleton } from "@/components/ui";
import { formatMonth } from "@/lib/engine/dates";
import { getWorkspace, resolveMonth } from "@/lib/server/data";

export const metadata: Metadata = { title: "Roster" };

const VIEWS: RosterView[] = ["company", "coverage", "pod", "brand", "process", "employee"];

export default function RosterPage(props: PageProps<"/roster">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Roster searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Roster({ searchParams }: { searchParams: PageProps<"/roster">["searchParams"] }) {
  const sp = await searchParams;
  const month = resolveMonth(sp.month);
  const rawView = Array.isArray(sp.view) ? sp.view[0] : sp.view;
  const view: RosterView = VIEWS.includes(rawView as RosterView) ? (rawView as RosterView) : "company";
  const rawId = Array.isArray(sp.id) ? sp.id[0] : sp.id;
  const ws = await getWorkspace(month);
  const hard = ws.issues.filter((i) => i.severity === "hard").length;

  return (
    <>
      <PageHeader
        title="Roster"
        description="Click a cell to edit a day, or a date to see who covers what. Every edit is re-validated before you save."
        month={month}
        path="/roster"
        query={{ view }}
        rosters={ws.rosters}
        rosterRow={ws.rosterRow}
        storeKind={ws.storeKind}
        actions={
          <>
            {ws.roster ? <PrintButton /> : null}
            <RosterControls month={month} row={ws.rosterRow} hard={hard} compact />
          </>
        }
      />
      <div className="p-4 md:p-6">
        {ws.roster && ws.rosterRow ? (
          <RosterWorkspace key={month} month={month} config={ws.config} roster={ws.roster} row={ws.rosterRow} initialView={view} initialId={rawId ?? null} />
        ) : (
          <EmptyState title={`No roster for ${formatMonth(month)} yet`}>Use Generate above to plan the month from the current setup.</EmptyState>
        )}
      </div>
    </>
  );
}
