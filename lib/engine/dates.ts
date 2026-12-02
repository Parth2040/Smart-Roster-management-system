import type { ISODate, MonthKey, Weekday } from "./types";

/**
 * Date helpers. All arithmetic happens in UTC on plain calendar dates, so the
 * result never depends on the server's or the browser's time zone.
 */

export const WEEKDAY_CODES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;
export const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isMonthKey(value: string): value is MonthKey {
  return MONTH_RE.test(value);
}

export function isISODate(value: string): value is ISODate {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function toUTC(date: ISODate): Date {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}

function fromUTC(d: Date): ISODate {
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function weekdayOf(date: ISODate): Weekday {
  return toUTC(date).getUTCDay() as Weekday;
}

export function addDays(date: ISODate, n: number): ISODate {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

/** Whole days from a to b (b - a). */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

export function monthOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

/** Every date in the month, in order. */
export function daysInMonth(month: MonthKey): ISODate[] {
  if (!isMonthKey(month)) throw new Error(`Invalid month: ${month}`);
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return fromUTC(d).slice(0, 7);
}

export function inRange(date: ISODate, start: ISODate, end: ISODate): boolean {
  return date >= start && date <= end;
}

export interface WeekBlock {
  /** Monday of the calendar week (may fall in the previous month). */
  monday: ISODate;
  /** Days of this week that fall inside the month. */
  days: ISODate[];
  /** True when the whole Monday–Sunday week is inside the month. */
  full: boolean;
}

/** Monday–Sunday weeks of a month, clipped to the month. */
export function weeksOfMonth(month: MonthKey): WeekBlock[] {
  const blocks: WeekBlock[] = [];
  for (const date of daysInMonth(month)) {
    const wd = weekdayOf(date);
    const monday = addDays(date, wd === 0 ? -6 : 1 - wd);
    const last = blocks[blocks.length - 1];
    if (last && last.monday === monday) last.days.push(date);
    else blocks.push({ monday, days: [date], full: false });
  }
  for (const b of blocks) b.full = b.days.length === 7;
  return blocks;
}

// Fixed names instead of toLocaleString, so the server and every browser print exactly the same text.
export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export function formatDate(date: ISODate): string {
  const d = toUTC(date);
  return `${WEEKDAY_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
}

export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

/** A timestamp shown in Indian Standard Time, e.g. "13 Jan 2027, 14:05 IST". Deterministic on server and client. */
export function formatTimestamp(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t + 330 * 60_000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} IST`;
}
