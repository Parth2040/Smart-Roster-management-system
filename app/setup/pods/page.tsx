import type { Metadata } from "next";
import { SetupPage } from "@/components/setup/setup-page";
import { PodsManager } from "@/components/setup/simple";

export const metadata: Metadata = { title: "Pods" };

export default function PodsPage() {
  return <SetupPage checks={false} render={(config) => <PodsManager config={config} />} />;
}
