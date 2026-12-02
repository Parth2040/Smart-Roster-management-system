import "server-only";
import { z } from "zod";
import { isISODate, isMonthKey, WEEKDAY_CODES } from "../engine/dates";

/** Input validation for server actions. Everything sent from the browser is untrusted. */

export const monthSchema = z.string().refine((v) => isMonthKey(v) && v >= "2020-01" && v <= "2099-12", "Not a valid month (YYYY-MM)");
export const dateSchema = z.string().refine((v) => isISODate(v), "Not a valid date (YYYY-MM-DD)");
export const idSchema = z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");
const nameSchema = z.string().trim().min(1, "Name is required").max(80);
const weekday = z.number().int().min(0).max(6);
const weekdays = z.array(weekday).max(7).transform((a) => [...new Set(a)].sort((x, y) => x - y) as (0 | 1 | 2 | 3 | 4 | 5 | 6)[]);

export const statusSchema = z.enum(["WORK", "WEEK_OFF", "LEAVE", "HOLIDAY", "COMP_OFF"]);
export const shiftSchema = z.enum(["MORNING", "GENERAL", "EVENING"]);
export const leaveTypeSchema = z.enum(["PLANNED", "SICK", "COMP_OFF"]);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ADD_COVER"), employee_id: idSchema, date: dateSchema, brand_process_id: idSchema }),
  z.object({ type: z.literal("REMOVE_COVER"), employee_id: idSchema, date: dateSchema, brand_process_id: idSchema }),
  z.object({ type: z.literal("MOVE_OFF"), employee_id: idSchema, from: dateSchema, to: dateSchema }),
  z.object({ type: z.literal("SET_STATUS"), employee_id: idSchema, date: dateSchema, status: statusSchema }),
]);
export const actionsSchema = z.array(actionSchema).min(1, "Nothing to save").max(400);

export const employeeSchema = z.object({
  id: idSchema.optional(),
  name: nameSchema,
  pod_id: idSchema.nullable(),
  offs_per_week: z.number().int().min(0).max(3),
  max_consecutive: z.number().int().min(1).max(13),
  preferred_off_days: weekdays,
  skills: z.array(idSchema).max(50).transform((a) => [...new Set(a)].sort()),
  capacity: z.number().min(0.25).max(5),
  comp_off_balance: z.number().int().min(0).max(60),
  active: z.boolean(),
});

export const podSchema = z.object({ id: idSchema.optional(), name: nameSchema, lead_id: idSchema.nullable() });

export const processSchema = z.object({
  id: idSchema.optional(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,7}$/, "Code: 2–8 letters or digits, starting with a letter"),
  name: nameSchema,
});

export const brandSchema = z.object({ id: idSchema.optional(), name: nameSchema, pod_id: idSchema.nullable(), active: z.boolean() });

const overrideKey = z.string().refine((k) => (WEEKDAY_CODES as readonly string[]).includes(k) || isISODate(k), "Override keys are weekday codes (SAT) or dates (2027-01-26)");
export const brandProcessSchema = z.object({
  id: idSchema.optional(),
  brand_id: idSchema,
  process_id: idSchema,
  calendar_rule: z.enum(["ALL_365", "NO_PH", "NO_SUN_PH", "CUSTOM"]),
  working_days: weekdays,
  open_on_holidays: z.boolean(),
  min_staff: z.number().int().min(0).max(20),
  day_overrides: z.record(overrideKey, z.number().int().min(0).max(20)).refine((o) => Object.keys(o).length <= 100, "Too many overrides"),
  shift: shiftSchema,
  effort: z.number().min(0.05).max(5),
  active: z.boolean(),
});

export const assignmentSchema = z.object({ employee_id: idSchema, brand_process_id: idSchema, role: z.enum(["PRIMARY", "BACKUP"]) });

export const holidaySchema = z.object({ id: idSchema.optional(), date: dateSchema, name: nameSchema });

export const leaveSchema = z
  .object({
    id: idSchema.optional(),
    employee_id: idSchema,
    start_date: dateSchema,
    end_date: dateSchema,
    type: leaveTypeSchema,
    status: z.enum(["APPROVED", "PENDING"]),
    note: z.string().trim().max(200).default(""),
  })
  .refine((l) => l.end_date >= l.start_date, { message: "End date is before start date", path: ["end_date"] })
  .refine((l) => (Date.parse(l.end_date) - Date.parse(l.start_date)) / 86_400_000 <= 92, { message: "A leave can be at most 93 days", path: ["end_date"] });

export const absenceSchema = z
  .object({
    employee_id: idSchema,
    start_date: dateSchema,
    end_date: dateSchema,
    type: leaveTypeSchema,
    note: z.string().trim().max(200).default(""),
    mode: z.enum(["repair", "mark"]),
  })
  .refine((l) => l.end_date >= l.start_date, { message: "End date is before start date", path: ["end_date"] })
  .refine((l) => (Date.parse(l.end_date) - Date.parse(l.start_date)) / 86_400_000 <= 31, { message: "Record at most 32 days at once", path: ["end_date"] });
