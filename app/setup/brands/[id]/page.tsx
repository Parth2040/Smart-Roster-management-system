import type { Metadata } from "next";
import { Suspense } from "react";
import { BrandDetail } from "@/components/setup/brands";
import { SetupChecks } from "@/components/setup/setup-checks";
import { PageSkeleton } from "@/components/ui";
import { validateSetup } from "@/lib/engine/setup-check";
import { getConfig } from "@/lib/server/data";

export const metadata: Metadata = { title: "Brand" };

export default function BrandPage(props: PageProps<"/setup/brands/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Brand params={props.params} />
    </Suspense>
  );
}

async function Brand({ params }: { params: PageProps<"/setup/brands/[id]">["params"] }) {
  const { id } = await params;
  const { config } = await getConfig();
  const bpIds = new Set(config.brand_processes.filter((bp) => bp.brand_id === id).map((bp) => bp.id));
  const checks = validateSetup(config).filter((i) => i.brand_process_id && bpIds.has(i.brand_process_id));
  return (
    <div className="space-y-4 p-4 md:p-6">
      {checks.length ? <SetupChecks issues={checks} /> : null}
      <BrandDetail key={id} config={config} brandId={id} />
    </div>
  );
}
