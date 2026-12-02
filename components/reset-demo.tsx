"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { resetDemoAction } from "@/app/actions/roster";
import { Dialog } from "./dialog";
import { Button } from "./ui";
import { NoticeBar, useAction } from "./use-action";

/** Restore the demo company (useful after trying changes on a shared demo). */
export function ResetDemoButton() {
  const [open, setOpen] = useState(false);
  const { pending, notice, run } = useAction();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <RotateCcw className="size-3.5" aria-hidden /> Reset demo data
      </Button>
      <NoticeBar notice={notice} />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Reset demo data?"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="danger" disabled={pending} onClick={() => run(() => resetDemoAction(), (res) => res.ok && setOpen(false))}>
              {pending ? "Resetting…" : "Reset everything"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600">All people, brands, leave, rosters and the change log are replaced with the original demo company. This can&apos;t be undone.</p>
      </Dialog>
    </>
  );
}
