"use client";

import { AlertTriangle, BookOpen, CalendarDays, History, LayoutDashboard, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { cx } from "@/lib/ui/status";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard, keepMonth: true },
  { href: "/roster", label: "Roster", icon: CalendarDays, keepMonth: true },
  { href: "/issues", label: "Conflicts", icon: AlertTriangle, keepMonth: true },
  { href: "/changes", label: "Changes", icon: History, keepMonth: true },
  { href: "/setup", label: "Setup", icon: Settings2, keepMonth: false },
  { href: "/about", label: "How it works", icon: BookOpen, keepMonth: false },
] as const;

function NavLinks({ month, pathname }: { month: string | null; pathname: string | null }) {
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {NAV.map(({ href, label, icon: Icon, keepMonth }) => {
        const active = pathname !== null && (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));
        const target = keepMonth && month ? `${href}?month=${month}` : href;
        return (
          <Link
            key={href}
            href={target}
            className={cx(
              "flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              active ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** URL hooks are request data, so they live inside a Suspense boundary; the fallback renders the same links without highlighting. */
function NavWithMonth() {
  const pathname = usePathname();
  const month = useSearchParams().get("month");
  return <NavLinks month={month && /^\d{4}-\d{2}$/.test(month) ? month : null} pathname={pathname} />;
}

export function Sidebar() {
  return (
    <aside className="sticky top-0 z-20 border-b border-slate-200 bg-white md:h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0">
      <div className="flex items-center gap-3 px-4 py-3 md:block md:px-4 md:py-5">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">SR</span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-slate-900">Smart Roster</span>
            <span className="hidden text-[11px] text-slate-500 md:block">Coverage-first scheduling</span>
          </span>
        </Link>
      </div>
      <div className="px-2 pb-2 md:px-3">
        <Suspense fallback={<NavLinks month={null} pathname={null} />}>
          <NavWithMonth />
        </Suspense>
      </div>
    </aside>
  );
}
