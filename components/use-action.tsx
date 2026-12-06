"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import { useCallback, useEffect, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/server/result";
import { cx } from "@/lib/ui/status";

export type Notice = { tone: "ok" | "error"; text: string } | null;

/**
 * Run a server action with a pending state and a result message.
 * The action re-renders the page data itself (revalidatePath), so the UI
 * only has to show what happened.
 */
export function useAction() {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);

  // Pages stay mounted (hidden) while another page is open, so a result
  // message would still be showing on return, long after it was news.
  // Leaving the page clears it.
  useEffect(() => () => setNotice(null), []);

  const run = useCallback(<T,>(fn: () => Promise<ActionResult<T>>, onDone?: (res: ActionResult<T>) => void) => {
    setNotice(null);
    startTransition(async () => {
      let res: ActionResult<T>;
      try {
        res = await fn();
      } catch (err) {
        res = { ok: false, error: err instanceof Error ? err.message : "The request failed. Check your connection and try again." };
      }
      setNotice(res.ok ? { tone: "ok", text: res.message } : { tone: "error", text: res.error });
      onDone?.(res);
    });
  }, []);

  return { pending, notice, setNotice, run };
}

export function NoticeBar({ notice, className }: { notice: Notice; className?: string }) {
  if (!notice) return null;
  const ok = notice.tone === "ok";
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <div role={ok ? "status" : "alert"} className={cx("flex items-start gap-2 rounded-md px-3 py-2 text-sm", ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800", className)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{notice.text}</span>
    </div>
  );
}
