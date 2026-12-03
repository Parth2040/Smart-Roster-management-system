import { ALL_DAYS, MON_TO_SAT } from "../engine/calendar";
import type { Assignment, BrandProcess, CalendarRule, Config, Employee, Leave, Shift, Weekday } from "../engine/types";

/**
 * Demo dataset: a fictional CX operations company. Every name here is made up.
 *
 * Shape (matches the brief):
 * - 32 employees in 4 pods, each pod led by a pod lead (leads own one small
 *   brand and act as trained backups for their pod).
 * - 25 brands: 20 with one dedicated owner (80%), 5 with two or three people:
 *     Aurora Skincare  – 3 people, one per process (CS / ACC / NDR)
 *     Zestly Foods     – 3 people SHARING CS, which needs 2 a day and 3 on Saturdays
 *     Nimbus Wellness  – 2 people; Retention is a rare skill (only 2 people company-wide)
 *     Velvet Vogue     – 2 people; ACC runs on an evening shift (2 needed on the 30 Jan sale)
 *     Terra Organics   – 2 people sharing CS, one of them also owns NDR (overlap)
 * - One floater with no brand of their own (relief for the Comet pod).
 * - One person owning two brands (Karan: Petalcraft + Fernleaf Teas).
 * - Mixed calendars: 365-day, no public holidays, Sundays & holidays off,
 *   weekday/date headcount overrides (Zestly Saturdays, Orbit's Republic Day sale).
 * - January 2027 leaves, including three deliberately impossible days, each
 *   for a different reason:
 *     15 Jan: Nimbus Retention has nobody on a public holiday (both people
 *             trained in Retention are away);
 *     21 Jan: Velvet's evening desk has nobody (owner sick, floater on leave,
 *             everyone else trained is on the general shift);
 *     30 Jan: Velvet's sale day needs 2 on the evening desk, only 1 can do it
 *             (the floater is on leave).
 */

export const DEMO_MONTH = "2027-01";
export const DEMO_PREV_MONTH = "2026-12";

type ProcSpec = [process: string, rule: CalendarRule, effort: number, extra?: Partial<BrandProcess>];

interface BrandSpec {
  id: string;
  name: string;
  pod: string;
  processes: ProcSpec[];
  /** employee → process ids they own on this brand */
  owners: Record<string, string[]>;
}

const PROCESSES = [
  { id: "cs", code: "CS", name: "Customer Support" },
  { id: "acc", code: "ACC", name: "Abandoned Cart Conversions" },
  { id: "ndr", code: "NDR", name: "Non-Delivery Reports" },
  { id: "ret", code: "RET", name: "Retention" },
  { id: "rto", code: "RTO", name: "Return-to-Origin" },
];

const PODS = [
  { id: "pod-atlas", name: "Atlas", lead: "meera" },
  { id: "pod-beacon", name: "Beacon", lead: "rohan" },
  { id: "pod-comet", name: "Comet", lead: "kavya" },
  { id: "pod-delta", name: "Delta", lead: "nikhil" },
];

const SUN: Weekday = 0;
const TUE: Weekday = 2;
const WED: Weekday = 3;
const FRI: Weekday = 5;
const SAT: Weekday = 6;

