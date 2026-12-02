"use server";

import { z } from "zod";
import { explainIssue, type Explanation } from "@/lib/ai/explain";
import { validateRoster } from "@/lib/engine/validate";
import { loadConfig, loadRoster } from "@/lib/db/repo";
import { runAction, UserError, type ActionResult } from "@/lib/server/result";
import { openStore } from "@/lib/server/roster-ops";
import { monthSchema } from "@/lib/server/schemas";

/**
 * "Explain with AI". Read-only: the explanation never changes the roster.
 * Answers are cached per roster version, and calls are rate-limited so a
 * public demo can't burn through the free API quota.
 */

const cache = new Map<string, Explanation>();
const recent: number[] = [];
const LIMIT = 12; // calls per minute per server instance

function allowCall(): boolean {
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= LIMIT) return false;
  recent.push(now);
  return true;
}

const input = z.object({ month: monthSchema, issueKey: z.string().min(1).max(300) });

export async function explainIssueAction(raw: z.input<typeof input>): Promise<ActionResult<Explanation>> {
  return runAction(async () => {
    const { month, issueKey } = input.parse(raw);
    const store = await openStore();
    const [config, stored] = await Promise.all([loadConfig(store), loadRoster(store, month)]);
    if (!stored) throw new UserError("There is no roster for that month.");
    const issue = validateRoster(config, stored.roster).find((i) => i.key === issueKey);
    if (!issue) throw new UserError("This issue is no longer in the roster. Reload the page.");
    const cacheKey = `${month}|${stored.row.version}|${stored.row.updated_at}|${issueKey}`;
    const hit = cache.get(cacheKey);
    if (hit) return { message: "Explanation ready.", data: hit };
    if (process.env.GEMINI_API_KEY && !allowCall()) {
      throw new UserError("Too many AI requests in the last minute. Try again shortly.");
    }
    const explanation = await explainIssue(config, stored.roster, issue);
    if (explanation.source === "gemini") {
      if (cache.size > 300) cache.clear();
      cache.set(cacheKey, explanation);
    }
    return { message: "Explanation ready.", data: explanation };
  }, { exclusive: false });
}
