import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "How it works" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="px-5 py-4">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-slate-700">{children}</div>
    </Card>
  );
}

const HARD = [
  ["Coverage gap / understaffed", "An open brand process has fewer people than its minimum that day."],
  ["Working on approved leave", "Approved leave and comp-off always win."],
  ["No weekly off", "Each Monday–Sunday week needs the person's weekly offs (fewer if leave or holidays already give rest)."],
  ["Too many days in a row", "Includes the end of last month, so runs across the month boundary are caught."],
  ["Shift clash", "Covering a morning and an evening process on the same day."],
  ["Over capacity", "Own work plus cover is more than the person's daily capacity."],
  ["Untrained cover", "Covering a process the person isn't trained for."],
];

const SOFT = [
  ["Preferred day off missed", "Met when coverage allows; never at the cost of a gap."],
  ["Unfair Sundays", "Someone gets no Sunday off while teammates get several."],
  ["Cross-pod backup", "Allowed, but same-pod help is preferred."],
  ["Idle workday", "Rostered on a day with nothing open: better as a day off."],
];

export default function AboutPage() {
  return (
    <>
      <header className="border-b border-slate-200 bg-white px-4 py-4 md:px-6">
        <h1 className="text-lg font-semibold text-slate-900">How it works</h1>
        <p className="mt-1 text-sm text-slate-500">The rules the planner follows and how it decides. Reliability first: the engine decides, the AI only explains.</p>
      </header>
      <div className="mx-auto max-w-4xl space-y-4 p-4 md:p-6">
        <Section title="The model">
          <p>
            Coverage is measured per <strong>brand × process</strong>, not per person. Each brand process has its own operating calendar (365 days, no public
            holidays, or Sundays and public holidays off, or custom days), a minimum headcount, optional day overrides (e.g. 3 on Saturdays, or closed on a specific
            date), a shift and an effort. A brand&apos;s calendar is separate from anyone&apos;s working pattern: it says when the client needs cover, not who works.
          </p>
          <p>
            People own brand processes (primary) and may be designated backups. Skills say which processes someone could cover. Each person has weekly offs, a
            limit on consecutive working days, preferred off days and a daily capacity.
          </p>
        </Section>

        <Section title="Generating a month">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Fixed facts first: approved leave and comp-off, public holidays, and days when everything a person owns is closed.</li>
            <li>Absences that are already known get backups before weekly offs are placed, so a backup isn&apos;t sent off on the day they&apos;re needed.</li>
            <li>
              Weekly offs are placed week by week, most constrained people first (sole owners). Every candidate day is <em>tried</em>: the off is applied, backups are found,
              the cost is measured (gaps, backups needed, preference, fairness), and the trial is rolled back. The cheapest day wins.
            </li>
            <li>Long working runs are broken up; rest rules win over coverage, and any gap that causes is reported, never hidden.</li>
            <li>Remaining gaps get backups in a fixed order: designated backup → same pod and trained → other pod and trained (then same brand, lightest load).</li>
            <li>Unneeded backups are released, and the whole result goes through an independent validator that does not trust the generator.</li>
          </ol>
          <p>The same input always gives the same roster. A full month for 32 people and 43 brand processes takes well under a second.</p>
        </Section>

        <Section title="Hard rules vs preferences">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-semibold tracking-wide text-red-700 uppercase">Hard: must hold</div>
              <ul className="space-y-1">
                {HARD.map(([t, d]) => (
                  <li key={t}>
                    <strong>{t}.</strong> {d}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold tracking-wide text-amber-700 uppercase">Soft: best effort</div>
              <ul className="space-y-1">
                {SOFT.map(([t, d]) => (
                  <li key={t}>
                    <strong>{t}.</strong> {d}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p>When a hard rule can&apos;t be met (e.g. the only trained backup is also on leave), the roster still saves, the issue is shown with the reason, and publishing it needs a written override.</p>
        </Section>

        <Section title="Changes after the roster is made">
          <p>
            Record an absence and preview two outcomes before saving: what breaks if nobody steps in, and what an automatic re-plan does. The re-plan uses{" "}
            <strong>minimal change</strong>: everyone keeps their current days; only the gaps are filled (a backup, or a weekly off moved within the same week).
          </p>
          <p>
            A sole owner being out is covered by a trained backup; one of three being out may need nothing if the other two still meet the minimum. Published
            rosters are versioned, and every change is logged with hard issues before → after. An optional webhook (<code>ROSTER_WEBHOOK_URL</code>) is called on
            publish and on post-publish changes, e.g. to notify a Slack channel.
          </p>
        </Section>

        <Section title="Manual edits">
          <p>
            Click any cell to change a status, add or remove backup cover, or move a weekly off. Edits go into a draft; the entire roster is re-validated after
            each one, so you see new and resolved issues before saving. The server re-applies your edits to the stored roster and validates again; it never trusts
            a roster sent by the browser. Edited cells are locked, so regenerating keeps them.
          </p>
        </Section>

        <Section title="AI explanations">
          <p>
            On the Conflicts page, &quot;Explain with AI&quot; sends only the facts of one issue (the rule, who is off and why, and the fixes the engine has already checked)
            to Gemini, which writes a short explanation for a manager. It can&apos;t change the roster or invent a fix. Without an API key, the same facts produce a
            template explanation, so the feature never breaks.
          </p>
        </Section>

        <Section title="Demo data">
          <p>
            32 people in 4 pods, 25 brands, 5 processes. 80% of brands are run by one person; the rest by 2–3 people. December 2026 is published; January 2027 is a
            draft. January has one deliberate impossible day: the only two people trained for Nimbus returns are both out on 29 January, so the planner flags it
            instead of hiding it. All names are fictional.
          </p>
        </Section>
      </div>
    </>
  );
}
