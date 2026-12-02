import type { Issue, IssueDiff, Severity } from "./types";

/** Compare issues before and after a change, by their stable keys. */
export function diffIssues(before: Issue[], after: Issue[]): IssueDiff {
  const beforeKeys = new Set(before.map((i) => i.key));
  const afterKeys = new Set(after.map((i) => i.key));
  return {
    added: after.filter((i) => !beforeKeys.has(i.key)),
    resolved: before.filter((i) => !afterKeys.has(i.key)),
    unchanged: after.filter((i) => beforeKeys.has(i.key)),
  };
}

export interface ImpactSummary {
  added: Record<Severity, number>;
  resolved: Record<Severity, number>;
  /** Brands that gain a new hard problem, with how many. */
  brandsHit: { brand_id: string; count: number }[];
  /** True when the change creates no new hard problem. */
  safe: boolean;
}

export function summarizeDiff(diff: IssueDiff): ImpactSummary {
  const count = (list: Issue[]) => {
    const out: Record<Severity, number> = { hard: 0, soft: 0, info: 0 };
    for (const i of list) out[i.severity]++;
    return out;
  };
  const brands = new Map<string, number>();
  for (const i of diff.added) {
    if (i.severity === "hard" && i.brand_id) brands.set(i.brand_id, (brands.get(i.brand_id) ?? 0) + 1);
  }
  const added = count(diff.added);
  return {
    added,
    resolved: count(diff.resolved),
    brandsHit: [...brands.entries()].map(([brand_id, c]) => ({ brand_id, count: c })).sort((a, b) => b.count - a.count),
    safe: added.hard === 0,
  };
}
