import type { Metadata } from "next";
import { LeavesManager } from "@/components/setup/leaves";
import { SetupPage } from "@/components/setup/setup-page";
import { DEMO_MONTH } from "@/lib/seed/demo";

export const metadata: Metadata = { title: "Leave" };

export default function LeavesPage() {
  return <SetupPage checks={false} render={(config) => <LeavesManager config={config} today={`${DEMO_MONTH}-01`} />} />;
}
