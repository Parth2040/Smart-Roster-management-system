"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";

/**
 * A link to the same page in another month that keeps chosen parts of the
 * current address (the roster's view and selection). The address can change
 * without a server render (tab clicks), so it is read here, in the browser.
 */
export function MonthLink({ path, month, keep, query, ...rest }: { path: string; month: string; keep: string[]; query?: Record<string, string> } & Omit<ComponentProps<typeof Link>, "href">) {
  const params = useSearchParams();
  const q = new URLSearchParams(query);
  for (const k of keep) {
    const v = params.get(k);
    if (v) q.set(k, v);
  }
  q.set("month", month);
  return <Link href={`${path}?${q.toString()}`} {...rest} />;
}