// id, name, pod, skills, preferred offs, extra
const EMPLOYEES: [string, string, string, string[], Weekday[], Partial<Employee>?][] = [
  // Atlas
  ["meera", "Meera Iyer", "pod-atlas", ["cs", "acc", "ndr", "rto"], [SUN]],
  ["arjun", "Arjun Rao", "pod-atlas", ["cs", "acc"], [SAT]],
  ["sneha", "Sneha Kulkarni", "pod-atlas", ["acc", "cs"], []],
  ["vikram", "Vikram Desai", "pod-atlas", ["ndr", "rto"], []],
  ["priya", "Priya Nair", "pod-atlas", ["cs", "acc"], [SUN]],
  ["rahul", "Rahul Menon", "pod-atlas", ["cs", "ndr", "rto"], []],
  ["ananya", "Ananya Bose", "pod-atlas", ["cs", "acc"], [WED]],
  ["karan", "Karan Malhotra", "pod-atlas", ["cs"], [SUN]],
  // Beacon
  ["rohan", "Rohan Mehta", "pod-beacon", ["cs", "acc", "ndr", "rto"], [SUN]],
  ["zoya", "Zoya Khan", "pod-beacon", ["cs", "acc"], []],
  ["aditya", "Aditya Joshi", "pod-beacon", ["cs"], [SUN]],
  ["neha", "Neha Gupta", "pod-beacon", ["cs", "acc"], [TUE]],
  ["farhan", "Farhan Shaikh", "pod-beacon", ["cs", "ndr"], []],
  ["ishita", "Ishita Verma", "pod-beacon", ["cs", "acc"], [SAT]],
  ["siddharth", "Siddharth Pillai", "pod-beacon", ["cs", "acc"], []],
  ["tanvi", "Tanvi Shah", "pod-beacon", ["cs"], [SUN]],
  // Comet
  ["kavya", "Kavya Reddy", "pod-comet", ["cs", "acc", "ret"], [SUN]],
  ["imran", "Imran Siddiqui", "pod-comet", ["cs", "acc"], [FRI]],
  ["riya", "Riya Kapoor", "pod-comet", ["ret", "cs"], [SUN]],
  ["dev", "Dev Chauhan", "pod-comet", ["cs", "acc"], []],
  ["sana", "Sana Qureshi", "pod-comet", ["acc"], []],
  ["aisha", "Aisha Ansari", "pod-comet", ["cs", "ndr"], []],
  ["harsh", "Harsh Bhatia", "pod-comet", ["cs"], [SAT]],
  ["yash", "Yash Tiwari", "pod-comet", ["cs", "acc", "ndr"], []],
  // Delta
  ["nikhil", "Nikhil Bansal", "pod-delta", ["cs", "acc", "ndr", "rto"], [SUN]],
  ["fatima", "Fatima Rizvi", "pod-delta", ["cs", "acc"], [SUN]],
  ["gaurav", "Gaurav Saxena", "pod-delta", ["cs", "ndr"], [SAT]],
  ["lavanya", "Lavanya Krishnan", "pod-delta", ["cs", "acc", "rto"], []],
  ["manish", "Manish Agarwal", "pod-delta", ["cs", "ndr"], [WED]],
  ["divya", "Divya Menon", "pod-delta", ["cs"], []],
  ["omkar", "Omkar Patil", "pod-delta", ["cs", "acc"], [], { comp_off_balance: 1 }],
  ["rhea", "Rhea D'Souza", "pod-delta", ["cs"], [SUN]],
];

