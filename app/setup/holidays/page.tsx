import type { Metadata } from "next";
import { SetupPage } from "@/components/setup/setup-page";
import { HolidaysManager } from "@/components/setup/simple";

export const metadata: Metadata = { title: "Holidays" };

export default function HolidaysPage() {
  return <SetupPage checks={false} render={(config) => <HolidaysManager config={config} />} />;
}
