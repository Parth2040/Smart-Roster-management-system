import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { RosterControls } from "@/components/roster-controls";
import { RosterWorkspace } from "@/components/roster/workspace";
import { EmptyState, PageSkeleton } from "@/components/ui";
import { formatMonth } from "@/lib/engine/dates";
import { getWorkspace, resolveMonth } from "@/lib/server/data";

export const metadata: Metadata = { title: "Roster" };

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
  const ws = await getWorkspace(month);
  const hard = ws.issues.filter((i) => i.severity === "hard").length;

  return (
    <>
      <PageHeader
        title="Roster"
        month={month}
        path="/roster"
        keep={["view", "id"]}
        rosters={ws.rosters}
        rosterRow={ws.rosterRow}
        storeKind={ws.storeKind}
        actions={<RosterControls month={month} row={ws.rosterRow} hard={hard} compact />}
      />
      <div className="p-4 md:p-6">
        {ws.roster && ws.rosterRow ? (
          <RosterWorkspace key={month} month={month} config={ws.config} roster={ws.roster} row={ws.rosterRow} />
        ) : (
          <EmptyState title={`No roster for ${formatMonth(month)} yet`}>Use Generate above to plan the month from the current setup.</EmptyState>
        )}
      </div>
    </>
  );
}
