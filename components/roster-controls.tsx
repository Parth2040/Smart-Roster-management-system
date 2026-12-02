"use client";

import { RefreshCw, Send, Sparkles, Undo2, Wrench } from "lucide-react";
import { useState } from "react";
import { generateMonthAction, publishAction, repairMonthAction, unpublishAction } from "@/app/actions/roster";
import { formatMonth } from "@/lib/engine/dates";
import type { MonthKey } from "@/lib/engine/types";
import type { RosterRow } from "@/lib/db/types";
import { Dialog } from "./dialog";
import { Button, inputBase } from "./ui";
import { NoticeBar, useAction } from "./use-action";

/** Generate / repair / publish buttons, with confirmation where a click is hard to undo. */
export function RosterControls({ month, row, hard, compact }: { month: MonthKey; row: RosterRow | null; hard: number; compact?: boolean }) {
  const { pending, notice, run } = useAction();
  const [confirm, setConfirm] = useState<"generate" | "publish" | null>(null);
  const [note, setNote] = useState("");
  const label = formatMonth(month);

  const doGenerate = () => run(() => generateMonthAction(month), () => setConfirm(null));
  const doPublish = () =>
    run(
      () => publishAction({ month, note }),
      (res) => {
        if (res.ok) {
          setConfirm(null);
          setNote("");
        }
      },
    );

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!row ? (
          <Button variant="primary" onClick={doGenerate} disabled={pending}>
            <Sparkles className="size-4" aria-hidden /> {pending ? "Generating…" : `Generate ${label}`}
          </Button>
        ) : (
          <>
            <Button onClick={() => run(() => repairMonthAction(month))} disabled={pending} title="Fix what changed with the fewest possible edits">
              <Wrench className="size-4" aria-hidden /> {compact ? "Repair" : "Auto-repair"}
            </Button>
            <Button onClick={() => setConfirm("generate")} disabled={pending} title="Rebuild the whole month (locked cells are kept)">
              <RefreshCw className="size-4" aria-hidden /> Regenerate
            </Button>
            {row.status === "PUBLISHED" ? (
              <Button variant="ghost" onClick={() => run(() => unpublishAction(month))} disabled={pending}>
                <Undo2 className="size-4" aria-hidden /> Unpublish
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setConfirm("publish")} disabled={pending}>
                <Send className="size-4" aria-hidden /> Publish
              </Button>
            )}
          </>
        )}
      </div>
      <NoticeBar notice={notice} className="max-w-xl" />

      <Dialog
        open={confirm === "generate"}
        onClose={() => setConfirm(null)}
        title={`Regenerate ${label}?`}
        description="The whole month is planned again from the current setup."
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="primary" onClick={doGenerate} disabled={pending}>
              {pending ? "Generating…" : "Regenerate"}
            </Button>
          </>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
          <li>Cells you locked (manual edits) are kept exactly as they are.</li>
          <li>Everything else may move, including weekly offs people already know about.</li>
          {row?.status === "PUBLISHED" ? <li className="font-medium text-amber-800">This roster is published. It goes back to draft and must be published again.</li> : null}
          <li>To absorb a single change with minimal disruption, use Auto-repair instead.</li>
        </ul>
      </Dialog>

      <Dialog
        open={confirm === "publish"}
        onClose={() => setConfirm(null)}
        title={`Publish ${label}`}
        description={hard > 0 ? `${hard} hard issue(s) are still open.` : "No hard issues. The roster is ready to share."}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="primary" onClick={doPublish} disabled={pending || (hard > 0 && note.trim().length < 5)}>
              {pending ? "Publishing…" : hard > 0 ? "Publish with override" : "Publish"}
            </Button>
          </>
        }
      >
        {hard > 0 ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>Publishing with open hard issues is allowed, but the reason is recorded in the change log.</p>
            <textarea className={`${inputBase} h-20 w-full py-2`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. RET on 29 Jan: Kavya will cover remotely; agreed with the client." maxLength={300} />
          </div>
        ) : (
          <p className="text-sm text-slate-600">After publishing, any change is versioned and logged as a post-publish change.</p>
        )}
        <NoticeBar notice={notice} className="mt-3" />
      </Dialog>
    </div>
  );
}
