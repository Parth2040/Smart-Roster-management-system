"use client";

import { Bot, CalendarDays, Check, CheckCircle2, Copy, Search, Sparkles, Wand2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { explainIssueAction } from "@/app/actions/ai";
import { saveEditsAction } from "@/app/actions/roster";
import type { Explanation } from "@/lib/ai/explain";
import { Context } from "@/lib/engine/context";
import { formatDate } from "@/lib/engine/dates";
import { suggestFixes } from "@/lib/engine/suggest";
import type { Config, Issue, MonthKey, Roster, Severity } from "@/lib/engine/types";
import { ISSUE_TITLES, sortIssues, validateRoster } from "@/lib/engine/validate";
import type { RosterRow } from "@/lib/db/types";
import { cx, SEVERITY_META } from "@/lib/ui/status";
import { RichText } from "./rich-text";
import { Badge, Button, Card, EmptyState, inputClass } from "./ui";
import { NoticeBar, useAction } from "./use-action";

type Filter = Severity | "all";

export function IssuesBoard({ month, config, roster, row, initialIssue }: { month: MonthKey; config: Config; roster: Roster; row: RosterRow; initialIssue: string | null }) {
  const ctx = useMemo(() => new Context(config, month), [config, month]);
  const issues = useMemo(() => sortIssues(validateRoster(config, roster)), [config, roster]);
  const counts = useMemo(() => {
    const c = { hard: 0, soft: 0, info: 0 };
    for (const i of issues) c[i.severity]++;
    return c;
  }, [issues]);
  const initial = initialIssue ? issues.find((i) => i.key === initialIssue) : undefined;
  const [filter, setFilter] = useState<Filter>(initial?.severity ?? (counts.hard ? "hard" : counts.soft ? "soft" : "all"));
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(initial?.key ?? null);
  // Lives here (not in the detail panel) so the result message survives the
  // refresh that follows an applied fix, when the fixed issue disappears.
  const apply = useAction();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return issues.filter((i) => (filter === "all" || i.severity === filter) && (!q || `${i.message} ${i.details.join(" ")} ${ISSUE_TITLES[i.code]}`.toLowerCase().includes(q)));
  }, [issues, filter, query]);
  const selected = issues.find((i) => i.key === selectedKey) ?? visible[0] ?? null;

  if (issues.length === 0) {
    return (
      <EmptyState title="No conflicts">
        Every operating brand process is covered, everyone gets their weekly offs, and no preference is broken.
      </EmptyState>
    );
  }

  const tabs: { id: Filter; label: string; n: number }[] = [
    { id: "hard", label: "Hard rules", n: counts.hard },
    { id: "soft", label: "Preferences", n: counts.soft },
    { id: "info", label: "Info", n: counts.info },
    { id: "all", label: "All", n: issues.length },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="flex max-h-[calc(100vh-10rem)] flex-col">
        <div className="space-y-2 border-b border-slate-100 p-3">
          <div className="flex flex-wrap gap-1" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={filter === t.id}
                onClick={() => setFilter(t.id)}
                className={cx("rounded-md px-2.5 py-1 text-xs font-medium", filter === t.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}
              >
                {t.label} <span className="tabular-nums opacity-70">{t.n}</span>
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-slate-400" aria-hidden />
            <input className={`${inputClass} pl-8`} placeholder="Search by person, brand, date…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {visible.map((i) => (
            <li key={i.key}>
              <button type="button" onClick={() => setSelectedKey(i.key)} className={cx("w-full px-3 py-2.5 text-left hover:bg-slate-50", selected?.key === i.key && "bg-indigo-50")}>
                <div className="flex items-center gap-2">
                  <Badge className={SEVERITY_META[i.severity].badge}>{ISSUE_TITLES[i.code]}</Badge>
                  {i.date ? <span className="text-[11px] text-slate-500">{formatDate(i.date)}</span> : null}
                </div>
                <div className="mt-1 text-sm text-slate-800">{i.message}</div>
              </button>
            </li>
          ))}
          {visible.length === 0 ? <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches.</li> : null}
        </ul>
      </Card>

      <div className="space-y-3">
        <NoticeBar notice={apply.notice} />
        {selected ? <IssueDetail key={selected.key} ctx={ctx} month={month} config={config} roster={roster} row={row} issue={selected} apply={apply} /> : null}
      </div>
    </div>
  );
}

