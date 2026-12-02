import "server-only";
import { z } from "zod";

/** What every server action returns: plain data the UI can show directly. */
export type ActionResult<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; error: string };

/** An error whose message is safe and useful to show to the manager. */
export class UserError extends Error {}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Run a mutation: one at a time per server instance (unless exclusive is false, for read-only work) (so two quick clicks can't
 * interleave read-modify-write on the same roster), with errors turned into a
 * readable message instead of a crashed page.
 */
export async function runAction<T>(work: () => Promise<{ message: string; data?: T }>, opts: { exclusive?: boolean } = {}): Promise<ActionResult<T>> {
  let job: Promise<{ message: string; data?: T }>;
  if (opts.exclusive === false) job = work();
  else {
    job = queue.then(work, work);
    queue = job.catch(() => undefined);
  }
  try {
    const { message, data } = await job;
    return { ok: true, message, data };
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) {
      const first = err.issues[0];
      const where = first?.path.length ? `${first.path.join(".")}: ` : "";
      return { ok: false, error: `Invalid input. ${where}${first?.message ?? ""}`.trim() };
    }
    console.error(err);
    return { ok: false, error: err instanceof Error ? err.message : "Something went wrong." };
  }
}
