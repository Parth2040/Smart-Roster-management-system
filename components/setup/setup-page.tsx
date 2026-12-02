import { Suspense, type ReactNode } from "react";
import { validateSetup } from "@/lib/engine/setup-check";
import type { Config } from "@/lib/engine/types";
import { getConfig } from "@/lib/server/data";
import { StorageNote } from "../page-header";
import { PageSkeleton } from "../ui";
import { SetupChecks } from "./setup-checks";

/** Loads the setup inside its own Suspense boundary and renders the section with it. */
export function SetupPage({ render, checks = true }: { render: (config: Config) => ReactNode; checks?: boolean }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SetupBody render={render} checks={checks} />
    </Suspense>
  );
}

async function SetupBody({ render, checks }: { render: (config: Config) => ReactNode; checks: boolean }) {
  const { config, storeKind } = await getConfig();
  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex justify-end">
        <StorageNote kind={storeKind} />
      </div>
      {checks ? <SetupChecks issues={validateSetup(config)} /> : null}
      {render(config)}
    </div>
  );
}
