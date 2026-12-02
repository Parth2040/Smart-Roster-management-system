import { SetupTabs } from "@/components/setup/common";

export default function SetupLayout({ children }: LayoutProps<"/setup">) {
  return (
    <>
      <header className="bg-white px-4 pt-4 md:px-6">
        <h1 className="text-lg font-semibold text-slate-900">Setup</h1>
        <p className="mt-1 text-sm text-slate-500">People, pods, brands and their operating calendars. Rules here drive every roster.</p>
      </header>
      <SetupTabs />
      {children}
    </>
  );
}
