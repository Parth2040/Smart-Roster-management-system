import type { DayStatus, Severity } from "../engine/types";

/** One place for status and severity colours and labels. */
export const STATUS_META: Record<DayStatus, { label: string; short: string; cell: string; dot: string }> = {
  WORK: { label: "Working", short: "", cell: "bg-white text-slate-700", dot: "bg-slate-300" },
  WEEK_OFF: { label: "Weekly off", short: "Off", cell: "bg-sky-100 text-sky-800", dot: "bg-sky-400" },
  LEAVE: { label: "Leave", short: "L", cell: "bg-amber-100 text-amber-900", dot: "bg-amber-400" },
  COMP_OFF: { label: "Comp-off", short: "CO", cell: "bg-violet-100 text-violet-800", dot: "bg-violet-400" },
  HOLIDAY: { label: "Public holiday", short: "H", cell: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-400" },
};

export const STATUS_ORDER: DayStatus[] = ["WORK", "WEEK_OFF", "LEAVE", "COMP_OFF", "HOLIDAY"];

export const SEVERITY_META: Record<Severity, { label: string; badge: string; ring: string; text: string }> = {
  hard: { label: "Hard rule", badge: "bg-red-100 text-red-800 ring-red-200", ring: "ring-2 ring-red-500", text: "text-red-700" },
  soft: { label: "Preference", badge: "bg-amber-100 text-amber-900 ring-amber-200", ring: "ring-2 ring-amber-400", text: "text-amber-800" },
  info: { label: "Info", badge: "bg-slate-100 text-slate-700 ring-slate-200", ring: "ring-1 ring-slate-300", text: "text-slate-600" },
};

/** How a brand-process is staffed on a day (the coverage heatmap's four states). */
export type CoverageState = "closed" | "owners" | "backup" | "short";

export const COVERAGE_META: Record<CoverageState, { label: string; cell: string }> = {
  owners: { label: "Covered by its owners", cell: "bg-emerald-100 text-emerald-800" },
  backup: { label: "Covered with a backup", cell: "bg-indigo-200 font-semibold text-indigo-900" },
  short: { label: "Short", cell: "bg-red-200 font-bold text-red-900" },
  closed: { label: "Closed", cell: "bg-slate-50 text-slate-300" },
};

export const SHIFT_LABEL = { MORNING: "Morning", GENERAL: "General", EVENING: "Evening" } as const;

export const CHANGE_KIND_LABEL: Record<string, string> = {
  GENERATE: "Generated",
  REPAIR: "Auto-repair",
  EDIT: "Manual edit",
  PUBLISH: "Published",
  UNPUBLISH: "Unpublished",
  ABSENCE: "Absence",
  LEAVE: "Leave",
  HOLIDAY: "Holiday",
};

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
