import type { Metadata } from "next";
import { BrandsManager } from "@/components/setup/brands";
import { SetupPage } from "@/components/setup/setup-page";

export const metadata: Metadata = { title: "Brands" };

export default function BrandsPage() {
  return <SetupPage render={(config) => <BrandsManager config={config} />} />;
}
