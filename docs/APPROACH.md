# Approach note

## The problem, as I framed it

A roster isn't a calendar; it's a coverage problem. The client doesn't care who works on Sunday, only that *Brewhaus Coffee · CS* has someone. So the unit of planning is the **brand × process** (43 of them in the demo). Each one has its own operating calendar, minimum headcount, day overrides, shift and effort. People are attached to brand processes as owners or designated backups, and skills say who *could* cover what. A brand's calendar (when the client needs cover) is kept separate from a person's schedule (when they work). The roster is the join between the two, and every rule is checked against it.

## Solution

- **Deterministic scheduling engine** in pure TypeScript (`lib/engine`), with no I/O. It runs on the server and, for instant previews, in the browser.
  - Fixed facts go in first: leave, comp-off, holidays and closed days.
  - Known absences get backups before weekly offs are placed.
  - Weekly offs are placed week by week, sole owners first. Each candidate day is scored by **trying it**: apply the off, find backups, measure gaps and preference cost, roll back.
  - Then rest-rule fixes, backup filling (designated → same pod → other pod) and release of unneeded backups. Repair passes run until nothing changes.
  - A month for 32 people takes about 50 ms.
- **Independent validator.** It doesn't trust the generator. It checks 11 hard rules, 6 preferences and 2 information items, and attaches a plain-English reason to each issue: who is off, why, who else is trained and why they can't help. Manual edits and suggested fixes go through the same validator.
- **Change handling with minimal disruption.** When someone becomes unavailable, the roster is *repaired* rather than regenerated: everyone keeps their days and only the gap is filled. The UI shows "if nobody steps in" next to "after re-plan" before anything is saved. Approving leave or changing holidays re-plans the affected months automatically.
- **Suggested fixes, checked before they're shown.** Each candidate is applied to a copy of the roster and fully re-validated, so it says exactly what it resolves and what it breaks.
- **AI explains, the engine decides.** Gemini receives one issue's facts and the already-validated fixes and writes a short explanation for a manager. It has no write access, and without a key a template explanation built from the same facts is used.
- **Stack:** Next.js 16 (App Router, server actions with zod validation), React 19, Tailwind 4, Supabase Postgres (RLS on, no policies; service key server-side only), Vercel. Without a database it falls back to a local file store with the same interface.

## Key decisions and trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| Greedy + trial scoring + repair instead of a solver | Fast, deterministic, every move explainable; repair keeps changes small | Not globally optimal. A CP-SAT solver is the next step at larger scale. |
| Hard rules vs preferences | A coverage day must beat a preferred off; rest and leave beat coverage | Some gaps are reported instead of being "solved" by overworking someone |
| Report, never hide | An invalid roster that looks valid is the worst outcome | The manager sees open issues and must decide; publishing needs a logged reason |
| Server re-applies edit *actions* | The browser is never trusted with a full roster | Slightly more code than saving the grid |
| Locked manual cells | Automation never undoes a human decision | Regenerate can't touch those cells |
| No logins | Keeps the demo open for reviewers | Roles and approvals are future work |

## How it's verified

There are 60 automated tests:
- Calendar rules, generation and validation.
- The brief's change scenarios.
- The repository's cascading deletes.
- Every server action, including input validation, the hard-issue guard on edits, versioning after publish, the webhook and the AI fallback.
- A randomised invariant test that generates **300 company setups** and checks four guarantees:
  - The generator never breaks a rest rule, never puts anyone to work on leave and never overloads anyone.
  - Its report equals the independent validator's.
  - The same input always gives the same roster.
  - Repairing an unchanged roster changes nothing.
