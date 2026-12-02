/**
 * Public API of the scheduling engine. Pure functions only: no database, no
 * UI, no network. The same code runs on the server and in the browser.
 */
export * from "./types";
export * from "./dates";
export * from "./calendar";
export { Context } from "./context";
export { RosterModel, TIER_LABEL, describeStatus, fmt } from "./model";
export type { BackupCandidate } from "./model";
export { weekRequirement } from "./rules";
export { validateRoster, validateWithContext, validateModel, SEVERITY, ISSUE_TITLES, sortIssues, countIssues } from "./validate";
export { validateSetup } from "./setup-check";
export { generateRoster, repairRoster } from "./generate";
export type { PlanResult, GenerateOptions } from "./generate";
export { applyActions } from "./apply";
export { diffIssues, summarizeDiff } from "./impact";
export type { ImpactSummary } from "./impact";
export { suggestFixes } from "./suggest";
export type { SuggestResult } from "./suggest";
export { coverageMatrix, summarize } from "./stats";
export type { CoverageCell, RosterSummary, EmployeeStats } from "./stats";
