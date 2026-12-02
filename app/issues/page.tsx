import type { Metadata } from "next";
import { Suspense } from "react";
import { IssuesBoard } from "@/components/issues-board";
import { PageHeader } from "@/components/page-header";
import { RosterControls } from "@/components/roster-controls";
import { EmptyState, PageSkeleton } from "@/components/ui";
import { formatMonth } from "@/lib/engine/dates";
import { getWorkspace, resolveMonth } from "@/lib/server/data";

export const metadata: Metadata = { title: "Conflicts" };

export default function IssuesPage(props: PageProps<"/issues">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Issues searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Issues({ searchParams }: { searchParams: PageProps<"/issues">["searchParams"] }) {
  const sp = await searchParams;
  const month = resolveMonth(sp.month);
  const issue = Array.isArray(sp.issue) ? sp.issue[0] : sp.issue;
  const ws = await getWorkspace(month);
  const hard = ws.issues.filter((i) => i.severity === "hard").length;
  return (
    <>
      <PageHeader
        title="Conflicts"
        description="Hard rules must hold; preferences are best effort. Pick a conflict to see why it happened and the checked ways to fix it."
        month={month}
        path="/issues"
        rosters={ws.rosters}
        rosterRow={ws.rosterRow}
        storeKind={ws.storeKind}
        actions={<RosterControls month={month} row={ws.rosterRow} hard={hard} compact />}
      />
      <div className="p-4 md:p-6">
        {ws.roster && ws.rosterRow ? (
          <IssuesBoard key={month} month={month} config={ws.config} roster={ws.roster} row={ws.rosterRow} initialIssue={issue ?? null} />
        ) : (
          <EmptyState title={`No roster for ${formatMonth(month)} yet`}>Generate the month first; conflicts are found as part of every plan.</EmptyState>
        )}
      </div>
    </>
  );
}
