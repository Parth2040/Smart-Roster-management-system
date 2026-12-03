import "server-only";
import { Context } from "../engine/context";
import { formatDate } from "../engine/dates";
import { describeStatus, RosterModel } from "../engine/model";
import { ISSUE_TITLES } from "../engine/validate";
import { suggestFixes } from "../engine/suggest";
import type { Config, Issue, Roster } from "../engine/types";

/**
 * AI-assisted explanation of a conflict.
 *
 * The deterministic engine has already decided everything: what the issue is,
 * who is affected, and which fixes are valid (each one pre-validated). The
 * model only turns those facts into a short plain-English explanation with
 * trade-offs. It never changes the roster. Without an API key, or if the call
 * fails, a template explanation is built from the same facts.
 */

export interface Explanation {
  text: string;
  source: "gemini" | "template";
  model?: string;
  notice?: string;
}

interface Facts {
  issue: { title: string; message: string; severity: string; details: string[] };
  calendar?: { brandProcess: string; shift: string; rule: string; requiredThatDay: number };
  peopleThatDay?: { name: string; role: string; status: string }[];
  validFixes: { title: string; rationale: string; alsoChanges: string[] }[];
  managerOnlyOptions: string[];
}

export function gatherFacts(config: Config, roster: Roster, issue: Issue): Facts {
  const ctx = new Context(config, roster.month);
  const model = new RosterModel(ctx, roster.entries, roster.prev_tail ?? []);
  const { suggestions, manualOptions } = suggestFixes(config, roster, issue.key);
  const facts: Facts = {
    issue: { title: ISSUE_TITLES[issue.code], message: issue.message, severity: issue.severity, details: issue.details },
    validFixes: suggestions.map((s) => ({ title: s.title, rationale: s.rationale, alsoChanges: s.introduces.map((i) => i.message) })),
    managerOnlyOptions: manualOptions,
  };
  const date = issue.date;
  if (issue.brand_process_id && date) {
    const bp = ctx.bpById.get(issue.brand_process_id);
    if (bp) {
      facts.calendar = {
        brandProcess: ctx.bpLabel(bp.id),
        shift: bp.shift,
        rule: bp.calendar_rule,
        requiredThatDay: ctx.required(bp.id, date),
      };
      const owners = ctx.ownersOf(bp.id);
      const people = new Set([...owners, ...model.coverBlockers(bp.id, date).map((b) => b.employee_id)]);
      facts.peopleThatDay = [...people].slice(0, 10).map((id) => ({
        name: ctx.employeeName(id),
        role: owners.includes(id) ? "owner" : "trained colleague",
        status: model.coverBlocker(id, bp.id, date) ?? describeStatus(model.status(id, date), ctx.approvedLeave(id, date)?.type),
      }));
    }
  }
  return facts;
}

export function templateExplanation(facts: Facts): string {
  const lines: string[] = [];
  lines.push(`**What is wrong.** ${facts.issue.message}`);
  if (facts.issue.details.length) lines.push(`**Why.** ${facts.issue.details.join(" ")}`);
  if (facts.validFixes.length) {
    lines.push("**Options the engine has checked** (each was re-validated against the whole roster):");
    for (const f of facts.validFixes.slice(0, 3)) {
      lines.push(`- ${f.title}. ${f.rationale}${f.alsoChanges.length ? ` Trade-off: ${f.alsoChanges.join(" ")}` : " No new problems."}`);
    }
  } else {
    lines.push("**No automatic fix exists** with the current setup. This needs a decision:");
  }
  for (const m of facts.managerOnlyOptions.slice(0, 3)) lines.push(`- ${m}`);
  return lines.join("\n");
}

const SYSTEM = [
  "You help an operations manager understand a staff-roster conflict at a customer-support outsourcing company.",
  "Use ONLY the JSON facts provided. Never invent people, dates, rules or fixes.",
  "Write for a busy manager: plain English, no jargon, under 140 words.",
  "Structure: one or two sentences on what is wrong and why; then the best 2-3 options as short bullets with their trade-offs;",
  "say clearly when only a manager decision can resolve it. Do not claim to have changed anything.",
  "Use **bold** for the two short headings 'What is wrong' and 'Options'.",
].join(" ");

export async function explainIssue(config: Config, roster: Roster, issue: Issue): Promise<Explanation> {
  const facts = gatherFacts(config, roster, issue);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { text: templateExplanation(facts), source: "template", notice: "Set GEMINI_API_KEY to get AI-written explanations." };

  // Busy models answer 503/429: try the configured model, then a lighter one,
  // and only then fall back to the template.
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-flash-latest", FALLBACK_MODEL])];
  const prompt = `Facts (JSON):\n${JSON.stringify(facts, null, 1)}\n\nExplain this conflict for the manager.`;
  for (const model of models) {
    try {
      const text = await callGemini(key, model, prompt);
      return { text, source: "gemini", model };
    } catch (err) {
      console.warn(`AI explanation with ${model} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { text: templateExplanation(facts), source: "template", notice: "The AI service could not be reached, so this explanation was written from the engine's own facts." };
}

const FALLBACK_MODEL = "gemini-flash-lite-latest";

async function callGemini(key: string, model: string, prompt: string): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Gemini returned ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
  }
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty answer");
  return text;
}

export function describeIssueDate(issue: Issue): string {
  return issue.date ? formatDate(issue.date) : "";
}