function IssueDetail({ ctx, month, config, roster, row, issue, apply }: { ctx: Context; month: MonthKey; config: Config; roster: Roster; row: RosterRow; issue: Issue; apply: ReturnType<typeof useAction> }) {
  const result = useMemo(() => suggestFixes(config, roster, issue.key), [config, roster, issue.key]);
  const ai = useAction();
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const meta = SEVERITY_META[issue.severity];

  return (
    <div className="space-y-4">
      <Card className="px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className={meta.badge}>{meta.label}</Badge>
          <span className="text-xs font-medium text-slate-500">{ISSUE_TITLES[issue.code]}</span>
          {issue.date ? <span className="text-xs text-slate-500">· {formatDate(issue.date)}</span> : null}
        </div>
        <h2 className="mt-2 text-base font-semibold text-slate-900">{issue.message}</h2>
        {issue.details.length ? (
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
            {issue.details.map((d, n) => (
              <li key={n}>{d}</li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {issue.employee_ids.map((id) => (
            <Link key={id} href={`/roster?month=${month}&view=employee&id=${id}`} className="rounded bg-slate-100 px-2 py-1 text-slate-700 hover:bg-slate-200">
              {ctx.employeeName(id)}
            </Link>
          ))}
          {issue.brand_id ? (
            <Link href={`/roster?month=${month}&view=brand&id=${issue.brand_id}`} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-slate-700 hover:bg-slate-200">
              <CalendarDays className="size-3" aria-hidden /> {ctx.brandById.get(issue.brand_id)?.name ?? "Brand"} roster
            </Link>
          ) : null}
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Wand2 className="size-4 text-indigo-600" aria-hidden /> Suggested fixes
            </h3>
            <p className="text-xs text-slate-500">Each option was applied to a copy of the roster and fully re-validated.</p>
          </div>
        </div>
        {result.suggestions.length === 0 ? (
          <p className="px-4 py-4 text-sm text-slate-600">No automatic fix exists with the current setup. See the options below.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {result.suggestions.map((s, n) => {
              const newHard = s.introduces.filter((i) => i.severity === "hard");
              return (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-900">
                        {n === 0 ? <Badge className="mr-1 bg-indigo-50 text-indigo-700 ring-indigo-200">Best</Badge> : null}
                        {s.title}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">{s.rationale}</p>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="size-3" aria-hidden /> resolves {s.resolves.filter((i) => i.severity !== "info").length}
                        </span>
                        {s.introduces.length ? <span className={newHard.length ? "text-red-700" : "text-amber-700"}>adds {s.introduces.length}: {s.introduces.slice(0, 2).map((i) => i.message).join(" · ")}</span> : <span className="text-slate-500">no new problems</span>}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant={n === 0 ? "primary" : "secondary"}
                      disabled={apply.pending}
                      onClick={() => apply.run(() => saveEditsAction({ month, actions: s.actions, summary: `Fix: ${s.title}`.slice(0, 200), acknowledged: true }))}
                    >
                      Apply
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {result.manualOptions.length ? (
          <div className="border-t border-slate-100 bg-slate-50 px-4 py-3">
            <h4 className="text-xs font-semibold text-slate-600">Manager options</h4>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
              {result.manualOptions.map((m, n) => (
                <li key={n}>{m}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {row.status === "PUBLISHED" ? <p className="px-4 pb-3 text-[11px] text-amber-800">This roster is published: applying a fix creates a new version and is logged.</p> : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Bot className="size-4 text-violet-600" aria-hidden /> Explain in plain English
            </h3>
            <p className="text-xs text-slate-500">The AI only explains; the engine decides. It sees just this issue&apos;s facts and the checked fixes.</p>
          </div>
          <Button size="sm" disabled={ai.pending} onClick={() => ai.run(() => explainIssueAction({ month, issueKey: issue.key }), (res) => res.ok && res.data && setExplanation(res.data))}>
            <Sparkles className="size-3.5" aria-hidden /> {ai.pending ? "Thinking…" : explanation ? "Explain again" : "Explain with AI"}
          </Button>
        </div>
        <div className="px-4 py-3">
          {explanation ? (
            <>
              <RichText text={explanation.text} />
              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <Badge className={explanation.source === "gemini" ? "bg-violet-50 text-violet-700 ring-violet-200" : "bg-slate-100 text-slate-600 ring-slate-200"}>
                  {explanation.source === "gemini" ? `AI · ${explanation.model}` : "Template from engine facts"}
                </Badge>
                {explanation.notice ? <span>{explanation.notice}</span> : null}
                <CopyButton text={explanation.text} />
              </div>
            </>
          ) : ai.notice?.tone === "error" ? (
            <NoticeBar notice={ai.notice} />
          ) : (
            <p className="text-sm text-slate-500">Ask for a short explanation you could forward to a team lead.</p>
          )}
        </div>
      </Card>
    </div>
  );
}

/** Copy an explanation as plain text (Markdown markers removed) to paste into chat or email. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const plain = text.replace(/\*\*/g, "");
  return (
    <button
      type="button"
      className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(plain);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check className="size-3.5 text-emerald-600" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