const BRANDS: BrandSpec[] = [
  // ── Atlas ──
  {
    id: "aurora", name: "Aurora Skincare", pod: "pod-atlas",
    processes: [["cs", "ALL_365", 0.8], ["acc", "NO_PH", 0.6], ["ndr", "NO_SUN_PH", 0.5]],
    owners: { arjun: ["cs"], sneha: ["acc"], vikram: ["ndr"] },
  },
  { id: "brewhaus", name: "Brewhaus Coffee", pod: "pod-atlas", processes: [["cs", "ALL_365", 0.5], ["acc", "NO_PH", 0.3]], owners: { priya: ["cs", "acc"] } },
  { id: "kiro", name: "Kiro Footwear", pod: "pod-atlas", processes: [["cs", "NO_SUN_PH", 0.4], ["ndr", "NO_SUN_PH", 0.2], ["rto", "NO_SUN_PH", 0.15]], owners: { rahul: ["cs", "ndr", "rto"] } },
  { id: "lumen", name: "Lumen Living", pod: "pod-atlas", processes: [["cs", "NO_PH", 0.4], ["acc", "NO_PH", 0.25]], owners: { ananya: ["cs", "acc"] } },
  { id: "petalcraft", name: "Petalcraft", pod: "pod-atlas", processes: [["cs", "ALL_365", 0.4]], owners: { karan: ["cs"] } },
  { id: "fernleaf", name: "Fernleaf Teas", pod: "pod-atlas", processes: [["cs", "NO_SUN_PH", 0.35]], owners: { karan: ["cs"] } },
  { id: "saffron", name: "Saffron Table", pod: "pod-atlas", processes: [["cs", "NO_SUN_PH", 0.4]], owners: { meera: ["cs"] } },
  // ── Beacon ──
  {
    id: "zestly", name: "Zestly Foods", pod: "pod-beacon",
    processes: [["cs", "ALL_365", 0.6, { min_staff: 2, day_overrides: { SAT: 3 } }], ["acc", "NO_PH", 0.3]],
    owners: { zoya: ["cs", "acc"], aditya: ["cs"], neha: ["cs"] },
  },
  { id: "hearth", name: "Hearth & Home", pod: "pod-beacon", processes: [["cs", "NO_PH", 0.4], ["ndr", "NO_PH", 0.25]], owners: { farhan: ["cs", "ndr"] } },
  {
    id: "orbit", name: "Orbit Gadgets", pod: "pod-beacon",
    processes: [["cs", "ALL_365", 0.45, { day_overrides: { "2027-01-26": 2 } }], ["acc", "NO_PH", 0.25]],
    owners: { ishita: ["cs", "acc"] },
  },
  { id: "quill", name: "Quill Stationery", pod: "pod-beacon", processes: [["cs", "NO_SUN_PH", 0.4], ["acc", "NO_SUN_PH", 0.2]], owners: { siddharth: ["cs", "acc"] } },
  { id: "mango", name: "Mango Mornings", pod: "pod-beacon", processes: [["cs", "ALL_365", 0.5]], owners: { tanvi: ["cs"] } },
  { id: "pebble", name: "Pebble Pets", pod: "pod-beacon", processes: [["cs", "NO_SUN_PH", 0.4]], owners: { rohan: ["cs"] } },
  // ── Comet ──
  { id: "nimbus", name: "Nimbus Wellness", pod: "pod-comet", processes: [["cs", "ALL_365", 0.6], ["ret", "ALL_365", 0.6]], owners: { imran: ["cs"], riya: ["ret"] } },
  {
    id: "velvet", name: "Velvet Vogue", pod: "pod-comet",
    processes: [["cs", "NO_PH", 0.6], ["acc", "NO_SUN_PH", 0.6, { shift: "EVENING", day_overrides: { "2027-01-30": 2 } }]],
    owners: { dev: ["cs"], sana: ["acc"] },
  },
  { id: "cedar", name: "Cedar & Co", pod: "pod-comet", processes: [["cs", "NO_PH", 0.4], ["ndr", "NO_PH", 0.25]], owners: { aisha: ["cs", "ndr"] } },
  { id: "golden", name: "Golden Grain", pod: "pod-comet", processes: [["cs", "ALL_365", 0.5]], owners: { harsh: ["cs"] } },
  { id: "indigo", name: "Indigo Ink", pod: "pod-comet", processes: [["cs", "NO_SUN_PH", 0.4]], owners: { kavya: ["cs"] } },
  // ── Delta ──
  { id: "terra", name: "Terra Organics", pod: "pod-delta", processes: [["cs", "ALL_365", 0.6], ["ndr", "NO_SUN_PH", 0.3]], owners: { fatima: ["cs"], gaurav: ["cs", "ndr"] } },
  { id: "juniper", name: "Juniper Jewels", pod: "pod-delta", processes: [["cs", "NO_PH", 0.35], ["acc", "NO_PH", 0.2], ["rto", "NO_PH", 0.15]], owners: { lavanya: ["cs", "acc", "rto"] } },
  { id: "koala", name: "Koala Kids", pod: "pod-delta", processes: [["cs", "ALL_365", 0.45], ["ndr", "NO_SUN_PH", 0.2]], owners: { manish: ["cs", "ndr"] } },
  { id: "lotus", name: "Lotus Yoga", pod: "pod-delta", processes: [["cs", "NO_SUN_PH", 0.4]], owners: { divya: ["cs"] } },
  { id: "monsoon", name: "Monsoon Masala", pod: "pod-delta", processes: [["cs", "ALL_365", 0.45], ["acc", "NO_PH", 0.25]], owners: { omkar: ["cs", "acc"] } },
  { id: "nova", name: "Nova Audio", pod: "pod-delta", processes: [["cs", "NO_PH", 0.4]], owners: { rhea: ["cs"] } },
  { id: "opal", name: "Opal Optics", pod: "pod-delta", processes: [["cs", "NO_SUN_PH", 0.4]], owners: { nikhil: ["cs"] } },
];

const HOLIDAYS = [
  ["2026-12-25", "Christmas"],
  ["2027-01-01", "New Year's Day"],
  ["2027-01-15", "Makar Sankranti"],
  ["2027-01-26", "Republic Day"],
];

// employee, start, end, type, status, note
const LEAVES: [string, string, string, Leave["type"], Leave["status"], string][] = [
  ["arjun", "2026-12-24", "2026-12-25", "PLANNED", "APPROVED", "Christmas with family"],
  ["lavanya", "2027-01-04", "2027-01-06", "PLANNED", "APPROVED", "Vacation"],
  ["omkar", "2027-01-08", "2027-01-08", "COMP_OFF", "APPROVED", "Comp-off for working Christmas"],
  ["tanvi", "2027-01-11", "2027-01-12", "PLANNED", "PENDING", "Personal work (awaiting approval)"],
  ["karan", "2027-01-18", "2027-01-20", "PLANNED", "APPROVED", "Sister's wedding"],
  ["neha", "2027-01-22", "2027-01-23", "PLANNED", "APPROVED", "Out of town"],
  ["kavya", "2027-01-14", "2027-01-15", "PLANNED", "APPROVED", "Family function"],
  ["riya", "2027-01-15", "2027-01-15", "SICK", "APPROVED", "Medical appointment"],
  ["sana", "2027-01-21", "2027-01-21", "SICK", "APPROVED", "Fever"],
  ["yash", "2027-01-21", "2027-01-21", "PLANNED", "APPROVED", "Bank work"],
  ["yash", "2027-01-30", "2027-01-30", "PLANNED", "APPROVED", "Cousin's engagement"],
];

