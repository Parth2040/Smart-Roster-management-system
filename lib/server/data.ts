import "server-only";
import { connection } from "next/server";
import { cache } from "react";
import { isMonthKey } from "../engine/dates";
import { validateSetup } from "../engine/setup-check";
import { validateRoster } from "../engine/validate";
import type { Config, Issue, MonthKey, Roster, SetupIssue } from "../engine/types";
import { ensureSeeded, listChanges, listRosters, loadConfig, loadRoster } from "../db/repo";
import { getStore } from "../db/store";
import type { ChangeRow, RosterRow } from "../db/types";
import { DEMO_MONTH } from "../seed/demo";

export type StoreKind = "supabase" | "file" | "memory";

/** Everything a page needs about one month, all plain serialisable data. */
export interface Workspace {
  month: MonthKey;
  storeKind: StoreKind;
  config: Config;
  roster: Roster | null;
  rosterRow: RosterRow | null;
  rosters: RosterRow[];
  issues: Issue[];
  setupIssues: SetupIssue[];
  changes: ChangeRow[];
}

export function resolveMonth(value: string | string[] | undefined): MonthKey {
  const v = Array.isArray(value) ? value[0] : value;
  return v && isMonthKey(v) ? v : DEMO_MONTH;
}

/** Data reads happen per request (never at build time) and seed an empty database once. */
async function ready() {
  await connection();
  const store = getStore();
  await ensureSeeded(store);
  return store;
}

export const getConfig = cache(async (): Promise<{ config: Config; storeKind: StoreKind }> => {
  const store = await ready();
  return { config: await loadConfig(store), storeKind: store.kind };
});

export const getWorkspace = cache(async (month: MonthKey): Promise<Workspace> => {
  const store = await ready();
  const [config, stored, rosters, changes] = await Promise.all([loadConfig(store), loadRoster(store, month), listRosters(store), listChanges(store, month)]);
  return {
    month,
    storeKind: store.kind,
    config,
    roster: stored?.roster ?? null,
    rosterRow: stored?.row ?? null,
    rosters,
    issues: stored ? validateRoster(config, stored.roster) : [],
    setupIssues: validateSetup(config),
    changes,
  };
});
