import "server-only";
import { after } from "next/server";

/**
 * Optional webhook (e.g. an n8n or Slack workflow) called when a roster is
 * published or a published roster changes. Set ROSTER_WEBHOOK_URL to enable.
 * Runs after the response is sent, so a slow webhook never slows the app.
 */
export function notifyRosterEvent(event: "roster.published" | "roster.changed", payload: Record<string, unknown>): void {
  const url = process.env.ROSTER_WEBHOOK_URL;
  if (!url) return;
  after(async () => {
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ event, at: new Date().toISOString(), ...payload }),
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      console.warn(`Roster webhook failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}
