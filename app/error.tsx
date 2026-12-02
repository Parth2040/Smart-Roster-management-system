"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { Button, LinkButton } from "@/components/ui";

/**
 * Shown when a page fails to load (for example, the database is unreachable
 * or misconfigured). Server error details are never shown to the browser;
 * the reference matches the server log.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <AlertTriangle className="size-10 text-amber-500" aria-hidden />
      <h1 className="mt-4 text-lg font-semibold text-slate-900">This page couldn&apos;t load</h1>
      <p className="mt-1 max-w-md text-sm text-slate-500">
        Something went wrong while reading the roster data. If it keeps happening, check that the database settings (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) are correct and that
        supabase/schema.sql has been run.
      </p>
      {digest ? <p className="mt-2 font-mono text-[11px] text-slate-400">Reference: {digest}</p> : null}
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => retry()}>
          <RotateCcw className="size-4" aria-hidden /> Try again
        </Button>
        <LinkButton href="/">Go to overview</LinkButton>
      </div>
    </div>
  );
}
