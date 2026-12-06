# Smart Roster: a plain-language walkthrough

This document explains how the Smart Roster project works, from the problem it solves down to what each button does and what the tests prove. It was written by reading the code, not just the README, so where the plan and the code differ, the code wins (see [Plan vs code](#13-plan-vs-code-differences-worth-knowing)).

Contents

1. [The problem it solves](#1-the-problem-it-solves)
2. [Six ideas that explain everything](#2-six-ideas-that-explain-everything)
3. [A tour of the app, page by page](#3-a-tour-of-the-app-page-by-page)
4. [How the roster engine works](#4-how-the-roster-engine-works)
5. [What happens on the server when you click something](#5-what-happens-on-the-server-when-you-click-something)
6. [The data model](#6-the-data-model)
7. [Where data is stored](#7-where-data-is-stored)
8. ["Explain with AI"](#8-explain-with-ai)
9. [Folder structure](#9-folder-structure)
10. [What the tests check](#10-what-the-tests-check)
11. [The demo company](#11-the-demo-company)
12. [Where to look when…](#12-where-to-look-when)
13. [Plan vs code: differences worth knowing](#13-plan-vs-code-differences-worth-knowing)

---

## 1. The problem it solves

A support-operations company runs several kinds of work (customer support, abandoned-cart conversion, NDR, returns, RTO) for about 25 D2C brands, with 30+ staff. Every month someone has to build a roster: who works which day, who is off, and who covers for whom.

That is hard by hand because:

- **Most brands are run by one person.** If that person is off, the brand has nobody unless someone trained steps in.
- **Every brand process has its own calendar.** One brand's CS runs 365 days a year, its NDR desk is closed on Sundays, another closes on public holidays, and a sale day needs extra people.
- **People have rules too.** At least one weekly off per week, at most 6 days in a row, no work on approved leave, a daily workload limit, and preferences such as "Sunday off please".
- **Things change after the roster is published.** Someone calls in sick, and the manager needs to know immediately what breaks and how to fix it without reshuffling everyone.

Smart Roster builds the month automatically, checks every rule, **explains every problem it can't solve instead of hiding it**, suggests fixes that have been tested against the whole roster, and handles changes with as little disruption as possible.

The guiding principle, from the brief: *a reliable roster with honest conflict reports beats a pretty UI that produces invalid rosters.*

---

## 2. Six ideas that explain everything

If you understand these six ideas, the rest of the code follows naturally.

1. **Coverage is measured per brand × process ("brand process").** The client doesn't care who works on Sunday, only that *Brewhaus Coffee · CS* has someone. Each brand process is one row with its own calendar, minimum headcount, shift and effort. The demo has 43 of them.

2. **A brand's calendar and a person's schedule are separate things.** The calendar says *when the client needs cover*. The roster says *who works*. Coverage is the join between them: on each day, count the people working who own that brand process (or are covering it as backup) and compare with what's required.

3. **People relate to brand processes in three ways:**
   - **Owner (PRIMARY):** works it on every day they work and it's open.
   - **Designated backup (BACKUP):** first choice to step in.
   - **Skill:** trained in the process (e.g. "can do RET"), so they *could* cover it for any brand.

   Backups are always chosen in the order **designated backup → same pod → other pod**.

4. **Rules come in three strengths.**
   - **Hard rules** must hold, for example coverage, no work on leave, weekly offs and the consecutive-days limit.
   - **Preferences (soft)** are best effort, for example a preferred day off, fair Sundays and same-pod backups.
   - **Info** items are just facts, for example "worked a holiday, earns a comp-off".

   Coverage beats preferences. Rest and leave beat coverage: if the only way to cover a day is to overwork someone, the gap is reported instead.

5. **The validator never trusts the generator.** One independent function, `validateRoster()`, checks *every* roster, whether it came from the generator, a manual edit or a suggested fix. The tests check that the generator's own report always equals the validator's.

6. **The engine decides; the AI only explains.** All scheduling is deterministic TypeScript, so the same input always gives the same roster. The AI (Gemini) only turns facts the engine already computed into a short explanation, and it has no way to change the roster.

Two smaller ideas you'll see everywhere:

- **Locked cells.** Any cell a manager edits is marked `is_manual` and `locked`. Regenerating or repairing never overwrites a locked cell, so automation never undoes a human decision.
- **Minimal-change repair.** After a change, the roster is *repaired*, not rebuilt: everyone keeps their days and only the gap is filled.

---

## 3. A tour of the app, page by page

### The frame around every page

- **Sidebar**: Overview, Roster, Conflicts, Changes, Setup. The first four keep the selected month in the link (`?month=2027-01`).
- **Page header** (`components/page-header.tsx`):
  - **Month switcher:** ‹ and › move one month. Clicking the month name lists every month that has a roster.
  - **Status badge:** "Draft · v3" or "Published · v2", or "No roster".
  - **Storage badge:** "Supabase", "Local file store" or "Demo memory store (may reset)". This tells you where data is being saved (see [section 7](#7-where-data-is-stored)).
  - "Updated …" and "published …" timestamps.
- **Roster controls** (`components/roster-controls.tsx`) appear in the header of Overview, Roster and Conflicts:

| Control | When it shows | What it does |
|---|---|---|
| **Generate *Month*** | No roster exists yet | Builds the month from scratch. |
| **Auto-repair** (or **Repair**) | A roster exists | Re-plans with the fewest possible edits: fills gaps, moves weekly offs, releases unneeded backups. Everyone else's days stay. If nothing can be fixed automatically, it says so. |
| **Regenerate** | A roster exists | Asks for confirmation, then rebuilds the whole month. Locked cells are kept; everything else may move. A published roster goes back to **draft** and its version goes up. |
| **Publish** | Roster is a draft | Opens a dialog. With no hard issues it just publishes. With open hard issues it requires a written reason (at least 5 characters), and the button becomes **Publish with override**. The reason goes into the change log. |
| **Unpublish** | Roster is published | Moves it back to draft (logged). |

### Overview (`/`, `app/page.tsx`)

The manager's dashboard for one month. If no roster exists it shows an empty state with a **Generate** button and **Reset demo data**.

- **Five stat tiles:**
  - **Coverage %:** required staff-slots that are filled. Green at 100%, amber at 99% or more, red below.
  - **Hard issues.**
  - **Preference issues.**
  - **Backup assignments:** person-days spent covering someone else.
  - **Fully covered days:** days with no shortfall, out of the month's days.
- **Needs attention:** the first 6 hard issues, earliest first, with the engine's explanation. Clicking one opens it on the Conflicts page.
- **Pods:** people, brands and hard issues per pod, with the lead's name. The pod name links to the Roster's Pod view.
- **Brands at risk:** brands with hard issues (worst first, up to 6), plus a count of how many brands are run by a single person.
- **Setup checks:** structural problems found before any planning (see [4.6](#46-setup-checks-problems-no-algorithm-can-fix)), with a link to Setup.
- **Fairness:** per person, grouped by pod: working days, weekly offs, leave, Sundays off (amber when zero), backup days (with a small bar) and holidays worked. Names link to that person's Employee view.
- **Recent changes:** the latest 3 entries from the change log, with "hard before → after" and an "After publish" badge when applicable.
- **Reset demo data:** wipes everything and reloads the demo company. It asks for confirmation first.

### Roster (`/roster`, `components/roster/*`)

The working grid. Above the grid there are **six view tabs**, a selector for the pod/brand/process/person (in the four views that need one), and **CSV** and **Print** buttons.

- **The address decides the view.** The view and selection are read from the URL (`?view=brand&id=b-brewhaus`), so a link from Overview, Conflicts or Changes always opens the view it names, and switching month keeps the open view.
- **Tabs follow what you last chose.** Click a person's cell (or pick one in a selector) and the other tabs open on what belongs with them: Pod shows their pod, Brand their brand, Process their process, Employee their calendar.
- **Date highlight.** A link can carry `&from=…&to=…`. Those days are shown as a yellow column in every view, with a bar to clear it. The Changes page uses this after an absence is applied.

**The six views**

| View | What you see |
|---|---|
| **Company** | Everyone, grouped by pod (lead named), one row per person, one column per day. Cell colour shows status: white = working, blue = weekly off, amber = leave, violet = comp-off, green = public holiday. "+1" means they're also covering others. A lock icon marks locked cells, a pink dot marks unsaved edits, and a red or amber ring marks a cell with an issue. |
| **Coverage** | A heatmap with one row per brand process and one column per day. Plain green = covered by its owner, indigo **B** = a backup is covering, red **0/1** = short, grey = closed. A count (*staffed/required*) is shown only when it is short or more than one person is needed. Hovering a cell names who is on it and which owner is away. |
| **Pod** | The coverage heatmap for that pod's brands, then the pod's people (lead first) plus anyone from another pod covering one of its brands this month. |
| **Brand** | The coverage heatmap for that brand's processes, then everyone involved: owners, designated backups, and anyone who covered it this month. |
| **Process** | The heatmap for one process (e.g. all NDR desks across brands), then the owners of that process and anyone covering it this month. |
| **Employee** | A summary card: pod, rest rules, preferred days, what they own (or "Floater"), and counts for working, weekly offs, leave, Sundays off, backup days and longest run. Below it is a calendar of their month. |

Every view ends with **Issues in this view**: hard and preference issues filtered to that scope. Clicking an issue jumps to the cell or day, and **Suggestions** opens it on the Conflicts page.

**Clicking a date header** opens the **day panel** (`day-panel.tsx`):

- Every open brand process that day, shortest first, with *staffed/required* and who is on it ("· backup" marks cover).
- Owners who aren't working, and why.
- For short ones, **Could cover:** the top 3 candidates with their tier. If there are none, **Nobody free:** with each trained person's reason (on leave, wrong shift, no capacity…).
- **Not working:** everyone off, grouped by status.

Clicking any name opens that person's cell editor.

**Clicking a cell** opens the **cell editor** (`cell-editor.tsx`) for one person on one day:

- **Status buttons:** Working, Weekly off, Leave, Comp-off, Public holiday.
- **Move this weekly off to…:** only on a weekly-off cell. It lists the working days in the same week.
- **Own work:** each process they own, with *staffed/required* that day, or "closed".
- **Cover as backup:** processes they're trained for that are open that day, shortest first. Each is tagged *designated backup*, *same pod* or *other pod*, with shift, effort, staffing and a "can't: …" reason if they're blocked. Buttons are **Cover** and **Stop covering**. You can still add a blocked cover, but it will be flagged.
- **Checks for this day:** every issue touching this person on this date.

**Editing is a draft.** Each click adds an *action* to an unsaved list. The browser applies it to a copy and re-runs the full validator instantly, so a pink **draft bar** appears with:

- the number of edits, **hard issues before → now**, how many were resolved and how many are new;
- the first new hard issues by name;
- a note that saving creates a new version, if the roster is published;
- **Undo** (last edit), **Discard** (all edits), and **Save changes**. If the draft adds hard issues, the button becomes **Save anyway…**, then **Confirm: save with N new hard issue(s)**.

The browser warns you if you try to leave with unsaved edits. Saved cells become locked.

### Conflicts (`/issues`, `components/issues-board.tsx`)

The page for understanding and fixing problems.

- **Left: the list.**
  - Tabs: **Hard rules / Preferences / Info / All**, with counts.
  - A **search box** that matches the person, brand, date or wording.
  - Each row shows the issue type, the date and the message.
- **Right: the selected issue.**
  - Severity, type, date, the message and a bullet list of **why**. For example: who owns it and their status, who else is trained and why each can't help.
  - Links to the affected person's calendar and the brand's roster.
  - **Suggested fixes:** up to 5. Each shows:
    - a title and rationale;
    - **resolves N**;
    - **adds N: …** or **no new problems**;
    - an **Apply** button.

    The first is marked **Best**. Every suggestion was applied to a copy of the roster and fully re-validated before it was shown. Apply saves it straight away as a logged edit.
  - **Manager options:** things only a person can do, for example ask someone to move approved leave, train someone in the skill, agree a lower headcount with the client, or call someone in from an off day for a comp-off.
  - **Explain in plain English:** an **Explain with AI** button. It shows the explanation with a badge saying whether it came from the AI or from the built-in template, plus a **Copy** button that copies it as plain text.

### Changes (`/changes`, `components/change-desk.tsx`, `change-log.tsx`)

For absences that arrive *after* the roster was made.

**Record an absence** (left card):

- **Scenario chips** (demo month only) fill the form in one click:
  - *Sole owner calls in sick*
  - *One of three on a shared process is out*
  - *A pod lead is away for a week*
- **Who:** the person, with a line showing what they own.
- **From / To:** the dates.
- **Type:** Sick, Planned/emergency leave, or Comp-off.
- **Note:** optional.
- **How to handle it:**
  - **Re-plan automatically** finds backups and moves weekly offs with the fewest changes.
  - **Only mark the days** records the absence and leaves the gaps for you to fix on the Conflicts page.
- **Apply change:** records it as approved leave and handles every month that has a roster in that date range. Afterwards a **See it in the roster** row links straight to that person's Employee, Pod, Brand, Process, Coverage and Company views with the absence dates highlighted.

**Impact preview** (right card). This is computed in the browser before anything is saved, and the mode you chose is highlighted. It has two columns:

- **If nobody steps in:**
  - hard issues before → after;
  - the new hard issues, each with its first reason;
  - **Brands hit**.
- **After automatic re-plan:**
  - how many cells change;
  - hard issues before → after;
  - anything still unresolved;
  - the engine's decision log (lines such as "*name* covers Brewhaus Coffee · CS on Wed 13 Jan (designated backup)" or "*name*'s weekly off moved from … to … so … is covered").

**Change log:** every generate, repair, edit, absence, leave, holiday, publish and unpublish for the month, newest first. Each entry shows its type, summary, timestamp, **hard before → after** and an **After publish** badge if the roster was already published. Expanding an entry shows **What the engine did**, **New issues** and **Resolved**.

### Setup (`/setup/*`, `components/setup/*`)

Six tabs: **People, Pods, Brands & calendars, Processes, Holidays, Leave**. Each page starts with a **setup checks** banner, which is green when everything passes and amber with a list otherwise. It is opened automatically when any check is hard.

- **People:**
  - A table with name, pod, what they own ("floater" if nothing), skills, rest rules, preferred offs and capacity. Badges mark *Pod lead* and *Inactive*.
  - A **search** box and **Add person**.
  - Edit and delete buttons. Deleting removes their assignments, leave and roster rows; the dialog suggests unticking *Active* instead to keep history.
  - Form fields: Name, Pod, Weekly offs (per Monday–Sunday week), Max working days in a row, Daily capacity (workload units), Comp-off balance, Preferred weekly-off days, skills (*Can back up*) and *Active*.
- **Pods:** name and lead (chosen from the pod's members). Deleting a pod keeps its people and brands, just without a pod.
- **Brands & calendars:**
  - The brand list shows each process as a badge (code · calendar · min staff) and the people involved, plus how many brands are single-person.
  - Opening a brand gives one card per process:
    - **Operating calendar:** a preset (365 days / every day except public holidays / Sundays & public holidays off / Custom).
    - **Working days:** editable when the calendar is Custom.
    - **Min staff**, **Shift** (Morning / General / Evening) and **Effort** (share of a day, e.g. 0.5).
    - **Day overrides:** a weekday ("3 on Saturdays") or a specific date. A date set to 0 closes it; a date above 0 opens it even if it's normally closed.
    - **Active**, plus **Save calendar** and **Reset**.
    - **Owners** and **Designated backups**, with remove buttons, an "Also trained for…" line, and **Add person** as Owner or Backup.
  - **Add a process to this brand** creates one with sensible defaults: Sundays and holidays off, min 1, General shift, effort 0.5.
  - **Edit brand** and **Delete brand** sit at the top.
- **Processes:** code (2–8 letters or digits) and name. Deleting removes the process from every brand, from people's skills, and from backup cover in rosters.
- **Holidays:** date and name. Saving or deleting **re-plans the affected months immediately**.
- **Leave:**
  - Filter: All / Pending / Approved.
  - **Add leave**, with person, dates, type (Planned / Sick / Comp-off), status (Approved / Pending) and a note.
  - **Approve** or move back to pending, edit, and delete.
  - Only approved leave affects the roster. Approving, editing or deleting approved leave **re-plans the affected months immediately**. Pending leave shows up only as an *info* item.

**An important rule** (top of `app/actions/setup.ts`):

- **Dated facts** (approved leave, holidays) re-plan rosters automatically.
- **Structural changes** (people, assignments, calendars, rules) never rewrite a roster by themselves. The roster is simply re-validated on the next page load, new problems show up, and the manager clicks **Repair** when ready. Save messages say so, for example "Repair the roster to apply it".

---

## 4. How the roster engine works

Everything lives in `lib/engine/`, as pure functions with no database, network or UI. The same code runs on the server (to save) and in the browser (for instant previews), so both always agree.

### 4.1 The building blocks

- **`types.ts`:** the vocabulary. Field names match the database columns exactly, so a database row *is* an engine object with no translation layer.
- **`dates.ts`:** plain-date helpers (no time zones). It also splits a month into Monday–Sunday weeks.
- **`calendar.ts`:** "how many people does this brand process need on this date?" (`requirementOn`). The precedence is:
  1. inactive → 0;
  2. a **date override** wins over everything (it can open or close a day);
  3. not one of its working weekdays → closed;
  4. public holiday and not open on holidays → closed;
  5. otherwise min staff, or a **weekday override** such as SAT = 3.
- **`context.ts`:** a read-only index of the setup for one month, built once and shared. It holds active people and brand processes sorted by id (a fixed order makes results deterministic), who owns what, who is a designated backup, everyone's skills (owning a process counts as having the skill), the required headcount per brand process per day, and approved and pending leave per person per day.
- **`model.ts` (`RosterModel`):** a mutable grid of person × day that answers the questions everything else asks:
  - Who covers this brand process today?
  - How loaded is this person, and on which shifts?
  - How many days in a row have they worked? This looks back into the last 14 days of the previous month when that roster exists.
  - **`coverBlocker`:** can this person take this cover today, and if not, why? Reasons: not working, already covering it, not trained, already on another shift, or no capacity left.
  - **`backupCandidates`:** everyone who *can* cover, ranked by tier (designated → same pod → other pod), then someone already working on the same brand, then the lightest load, then id.
- **`rules.ts`:** the weekly-off rule, shared by the generator and the validator so they can't disagree.
  - A full week needs `offs_per_week` offs.
  - A short first week of the month counts last month's days if that roster exists; otherwise it needs an off only if it has 4 or more days in this month.
  - A short last week is left to next month.
  - Leave, comp-off and holiday days reduce how many offs are needed.

### 4.2 Generating a month (`generate.ts`)

The method is "greedy placement plus repair". It is fast (about 50 ms for the demo month), deterministic and explainable. The steps:

1. **Fixed facts first.** For every person and day:
   - approved leave → LEAVE (or COMP_OFF);
   - a floater on a public holiday → HOLIDAY;
   - all of the person's own processes closed that day → WEEK_OFF, or HOLIDAY if they're closed only because of the holiday;
   - otherwise → WORK.

   When rebuilding, locked cells are kept as they are.
2. **Cover known absences first.** Any brand process left short by leave gets backups *before* weekly offs are placed, so a backup isn't then sent home on the very day they're needed.
3. **Place weekly offs, week by week.** The most constrained people go first: owners of a process with no spare owner. After them come people with fewer Sundays off so far, then by id. For each person, every possible day is **tried for real**: apply the off, find backups for whatever it leaves short, measure the cost, then undo. The cost is:

   | Item | Cost |
   |---|---|
   | Each day over the consecutive-days limit | +5000 |
   | Each slot left short with nobody able to cover | +1000 |
   | Each backup *person* needed | +30 |
   | …extra if that backup is same pod / other pod | +5 / +60 |
   | It's their preferred day off | −45 |
   | …but not if it makes next week's preferred day unreachable | (bonus removed) |
   | Each pod-mate already off that day | +2 (spreads offs out) |

   The cheapest day wins; ties go to the later day. In plain terms, a preferred day is worth asking one colleague to cover, but never two people or a gap.
4. **Break up runs that are too long.** The preferred fix is to move that week's existing off into the run; the fallback is an extra off. Rest wins over coverage, so if this leaves a gap, the gap is reported.
5. **Fill remaining gaps.** First with backups (ranked as above). If none are available, it **moves someone's weekly off within the same week**: an owner first, then a trained colleague. It only does this if the move creates no new hard problem.
6. **Release backups that are no longer needed**, then run steps 5–6 once more, because releasing spare cover can free capacity for a later fix.
7. **Validate** with the independent validator. Anything unsolved becomes an issue with an explanation, and the generator's decision log gets a line ending "Needs a manager decision."

After that, up to 3 extra **repair passes** run, keeping a pass only if it isn't worse. Some fixes only become possible after an earlier one.

The generator also returns a **decision log** (`PlanNote[]`) of backups added, offs moved, leave applied and unresolved problems. That is what you see in the Changes preview and the change log.

### 4.3 Checking a roster (`validate.ts`)

The validator looks at any roster against the current setup. It checks 19 things:

| Severity | Code | What it means |
|---|---|---|
| hard | `COVERAGE_GAP` | An open brand process has nobody on a day. |
| hard | `UNDERSTAFFED` | Fewer people than required (e.g. 2 of 3 on a Saturday). |
| hard | `WORK_ON_LEAVE` | Rostered to work on approved leave. |
| hard | `NO_WEEKLY_OFF` | Fewer weekly offs than required in a week. |
| hard | `MAX_CONSECUTIVE` | Too many working days in a row (also across the month boundary). |
| hard | `SHIFT_CLASH` | Working two different shifts on one day. |
| hard | `OVER_CAPACITY` | Total effort above the person's capacity. |
| hard | `UNSKILLED_COVER` | Covering a process they aren't trained for. |
| hard | `COVER_WHILE_OFF` | Listed as backup on a day they're off. |
| hard | `NOT_ROSTERED` | A person has no entry for some days (e.g. added after generation). |
| hard | `INVALID_STATUS` | "Public holiday" on a non-holiday, or cover for a deleted process. |
| soft | `PREFERENCE_VIOLATED` | Preferred off day not met in some weeks (with which weeks). |
| soft | `UNFAIR_SUNDAYS` | Among co-owners who *want* Sundays off, one got 2+ more than another. |
| soft | `CROSS_POD_BACKUP` | Backup taken from another pod. |
| soft | `LEAVE_MISMATCH` | Marked on leave without an approved leave on record. |
| soft | `COMP_OFF_OVERDRAWN` | More comp-off days than balance + holidays worked this month. |
| soft | `IDLE_WORKDAY` | Working on a day none of their brands operate and covering nothing. |
| info | `HOLIDAY_WORKED` | Worked a public holiday, so earns a comp-off. |
| info | `PENDING_LEAVE` | A pending request; the roster assumes they work. |

Every coverage issue comes with **details** written for a manager:

- each owner and their status that day (e.g. "on sick leave", "on weekly off (locked by a manager)");
- anyone covering as backup;
- then either "Could cover: X (designated backup), Y (same pod, skilled)…", or "Nobody trained is free: A is on planned leave; B is already on a general shift…", or "Nobody else is trained for RET."

Each issue has a stable **key** (for example `COVERAGE_GAP|bp-id|2027-01-15`), so issues can be compared before and after a change.

### 4.4 Suggesting and applying fixes (`suggest.ts`, `apply.ts`, `impact.ts`)

- **Actions** are the only way a roster changes: `ADD_COVER`, `REMOVE_COVER`, `MOVE_OFF`, `SET_STATUS`. `applyActions` returns a new roster and marks every touched cell manual and locked (absence "mark only" mode leaves them unlocked).
- **`suggestFixes`** builds candidate fixes for one issue:
  - **Gap or understaffed:** each of the top 4 backup candidates; a team of several when more than one person is missing; or bring an owner or trained colleague back from a weekly off by moving it within the week (with backfill for the day the off moves to).
  - **Work on leave:** mark them on leave, plus backfill.
  - **Missing off or too many days:** give an off on each working day of that week or run, plus backfill.
  - **Capacity, shift, untrained or cross-pod cover:** hand that cover to someone better, or remove it.
  - **Leave mismatch:** set the day back to working. **Idle workday:** mark them off.
  - **Preference:** move the off to the preferred day.

  Every candidate is **applied to a copy and re-validated**. A candidate is kept only if it fixes the issue or at least improves staffing. Candidates are ranked by: resolves the target (else +400), new hard issues (+1000 each), new soft issues (+15 each), other hard issues fixed (−40 each), plus a small base cost by tier. The top 5 are shown, along with manager-only options.
- **`diffIssues`** compares two issue lists by key into *added / resolved / unchanged*. `summarizeDiff` counts them and lists the brands hit. That is what feeds every "hard before → after" in the UI.

### 4.5 Re-planning after an absence (`repairRoster`)

`repairRoster` runs the same pipeline as generation in **repair mode**: it starts from the existing roster and keeps *every* cell (not just locked ones), then only fixes what's broken.

- Approved leave is applied. A cancelled leave puts the person back to work.
- Backups that are no longer needed are released.
- The new gap is filled with backups or a weekly-off swap within the week.

Its decision log lists exactly which cells changed. The tests prove that repairing an unchanged roster changes nothing.

### 4.6 Setup checks: problems no algorithm can fix

`setup-check.ts` (`validateSetup`) inspects the setup itself, before any roster exists:

- **Hard checks:**
  - `NO_OWNER`: a brand process nobody owns.
  - `PRIMARY_SHIFT_CLASH`: someone owns processes on different shifts.
  - `PRIMARY_OVERLOAD`: someone's own processes exceed their capacity on a busy weekday.
- **Soft checks:**
  - `STRUCTURAL_SHORTAGE`: it needs more people than it has owners.
  - `NO_BACKUP_POSSIBLE`: open 7 days and nobody else is trained.
  - `UNKNOWN_REFERENCE`: links to deleted things.
  - `POD_LEAD_MISMATCH`: the lead isn't in the pod.

### 4.7 Numbers for the dashboard (`stats.ts`)

- `coverageMatrix` produces the heatmap: required, staffed, who, and which of them are backups.
- `summarize` produces the Overview tiles and the fairness table: slots required vs met, coverage %, fully covered days, and per person their statuses, Sundays off, backup days and holidays worked.

---

## 5. What happens on the server when you click something

All writes go through **server actions** in `app/actions/`:

- `roster.ts`: generate, repair, save edits, publish, unpublish, record absence, reset demo.
- `setup.ts`: everything on the Setup pages.
- `ai.ts`: explanations.

The common pattern:

1. **Validate input with zod** (`lib/server/schemas.ts`). Everything from the browser is untrusted. Ids, months, dates, weekdays and override keys are all checked, and a bad request gets a readable error instead of a crash.
2. **Run one write at a time** (`lib/server/result.ts`, `runAction`). Mutations are queued per server instance, so two quick clicks can't interleave read-modify-write. Errors become messages; `UserError` messages are shown to the manager as they are.
3. **The server never trusts a roster from the browser.** For a manual edit the browser sends *actions* ("move Priya's off from Thu to Sun"). The server:
   - loads the stored roster and checks every id exists and every date is in that month;
   - re-applies the actions and re-validates;
   - refuses edits that add hard issues unless `acknowledged` is true (that's the "Save anyway…" confirmation).
4. **`commitRoster`** (`lib/server/roster-ops.ts`) is the shared save step:
   - it writes only the cells that changed;
   - it logs the change with hard issues before → after, plus what was added, resolved and done;
   - if the roster was published, it bumps the version and fires the webhook.
5. **`revalidatePath`** refreshes every page so the new state shows.

**Publishing:**

- Publishing with hard issues requires a note, which is logged.
- After publishing, every saved change bumps the version and is marked "after publish".
- Regenerating sends the roster back to draft.

**Webhook** (`lib/server/notify.ts`): if `ROSTER_WEBHOOK_URL` is set, a JSON POST is sent for `roster.published` and `roster.changed`. It runs after the response, with a 5-second timeout, so a slow webhook never slows the app.

**Reading** (`lib/server/data.ts`): each page calls `getWorkspace(month)`. That opens the store (seeding the demo on first use), loads the setup, the roster, the list of rosters and the change log, then **re-validates the roster against the current setup on every load**. That is why a structural change shows up as new issues immediately, without rewriting the roster.

---

## 6. The data model

Eleven tables (`supabase/schema.sql`, mirrored in `lib/db/types.ts`). Field names are identical in Postgres and in the engine.

| Table | What a row is | Key fields |
|---|---|---|
| `pods` | A team that backs itself up first | `name`, `lead_id` |
| `employees` | A person | `pod_id`, `offs_per_week` (default 1), `max_consecutive` (6), `preferred_off_days` (0 = Sun … 6 = Sat), `skills` (process ids), `capacity` (default 1.5 workload units), `comp_off_balance`, `active` |
| `processes` | A kind of work | `code` (CS, ACC, NDR, RET, RTO…), `name` |
| `brands` | A client | `pod_id`, `active` |
| `brand_processes` | **One client need, the unit of coverage** | `brand_id`, `process_id`, `calendar_rule` (ALL_365 / NO_PH / NO_SUN_PH / CUSTOM: a label; the engine reads the next two fields), `working_days`, `open_on_holidays`, `min_staff`, `day_overrides` (`{"SAT": 3, "2027-01-26": 0}`), `shift` (MORNING / GENERAL / EVENING), `effort` (share of a day), `active` |
| `assignments` | A person's role on a brand process | `employee_id`, `brand_process_id`, `role` (PRIMARY = owner, BACKUP = designated backup) |
| `holidays` | A company-wide public holiday | `date`, `name` |
| `leaves` | Time off | `employee_id`, `start_date`, `end_date`, `type` (PLANNED / SICK / COMP_OFF), `status` (APPROVED / PENDING), `note` |
| `rosters` | One month's roster | `id` = `roster-YYYY-MM`, `month`, `status` (DRAFT / PUBLISHED), `version`, `generated_at`, `updated_at`, `published_at`, `publish_note` |
| `roster_entries` | One person on one day | key (`roster_id`, `employee_id`, `date`); `status` (WORK / WEEK_OFF / LEAVE / HOLIDAY / COMP_OFF), `extra_cover` (brand processes covered as backup that day), `is_manual`, `locked`, `note` |
| `roster_changes` | The audit log | `kind` (GENERATE, REPAIR, EDIT, ABSENCE, LEAVE, HOLIDAY, PUBLISH, UNPUBLISH), `summary`, `details` (JSON: notes, added, resolved, cells), `hard_before`, `hard_after`, `after_publish` |

**How coverage is computed from this:** a person whose entry is WORK counts toward every brand process they **own** that is open that day, plus every brand process in their `extra_cover`. Their **load** is the sum of `effort` over all of those, and it must stay within their `capacity`.

**Comp-off:** working a public holiday earns one (an info item). Taking one is an approved COMP_OFF leave. The validator warns if more are taken than `comp_off_balance` plus holidays worked this month.

**Deletes cascade the same way in both stores.** `lib/db/repo.ts` does every cascade explicitly, and the Postgres foreign keys are a second safety net:

- deleting a brand process also removes its assignments and strips it from every roster's `extra_cover`;
- deleting a process also removes it from people's skills;
- deleting an employee removes their leave and roster rows, and clears them as a pod lead;
- deleting a pod leaves its people and brands without a pod.

---

## 7. Where data is stored

`lib/db/store.ts` picks one of three back ends behind the same small interface (`select`, `insert`, `upsert`, `update`, `remove`, `clear`):

| Condition | Store | Where data lives |
|---|---|---|
| `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) **and** `SUPABASE_SERVICE_ROLE_KEY` are set | **SupabaseStore** | Postgres in Supabase. Reads are paged 1000 rows at a time and writes are chunked by 500. |
| Not set, and not running on Vercel | **MemoryStore with a file** | `data/local-db.json`. The whole database is one JSON file (about 330 KB with the demo). It is rewritten after every change, via a temp file and rename so it never ends half-written. |
| Not set, running on Vercel | **MemoryStore without a file** | Server memory only, so it can reset at any time. The header warns "Demo memory store (may reset)". |

The header's storage badge always tells you which one is in use. A `.env.local` file exists in this folder; whether it contains Supabase keys decides which store your local run uses. This walkthrough did not open it, because it may hold secrets.

**Security model.**

- In Supabase, **row-level security is on for every table with no policies**, so the public "anon" key can't read or write anything.
- Only the **service-role key** can, and it is used only on the server: modules that touch it import `server-only`.
- There are no user logins; it's an open demo with a reset button.

**Seeding.**

- The first time the app sees an empty store (no employees and no processes), `ensureSeeded` loads the demo company automatically.
- `npm run seed` (`scripts/seed.ts`) does the same on purpose. It **wipes every table first**, using Supabase if `.env.local` has the keys and the local file otherwise.
- The seed generates **December 2026** and publishes it, then generates **January 2027** as a draft, using December's last 14 days for the consecutive-days check.

---

## 8. "Explain with AI"

Files: `app/actions/ai.ts` (the server action) and `lib/ai/explain.ts` (the logic).

When you click **Explain with AI** on a conflict:

1. **The server looks the issue up again.** It loads the stored roster, re-validates it and finds the issue by its key. If the issue no longer exists, it asks you to reload. The browser can't send made-up facts.
2. **It gathers facts** (`gatherFacts`), all computed by the engine:
   - the issue's title, message, severity and details;
   - for a coverage issue: the brand process, shift, calendar rule and headcount required that day;
   - up to 10 relevant people (owners and trained colleagues) with their role and why each can or can't help;
   - the **already-validated suggested fixes**, with what each would break;
   - the manager-only options.
3. **It asks Gemini** if `GEMINI_API_KEY` is set. The system prompt tells the model to:
   - use only the JSON facts and never invent people, dates, rules or fixes;
   - write plain English for a busy manager, under 140 words;
   - explain what's wrong and why, then give the best 2–3 options with trade-offs;
   - say when only a manager can decide, and never claim to have changed anything.

   It tries `GEMINI_MODEL` (default `gemini-flash-latest`) and then `gemini-flash-lite-latest` if the first is busy, with a 15-second timeout each.
4. **It falls back to a template** if there is no key or both calls fail. The template is built from the same facts:
   - **What is wrong** and **Why**;
   - up to 3 checked options with their trade-offs (or "No automatic fix exists");
   - up to 3 manager options.

   The UI badge says *Template from engine facts* and explains why.
5. **Guard rails:**
   - Gemini answers are **cached** per month, roster version and issue, so asking twice costs nothing.
   - Calls are **rate-limited** to 12 per minute per server instance, so a public demo can't exhaust the free quota.
   - The action is read-only: it never writes to the roster.

---

## 9. Folder structure

```
app/                        Next.js 16 App Router: pages + server actions
  layout.tsx                Sidebar + page frame
  page.tsx                  Overview
  roster/page.tsx           Roster (six views)
  issues/page.tsx           Conflicts
  changes/page.tsx          Changes (record absence + change log)
  setup/                    Setup: layout with tabs; people (page.tsx), pods, brands, brands/[id], processes, holidays, leaves
  actions/                  Server actions: roster.ts, setup.ts, ai.ts (+ __tests__/actions.test.ts)
  error.tsx, not-found.tsx  Error and 404 pages
components/                 React UI
  roster/                   workspace.tsx (views, draft, save), grids.tsx (people grid, heatmap, calendar, legend),
                            cell-editor.tsx, day-panel.tsx
  setup/                    employees, simple (pods/processes/holidays), brands (list, detail, calendar, overrides,
                            assignments), leaves, setup-checks, common (tabs, dialogs, buttons)
  issues-board.tsx          Conflicts page (list, fixes, AI explanation)
  change-desk.tsx           Record an absence + two-column impact preview
  change-log.tsx, fairness-table.tsx, roster-controls.tsx, page-header.tsx, sidebar.tsx, reset-demo.tsx,
  print-button.tsx, dialog.tsx, ui.tsx, rich-text.tsx, use-action.tsx
lib/
  engine/                   The scheduling engine (pure TypeScript, no I/O) + __tests__/
    types, dates, calendar, context, model, rules, generate, validate, suggest, apply, impact, stats, setup-check
  db/                       Storage: types (tables, Store interface), store (picks back end), supabase-store,
                            memory-store (file or memory), repo (load/save, cascades, seeding) + __tests__/
  server/                   Server-only helpers: data (page loading), roster-ops (commit, re-plan), schemas (zod),
                            result (runAction, errors), notify (webhook)
  ai/explain.ts             Facts → Gemini or template explanation
  seed/demo.ts              The fictional demo company + the three Changes scenarios (+ __tests__/)
  ui/                       status.ts (colours, labels), roster-view.ts (grouping, CSV, issue index)
scripts/seed.ts             `npm run seed`: wipe and reload demo data
supabase/schema.sql         Postgres tables, checks, foreign keys, RLS on, service-role grants
test/server-only-stub.ts    Lets Vitest import server-only modules
data/local-db.json          Local file store (only used without Supabase keys)
docs/APPROACH.md            One-page approach note (problem, solution, trade-offs, verification)
PLAN.md                     The original build plan (milestones, data model, rules); some details changed in code
README.md                   Features, how to run, assumptions, eight design answers
AGENTS.md                   Note for AI coding agents: this Next.js version has breaking changes; read its bundled docs
                            (node_modules/next/dist/docs) before writing code. The block is written by `next dev`.
CHAT_CONTEXT.md             Notes carried between AI-assisted work sessions
submission/                 Assessment deliverables: video scripts and transcripts, email draft, project guide
```

**Stack:** Next.js 16.5 (App Router, server components and server actions), React 19.3, Tailwind 4.3, TypeScript, zod 4, `@supabase/supabase-js`, lucide icons, Vitest 5. The UI components are hand-written in `components/ui.tsx`.

**Commands:**

- `npm run dev`: run the app on http://localhost:3000.
- `npm test`: run the tests.
- `npm run typecheck`, `npm run lint`, `npm run build`.
- `npm run check`: typecheck + lint + tests.
- `npm run seed`: wipe and reload the demo data.

---

## 10. What the tests check

There are **60 tests** in 8 files, run with Vitest (`npm test`). They cover the engine, the demo data, the storage layer and every server action. The action tests use a fresh in-memory store each time, with Next.js caching and the webhook stubbed out, and no Gemini key unless a test sets one.

| File | Tests | What they prove |
|---|---|---|
| `lib/engine/__tests__/calendar.test.ts` | 9 | Dates: January 2027, leap years, month arithmetic, Monday–Sunday weeks. Calendars: 365-day processes open on Sundays and holidays; weekday overrides change headcount and date overrides win; NO_PH closes only on holidays; NO_SUN_PH closes Sundays and holidays; a date override can open a closed day; presets are detected. |
| `lib/engine/__tests__/generate.test.ts` | 12 | A sole owner of a 365-day brand gets offs and a backup covers them. The output is deterministic. Coverage beats a preferred day (and the preference is reported). A Sunday-preferring owner gets every Sunday when a backup exists. A Sundays-off brand's owner gets those days naturally. Working a holiday records a comp-off. Leave is covered by a backup. An impossible day is flagged with an explanation. One of three on a shared process out: weekdays hold, the Saturday that needs all three is flagged. Never work on leave, always weekly offs and the consecutive limit when feasible. The consecutive check crosses the month boundary. Locked cells survive regeneration. |
| `lib/engine/__tests__/validate.test.ts` | 8 | A generated roster is clean. The validator flags work on leave; a gap when a sole owner's day becomes an off (with explanation); a missing weekly off and a too-long run; untrained cover, shift clashes, over-capacity and cross-pod cover; people missing from the roster; leave without a record and pending leave. Setup checks find structural problems. |
| `lib/engine/__tests__/change.test.ts` | 6 | Sole owner unavailable: the gap is flagged, a fix is suggested, and applying it resolves the gap. Repair changes only what the change broke. Repair releases a backup when leave is cancelled. Repair plans a new employee without touching anyone else. A brand rule change shows up immediately and repair adapts. When no automatic fix exists, manager options are offered. |
| `lib/engine/__tests__/invariants.test.ts` | 4 | **Randomised stress test:** 75 random company setups in each of 4 months (300 in total), from a seeded random generator so failures are reproducible. For each it checks six guarantees: (1) the generator never puts anyone to work on leave, never skips a weekly off, never breaks the consecutive limit, never uses untrained or off-duty cover, and never leaves anyone unrostered or idle; (2) backups never push anyone over capacity or across shifts; (3) the generator's issue list equals the independent validator's exactly; (4) the same input gives the same roster; (5) repairing an unchanged roster changes nothing; (6) every active person has exactly one entry per day. |
| `lib/seed/__tests__/demo.test.ts` | 6 | The demo matches the brief's staffing pattern and has no setup problems. December is fully valid and January has **exactly** the three deliberate conflicts. Each of the three Changes scenarios: the impact is flagged, and repair keeps everyone else's schedule. |
| `lib/db/__tests__/repo.test.ts` | 3 | Seeding and reloading reproduce the demo exactly. Upserts don't duplicate rows and bump the version on request. Deletes cascade the way the Postgres foreign keys would. |
| `app/actions/__tests__/actions.test.ts` | 12 | **Roster:** generating a month logs it; bad input is rejected, not crashed on; an edit that adds hard issues is refused unless acknowledged, then saved and locked; publishing with hard issues needs a reason, post-publish changes are versioned and the webhook fires; sole owner sick: re-plan covers it, mark-only leaves the gap; regenerating keeps locked cells and returns a published roster to draft. **Setup:** adding a person, a brand, a process and an owner, then repairing, includes them; setup input is validated; approving, adding and deleting leave re-plans; adding a holiday closes no-holiday processes. **AI:** without a key the template is used; with a key Gemini is called, and on failure it falls back. |

---

## 11. The demo company

Defined in `lib/seed/demo.ts`. All names are fictional.

- **32 people in 4 pods:** Atlas, Beacon, Comet and Delta. Each lead owns a small brand and acts as a backup for their pod. There is one **floater** who owns nothing and only covers.
- **25 brands, 43 brand processes, 5 processes.** 20 brands (80%) are run by one person. The interesting multi-person ones:
  - **Aurora Skincare:** 3 people, one per process (CS / ACC / NDR).
  - **Zestly Foods:** 3 people *sharing* CS, which needs 2 a day and 3 on Saturdays.
  - **Nimbus Wellness:** Retention is a rare skill (only 2 people company-wide).
  - **Velvet Vogue:** ACC runs on an **evening** shift and needs 2 on the 30 Jan sale.
  - **Terra Organics:** 2 people share CS; one also owns NDR.
  - Karan owns two brands.
- **Calendars:** 12 processes are open 365 days, 16 are closed on public holidays, and 15 are closed on Sundays and public holidays. There are date overrides (e.g. a Republic Day sale).
- **Holidays:** 25 Dec, 1 Jan, 15 Jan (Makar Sankranti), 26 Jan (Republic Day).
- **Rosters:** December 2026 is published with no hard issues. January 2027 is a draft with about 99.8% coverage and **three deliberate, explained conflicts**:
  - **15 Jan:** Nimbus Retention has nobody on a public holiday. The owner is sick and the only other trained person is on planned leave.
  - **21 Jan:** Velvet Vogue's evening desk has nobody. The owner is sick, the floater is on leave, and everyone else trained is on the general shift.
  - **30 Jan:** Velvet's sale day needs 2 on the evening desk and only 1 is possible.
- **Changes scenarios** (one click on the Changes page):
  - Priya Nair (sole owner of Brewhaus Coffee) is sick on Wed 13 Jan.
  - Aditya Joshi (one of three on Zestly CS) is out Fri 15 – Sat 16 Jan.
  - Rohan Mehta (Beacon lead and main backup) is on leave Mon 4 – Sat 9 Jan.

---

## 12. Where to look when…

| You want to… | Look in |
|---|---|
| Change how weekly offs are chosen | `lib/engine/generate.ts`: the `COST` weights and `offCost` |
| Change who is picked as a backup | `lib/engine/model.ts`: `backupCandidates` and `coverBlocker` |
| Add or change a rule | `lib/engine/validate.ts` (and `types.ts` for the new code). Add a fix in `suggest.ts` if one makes sense. |
| Change the weekly-off rule | `lib/engine/rules.ts` (shared by generator and validator) |
| Change when a brand process is open | `lib/engine/calendar.ts`: `requirementOn` |
| Change what gets saved or logged | `lib/server/roster-ops.ts`: `commitRoster` |
| Add a field to a table | `supabase/schema.sql`, `lib/engine/types.ts`, `lib/db/repo.ts` (`loadConfig`), `lib/server/schemas.ts`, and the Setup form |
| Change the AI prompt or model | `lib/ai/explain.ts` |
| Change the demo data | `lib/seed/demo.ts` (then expect `demo.test.ts` to need updating) |

---

## 13. Plan vs code: differences worth knowing

`PLAN.md` was written before the build. A few things ended up different in the code:

- **No shadcn/ui.** The plan names it, but `package.json` doesn't include it. The UI components are hand-written in `components/ui.tsx`.
- **No `demand.ts` or `availability.ts`.** Required headcount lives in `calendar.ts` and `context.ts`; availability (leave, holidays) is in `context.ts`. Instead there are `context.ts`, `model.ts`, `rules.ts`, `apply.ts`, `stats.ts` and `setup-check.ts`.
- **Capacity.** The plan had a fixed 1.5 hard limit and a `HEAVY_LOAD` warning above 1.0. In the code, capacity is a per-person setting (default 1.5), anything above it is the hard `OVER_CAPACITY`, and there is no `HEAVY_LOAD` code.
- **The rule list grew.** The plan listed 8 hard, 4 soft and 1 info rule. The code has 11 hard, 6 soft and 2 info. The added ones are `COVER_WHILE_OFF`, `NOT_ROSTERED`, `INVALID_STATUS`, `LEAVE_MISMATCH`, `COMP_OFF_OVERDRAWN`, `IDLE_WORKDAY` and `PENDING_LEAVE`.
- **`UNFAIR_SUNDAYS` only applies to people who prefer Sundays off.** Someone who never asked for Sundays can't be treated unfairly on them.
- **No comp-off ledger table.** Comp-off uses a `comp_off_balance` field on the employee plus holidays worked in the month.
- **Richer change log.** `roster_changes` has `kind`, `summary`, a JSON `details` and an `after_publish` flag, rather than plain issue lists.
- **The invariant test checks six guarantees, not four.** The extra ones: no overload or shift split from backups, and exactly one entry per person per day.
