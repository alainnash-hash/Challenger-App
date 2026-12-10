import { z } from "zod";

// gym.month_total: how many member-days the WHOLE gym has had so far this month (every member, not only the
// ones linked to the app; one per member per day), sent by ahp-sync (agreed with Wanda, 8 Dec). Aggregate only:
// there is no member on it, and any other field makes the request invalid.
//   { "event_id": "gym.month_total:2026-12-01:2026-12-08", "type": "gym.month_total",
//     "month": "2026-12-01", "memberDays": 812, "asOf": "2026-12-08" }
// A re-send of the same day with a changed count gets a suffix on its event_id (:2, :3, as the other events do).
// The newest event for a month is the truth: latest asOf, then the highest suffix. The count is stored, not added.
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Not a real date");

const idPattern = /^gym\.month_total:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})(?::([1-9]\d{0,2}))?$/;

// The suffix as a number: none = 1, ":2" = 2. Null when the id isn't a month-total id at all.
export function gymMonthTotalSeq(eventId: string): number | null {
  const match = idPattern.exec(eventId);
  return match ? Number(match[3] ?? 1) : null;
}

export const gymMonthTotalEventSchema = z.object({
  event_id: z.string().regex(idPattern),
  type: z.literal("gym.month_total"),
  // The first of the Melbourne month.
  month: isoDate.refine((value) => value.endsWith("-01"), "Not the first of a month"),
  memberDays: z.number().int().min(0).max(1_000_000),
  // The Melbourne day it was counted: inside that month.
  asOf: isoDate,
  // The gym's member-days on asOf itself, for the wall TV (Wanda, 10 Dec). Absent: an older sync, as before.
  today: z.number().int().min(0).max(1_000_000).optional(),
}).strict().superRefine((event, context) => {
  if (event.today !== undefined && event.today > event.memberDays) {
    context.addIssue({ code: "custom", path: ["today"], message: "more today than in the month" });
  }
  const match = idPattern.exec(event.event_id);
  if (match && (match[1] !== event.month || match[2] !== event.asOf)) {
    context.addIssue({ code: "custom", path: ["event_id"], message: "event_id does not match month and asOf" });
  }
  if (event.asOf.slice(0, 7) !== event.month.slice(0, 7)) {
    context.addIssue({ code: "custom", path: ["asOf"], message: "asOf is not inside the month" });
  }
});

export type GymMonthTotalEvent = z.infer<typeof gymMonthTotalEventSchema>;
