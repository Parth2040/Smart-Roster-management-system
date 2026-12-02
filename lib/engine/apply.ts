import type { Action, DayStatus, Entry, ISODate, Roster } from "./types";

const key = (employeeId: string, date: ISODate) => `${employeeId}|${date}`;

export interface ApplyOptions {
  /** Mark touched cells as changed by a person (default true). */
  manual?: boolean;
  /** Lock touched cells so a regenerate keeps them (default true). */
  lock?: boolean;
}

/**
 * Apply actions to a roster and return a new roster (the input is untouched).
 * Works on the raw entries, so rows the engine does not plan (e.g. a person
 * who was deactivated) are preserved as they are.
 */
export function applyActions(roster: Roster, actions: Action[], opts: ApplyOptions = {}): Roster {
  const manual = opts.manual ?? true;
  const lock = opts.lock ?? true;
  const map = new Map<string, Entry>();
  for (const e of roster.entries) map.set(key(e.employee_id, e.date), { ...e, extra_cover: [...e.extra_cover] });

  const get = (employee_id: string, date: ISODate): Entry => {
    const k = key(employee_id, date);
    let en = map.get(k);
    if (!en) {
      en = { employee_id, date, status: "WORK", extra_cover: [], is_manual: false, locked: false, note: "" };
      map.set(k, en);
    }
    return en;
  };
  const touch = (en: Entry) => {
    if (manual) en.is_manual = true;
    if (lock) en.locked = true;
  };
  const setStatus = (en: Entry, status: DayStatus) => {
    en.status = status;
    if (status !== "WORK") en.extra_cover = [];
    touch(en);
  };

  for (const a of actions) {
    switch (a.type) {
      case "ADD_COVER": {
        const en = get(a.employee_id, a.date);
        if (!en.extra_cover.includes(a.brand_process_id)) en.extra_cover = [...en.extra_cover, a.brand_process_id].sort();
        touch(en);
        break;
      }
      case "REMOVE_COVER": {
        const en = get(a.employee_id, a.date);
        en.extra_cover = en.extra_cover.filter((b) => b !== a.brand_process_id);
        touch(en);
        break;
      }
      case "MOVE_OFF": {
        setStatus(get(a.employee_id, a.from), "WORK");
        setStatus(get(a.employee_id, a.to), "WEEK_OFF");
        break;
      }
      case "SET_STATUS": {
        setStatus(get(a.employee_id, a.date), a.status);
        break;
      }
    }
  }

  const entries = [...map.values()].sort((a, b) => (a.employee_id === b.employee_id ? a.date.localeCompare(b.date) : a.employee_id.localeCompare(b.employee_id)));
  return { ...roster, entries };
}
