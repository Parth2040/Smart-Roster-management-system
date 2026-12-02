import type { Metadata } from "next";
import { EmployeesManager } from "@/components/setup/employees";
import { SetupPage } from "@/components/setup/setup-page";
import { DEMO_MONTH } from "@/lib/seed/demo";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return <SetupPage render={(config) => <EmployeesManager config={config} month={DEMO_MONTH} />} />;
}
