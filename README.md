# Smart Roster: monthly rosters that keep every brand covered

A browser-based roster tool for a support-operations team that runs several processes (CS, abandoned-cart conversion, NDR, returns, RTO) for many D2C brands. It plans a month for 30+ people, checks that every brand process is staffed on every day it operates, explains every conflict it can't solve, and absorbs changes such as a sick call without rebuilding the roster.

**Live app:** https://smart-roster-management-system-gilt.vercel.app · **Approach note:** [docs/APPROACH.md](docs/APPROACH.md)

> All people, brands and data in the demo are fictional.

---

## What you can do in it

| Area | What it does |
|---|---|
| **Overview** | Coverage %, hard vs preference issues, backups used, pods, brands at risk, setup checks, a **fairness report** (weekly offs, Sundays off, backup days and holidays worked per person), recent changes. Generate, auto-repair, regenerate and publish from here. |
| **Roster** | Six views: **Company** (everyone, grouped by pod), **Coverage** (brand process × day heatmap: covered / covered with a backup / short / closed), **Pod**, **Brand**, **Process** and **Employee** (a calendar with own work and backup cover). Click a date to see who covers each brand process that day and who could step in. Click a cell to edit it; every edit is re-validated before you save. CSV export. |
| **Conflicts** | Every issue with the reason it happened (who is off and why, who could cover and why they can't), up to five **fixes checked against the full roster** (each one says what it resolves and what it would break), one-click apply, and **Explain with AI**. |
| **Changes** | Record an absence after the roster was made and preview two outcomes before saving: *if nobody steps in* and *after an automatic re-plan*. Then a full change log (hard issues before → after, what the engine moved, post-publish flag). |
| **Setup** | People (rest rules, preferred offs, skills, capacity), pods and leads, brands, each brand's **process calendars** (365 days / no public holidays / Sundays and public holidays off / custom days, min staff, weekday or date overrides, shift, effort), owners and designated backups, processes, holidays, leave (with approval). Everything is editable without code changes. |

Brief scenarios are one click away at the top of the Changes page: *sole owner calls in sick*, *one of three on a shared process is out*, *a pod lead is away for a week*.

---

## Run it locally

Requirements: Node.js 20.12 or newer.

```bash
npm install
npm run dev          # http://localhost:3000
```

No keys are needed. Without Supabase settings the app uses a local JSON file (`data/local-db.json`) and seeds the demo company on first load. Other commands:

```bash
npm test             # 60 tests: engine, demo scenarios, repository, server actions
npm run typecheck
npm run lint
npm run build
npm run seed         # reset the demo data (Supabase if configured, else the local file)
npm run check        # typecheck + lint + tests in one go (run before every commit)
```

### With Supabase and Gemini

1. Create a Supabase project. In **SQL Editor**, run [`supabase/schema.sql`](supabase/schema.sql).
2. Copy `.env.example` to `.env.local` and fill in `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API).
3. Optional: `GEMINI_API_KEY` from Google AI Studio for AI explanations; `ROSTER_WEBHOOK_URL` to be notified when a roster is published or a published roster changes.
4. `npm run seed` (or just open the app: an empty database is seeded automatically).

### Deploy on Vercel

Import the GitHub repository in Vercel, add the same environment variables, and deploy. Without Supabase variables a deployment still works, but in server memory only: changes can reset. The header shows which store is in use.

---

## Architecture

```
Browser (React 19 client components)
  │  views, editing draft, impact previews ── run the same engine locally for instant feedback
  ▼
Next.js 16 App Router (server components + server actions, zod-validated)
  │  every write re-applies the change on the stored roster and re-validates it
  ▼
Scheduling engine  lib/engine/   pure TypeScript, no I/O, deterministic
  │  calendar · context · generator/repair · validator · suggestions · stats
  ▼
Repository  lib/db/   Supabase (Postgres, RLS on, service key server-side only)
                      or a file/memory store with the same interface
AI layer    lib/ai/   Gemini explains an issue from engine facts; template fallback
```

Key decisions:

- **The engine decides; the AI only explains.** Scheduling is deterministic code that can be tested and defended. The model gets one issue's facts plus the fixes the engine already validated, and can't change the roster. Swapping Gemini for another provider means changing one function.
- **The validator never trusts the generator.** Generation, manual edits and suggested fixes all go through the same independent validator. Tests check that the generator's report and the validator's always agree.
- **The server never trusts the browser.** The client sends *actions* (e.g. "move Priya's off from Thu to Sun"), not a roster. The server applies them to the stored roster, re-validates, and refuses edits that add hard issues unless the manager confirms.
- **The same engine runs in both places.** Previews in the browser and saves on the server compute the same result.

---

## Assumptions

The brief leaves some information out on purpose. These are the choices made; all of them are configurable in Setup.

- **Weeks run Monday to Sunday.** Each person gets `offs_per_week` (default 1) weekly offs per week. Leave, comp-off and public holidays already give rest, so they reduce how many offs are needed. A short first week of the month needs an off only if it has 4 or more days, unless last month's roster shows otherwise. A short last week is left to next month.
- **At most 6 working days in a row** by default (per person). Last month's final 14 days are read so runs across the month boundary are caught.
- **A working person covers all of their own brand processes that are open that day.** Each brand process has an *effort* (share of a day) and each person a *capacity* (default 1.5). Backup cover can't exceed capacity.
- **One general shift by default.** A shift field (morning / general / evening) exists so that covering two shifts on one day is flagged.
- **Backups come from skills.** Anyone trained for the process can cover it, in this order: designated backup → same pod → other pod. Cross-pod cover is allowed but flagged as a preference issue.
- **Working a public holiday earns a comp-off** (shown as information). Comp-off is taken as an approved comp-off leave.
- **Approved leave is a hard fact; pending leave is information only.** Approving it re-plans the roster.
- **Public holidays are company-wide.** Each brand process decides whether it is open on them.
- **No logins.** It's a public demo with a reset button. The database can't be reached from the browser at all, because RLS is on with no policies.

---

## How I think about it

### 1. How did you model employees, brands, processes, pods, and their relationships?

The key decision is that **coverage is measured per brand × process**, not per brand or per person. A `brand_process` row is one client need: "Zestly Foods · CS". It carries its own operating calendar (working weekdays, open on holidays or not), a minimum headcount, day overrides ("3 on Saturdays", "closed on 26 Jan"), a shift and an effort. This is how the same brand can run CS seven days a week while its NDR desk takes Sundays off.

People connect to brand processes through `assignments` with a role: **PRIMARY** (an owner, who works it on their working days) or **BACKUP** (designated first choice to step in). `skills` on the employee say which processes they *could* cover. Pods group people and brands, and each has a lead. Holidays and leave are dated facts. A roster is one row per person per day (`WORK`, `WEEK_OFF`, `LEAVE`, `COMP_OFF`, `HOLIDAY`) plus any brand processes they cover as a backup that day.

So **a brand's operating calendar and a person's schedule are separate objects**. The first says when the client needs someone; the second says who works. Coverage is the join between them. Column names match the domain types exactly, so rows from Postgres *are* engine objects, with no mapping layer to get wrong.

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?

Generation is **greedy placement plus repair**, deterministic, in about 50 ms for the demo month:

1. **Fixed facts first.** Approved leave, comp-off and public holidays are placed, along with days when everything a person owns is closed.
2. **Known absences get backups.** This happens *before* weekly offs are placed, so a backup isn't sent off on the day they're needed.
3. **Weekly offs, week by week.** The most constrained people go first: sole owners of a process. Every candidate day is **tried**: the off is applied, backups are found for the gap it creates, the cost is measured, and the trial is undone. The cost covers gaps, backups needed and their quality, broken rest rules, missed preferences, and pod-mates off on the same day. The cheapest day wins, ties break the same way every time, and the result is the same for the same input.
4. **Long working runs are broken up.** Rest beats coverage: if that leaves a gap, the gap is reported.
5. **Remaining gaps are filled.** First with backups; failing that, by moving someone's weekly off within the same week. Backups that are no longer needed are released, and repair passes run until nothing changes.
6. **The result goes through the validator**, which knows nothing about how the roster was built. It checks every rule (11 hard, 6 preference, 2 info) and attaches a plain-English reason to each issue: who owns the process, their status that day, who else is trained and why each one can't help.

A randomised test generates 300 different company setups across four months and checks the guarantees: the generator never breaks a rest rule or puts someone to work on leave; it never overloads anyone or splits their shifts; the generator's report always equals the validator's; the same input gives the same roster; and repairing an unchanged roster changes nothing.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?

There is no special case. Both fall out of the per-brand-process model, but the engine treats them differently where it matters:

- **Single-owner brand processes** (20 of 25 demo brands are run by one person) are the most fragile. Their owners are scheduled first. Their weekly off is scored by what covering it costs, so it lands on a day when a trained backup is free, ideally a designated backup or a pod-mate already working that brand. Closed days count: a "Sundays off" brand's owner simply gets Sunday off at no cost.
- **Shared brand processes** (e.g. Zestly Foods CS: 3 owners, 2 needed daily, 3 on Saturdays) are measured against their headcount. One owner's off is free as long as the others still meet the minimum, so weekly offs are spread so the owners aren't off together. Backups are only added when the count really drops below the minimum.
- **Brands split by process** (Aurora: different people on CS, ACC and NDR) are simply several single-owner brand processes. Each person keeps their own weekly-off pattern.

Setup checks flag structural risk before any roster exists: a process with no owner, one that is open 7 days with nobody else trained, more required staff than owners, or an owner overloaded by their own assignments.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

Demo: Priya Nair runs every process for Brewhaus Coffee (CS is open 365 days); she calls in sick on Wed 13 Jan. On the **Changes** page the impact appears before anything is saved:

- **If nobody steps in:** "Brewhaus Coffee · CS has nobody working on Wed 13 Jan", the same for ACC, and the brands affected.
- **After automatic re-plan:** the engine finds a trained colleague with capacity and a compatible shift, in order (designated backup → same pod → other pod, preferring someone already on that brand, then the lightest load). If nobody is free, it tries moving a trained colleague's weekly off within the week. It shows exactly which cells change; everyone else's days stay as they are.

If no fix exists, the gap stays visible as a hard issue with the reason and the manager's options. The demo has three deliberately impossible days, each for a different reason. On 15 Jan, a public holiday, Riya (the RET owner) is sick and Kavya (the only other person trained for RET) is on planned leave. On 21 Jan Velvet Vogue's evening ACC desk has nobody: Sana is sick, the floater is on leave, and everyone else trained is already on the general shift. On 30 Jan Velvet's sale day needs 2 people on that evening desk and only 1 is possible. The app says exactly that for each, and suggests training someone, moving the leave, or a day override if the client agrees. Publishing anyway needs a written reason that is logged.

### 5. How does your system handle conflicting requirements or insufficient staffing?

Rules are split into **hard constraints** (coverage and minimum staffing, no work on approved leave, weekly offs, max consecutive days, shift clashes, capacity, cover only by trained people) and **preferences** (preferred off day, fair Sundays, same-pod backups, no idle working days).

Preferences are scored, never enforced: a required coverage day always beats a preferred weekly off. When hard rules collide, rest and leave win over coverage, because the alternative is quietly overworking someone. The resulting gap is then **reported, never hidden**. The roster still saves so the manager can act, but the issue has its reason, ranked fixes (each one tested against the whole roster, showing what it resolves and what it breaks) and the decisions only a person can make. Publishing with open hard issues needs an explicit, logged override.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?

**Automated:** the parts that are tedious and error-prone for people. Placing weekly offs across 30+ people and 43 brand processes, finding and ranking backups, checking every rule after every change, re-planning around approved leave and holidays with minimal change, and explaining issues.

**Left to people:** decisions with consequences outside the roster. These are approving leave, publishing (and overriding hard issues), applying a suggested fix, regenerating a whole month (which can move offs people already planned around), structural setup changes (the manager clicks *repair* when ready), and anything the engine can't do legitimately: asking someone to move approved leave, training a new backup, or agreeing a lower headcount with a client. Cells a manager edits are **locked**, so automation never undoes a human decision. The AI is limited to explaining; it has no write access.

The engine is right about rules, but it doesn't know that Kavya is happy to cover remotely or that a client will accept one person on a holiday. Those calls stay with the manager.

### 7. If the company doubled its team and brand count, what would you change about your solution?

At 60 people and 50 brands the current engine still runs in well under a second; the issues would be organisational and quality ones rather than speed:

- **Optimiser for the weekly-off step.** I'd move it to a constraint solver (e.g. OR-Tools CP-SAT) with the same hard/soft split. Greedy placement is explainable and fast, but a solver finds better global trade-offs (fairness, preferences) as the search space grows. The validator, the repair step for small changes and the explanations would stay as they are.
- **Partition by pod:** plan and lock pods independently, with cross-pod backups as a second pass, so one pod's change never reshuffles another's.
- **Roles and approvals:** pod leads edit and approve their pod and managers publish. Today there are no logins.
- **Data and performance:** proper row-level policies per role, incremental validation (only re-check the days and people a change touches), and paging the grids by pod.
- **Skills with proficiency levels** and per-client rules (e.g. "only certified agents on brand X").

### 8. If you had one additional week to work on this, what would you improve first?

1. **Comparison of alternative plans.** Generate two or three rosters with different weightings (coverage-first, preference-first, fairness-first) and show the trade-offs side by side.
2. **Longer-horizon fairness.** The fairness report covers one month; I'd carry Sunday-off, backup and holiday-work counts across months and feed them into weekly-off scoring, so the same people don't absorb extra work every month.
3. **Role-based access and an approval flow** for pod leads, with notifications to the people whose days change, not just a webhook.
4. **Excel / Google Sheets export** in the layout the ops team already uses, and import of the current roster to start from.
5. **More end-to-end tests** in a real browser for the editing flows (the engine and server actions already have 60 tests).

---

## Project structure

```
app/                  pages (overview, roster, issues, changes, setup/*) and server actions
  actions/            roster.ts, setup.ts, ai.ts (+ tests)
components/           UI: roster grids, cell editor, day panel, issues board, change desk, setup forms
lib/engine/           the scheduling engine (pure TypeScript) and its tests
lib/db/               Store interface, Supabase and file/memory stores, repository, seed
lib/seed/demo.ts      the demo company (32 people, 4 pods, 25 brands, 5 processes, 43 brand processes)
lib/ai/explain.ts     Gemini explanation with a template fallback
lib/server/           data loading, validation schemas, shared mutation steps, webhook
supabase/schema.sql   Postgres schema (RLS on, no policies)
```

## Demo data at a glance

- **32 people, 4 pods** (Atlas, Beacon, Comet, Delta), each with a lead who is also the designated backup for their pod's 365-day processes; one floater.
- **25 brands:** 20 run by one person (80%); 3 with two people; 2 with three. Includes brands split by process (Aurora) and a process shared by three people (Zestly Foods CS, 2 needed daily, 3 on Saturdays).
- **43 brand processes:** 12 open 365 days, 16 closed on public holidays, 15 closed on Sundays and public holidays. One evening-shift process; date overrides such as "2 on Republic Day".
- **Holidays:** 25 Dec, 1 Jan, 15 Jan (Makar Sankranti), 26 Jan (Republic Day). Leave includes a pending request and a comp-off.
- **December 2026** is published with no hard issues. **January 2027** is a draft with 99.8% coverage and three deliberate, explained conflicts: two days with nobody available (a rare skill; an evening shift) and one short-staffed sale day.