const rules: Record<Exclude<CalendarRule, "CUSTOM">, { working_days: Weekday[]; open_on_holidays: boolean }> = {
  ALL_365: { working_days: ALL_DAYS, open_on_holidays: true },
  NO_PH: { working_days: ALL_DAYS, open_on_holidays: false },
  NO_SUN_PH: { working_days: MON_TO_SAT, open_on_holidays: false },
};

export function buildDemoConfig(): Config {
  const employees: Employee[] = EMPLOYEES.map(([id, name, pod, skills, prefs, extra]) => ({
    id: `e-${id}`,
    name,
    pod_id: pod,
    offs_per_week: 1,
    max_consecutive: 6,
    preferred_off_days: prefs,
    skills,
    capacity: 1.5,
    comp_off_balance: 0,
    active: true,
    ...extra,
  }));

  const brand_processes: BrandProcess[] = [];
  const assignments: Assignment[] = [];
  for (const b of BRANDS) {
    for (const [process, rule, effort, extra] of b.processes) {
      if (rule === "CUSTOM") throw new Error("Demo data uses presets only");
      brand_processes.push({
        id: `bp-${b.id}-${process}`,
        brand_id: `b-${b.id}`,
        process_id: process,
        calendar_rule: rule,
        working_days: [...rules[rule].working_days],
        open_on_holidays: rules[rule].open_on_holidays,
        min_staff: 1,
        day_overrides: {},
        shift: "GENERAL" as Shift,
        effort,
        active: true,
        ...extra,
      });
    }
    for (const [emp, procs] of Object.entries(b.owners)) {
      for (const p of procs) {
        assignments.push({ id: `as-${b.id}-${p}-${emp}`, employee_id: `e-${emp}`, brand_process_id: `bp-${b.id}-${p}`, role: "PRIMARY" });
      }
    }
  }
  // Pod leads are designated backups for the 365-day processes in their pod.
  for (const pod of PODS) {
    for (const b of BRANDS.filter((x) => x.pod === pod.id)) {
      for (const [process, rule] of b.processes) {
        const owned = Object.entries(b.owners).some(([emp, procs]) => emp === pod.lead && procs.includes(process));
        const lead = employees.find((e) => e.id === `e-${pod.lead}`)!;
        if (rule === "ALL_365" && !owned && lead.skills.includes(process)) {
          assignments.push({ id: `as-${b.id}-${process}-${pod.lead}-backup`, employee_id: lead.id, brand_process_id: `bp-${b.id}-${process}`, role: "BACKUP" });
        }
      }
    }
  }

  return {
    pods: PODS.map((p) => ({ id: p.id, name: p.name, lead_id: `e-${p.lead}` })),
    employees,
    processes: PROCESSES.map((p) => ({ ...p })),
    brands: BRANDS.map((b) => ({ id: `b-${b.id}`, name: b.name, pod_id: b.pod, active: true })),
    brand_processes,
    assignments,
    holidays: HOLIDAYS.map(([date, name]) => ({ id: `hol-${date}`, date, name })),
    leaves: LEAVES.map(([emp, start_date, end_date, type, status, note], i) => ({
      id: `lv-${String(i + 1).padStart(3, "0")}`,
      employee_id: `e-${emp}`,
      start_date,
      end_date,
      type,
      status,
      note,
    })),
  };
}

/** One-click demo changes for section F of the brief. */
export const DEMO_SCENARIOS = [
  {
    id: "sole-owner-sick",
    title: "Sole owner calls in sick",
    description: "Priya Nair runs every process for Brewhaus Coffee (CS is open 365 days). She is unavailable on Wed 13 Jan.",
    employee_id: "e-priya",
    start_date: "2027-01-13",
    end_date: "2027-01-13",
    type: "SICK" as const,
  },
  {
    id: "one-of-three",
    title: "One of three on a shared process is out",
    description: "Aditya Joshi is one of three people sharing Zestly Foods CS (2 needed daily, 3 on Saturdays). He is out Fri 15 – Sat 16 Jan.",
    employee_id: "e-aditya",
    start_date: "2027-01-15",
    end_date: "2027-01-16",
    type: "PLANNED" as const,
  },
  {
    id: "lead-out-week",
    title: "A pod lead is away for a week",
    description: "Rohan Mehta (Beacon lead and the pod's main backup) is on leave Mon 4 – Sat 9 Jan. Several brands lose their backup at once.",
    employee_id: "e-rohan",
    start_date: "2027-01-04",
    end_date: "2027-01-09",
    type: "PLANNED" as const,
  },
] as const;
