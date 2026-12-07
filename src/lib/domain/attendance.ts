import { z } from "zod";
import { attendanceKinds } from "./attendance-core";

export * from "./attendance-core";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Not a real date");
// ClubFit numbers: 435 are "ASSE…" and 143 are digits only (ahp-sync dry run,
// 2026-12-03), so no prefix is assumed. Pattern agreed with ahp-sync.
export const memberNumberSchema = z.string().regex(/^[A-Za-z0-9-]{1,32}$/);
const kindsSchema = z.array(z.enum(attendanceKinds)).max(attendanceKinds.length)
  .refine((kinds) => new Set(kinds).size === kinds.length, "Repeated kind");

export const attendanceEventSchema = z.object({
  event_id: z.string().regex(/^[A-Za-z0-9:_.-]{1,200}$/),
  seq: z.number().int().positive().safe(),
  type: z.literal("attendance.day"),
  member: memberNumberSchema,
  date: isoDate,
  kinds: kindsSchema,
  // True only when the day's first gym or recovery scan was before 07:00 Melbourne (the Early bird badge). Optional:
  // older senders omit it. A time is never sent, for privacy. Stored only on days with a gym or recovery visit.
  earlyBird: z.boolean().optional(),
}).strict();

export const attendanceWebhookSchema = z.object({
  events: z.array(attendanceEventSchema).min(1).max(500),
}).strict();

export type AttendanceEvent = z.infer<typeof attendanceEventSchema>;

// Backfill rows from GET /api/rewards/attendance.
export const attendanceDaySchema = z.object({ date: isoDate, kinds: kindsSchema, earlyBird: z.boolean().optional() }).strict();
export type AttendanceDay = z.infer<typeof attendanceDaySchema>;
