import type { Metadata } from "next";
import { SetupPage } from "@/components/setup/setup-page";
import { ProcessesManager } from "@/components/setup/simple";

export const metadata: Metadata = { title: "Processes" };

export default function ProcessesPage() {
  return <SetupPage checks={false} render={(config) => <ProcessesManager config={config} />} />;
}
