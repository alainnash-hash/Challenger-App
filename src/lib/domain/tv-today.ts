import { z } from "zod";

// The sync's daily numbers for the gym wall TV (shape agreed with Wanda, 10 Dec). Once per Melbourne day; a re-send
// of the same day gets :2, :3 and the newest wins. birthdays: every member whose birthday is today, first name and
// last initial only (never the year, the age or the member number). allTime: all-time visits of linked members;
// Rewards shows only those on the board.
const idPattern = /^tv\.today:(\d{4}-\d{2}-\d{2})(?::([1-9]\d{0,2}))?$/;

export function tvTodaySeq(eventId: string): number | null {
  const match = idPattern.exec(eventId);
  return match ? Number(match[2] ?? 1) : null;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Not a real date");

export const tvTodayEventSchema = z.object({
  event_id: z.string().regex(idPattern),
  type: z.literal("tv.today"),
  date: isoDate,
  birthdays: z.array(z.object({
    first: z.string().trim().min(1).max(40),
    lastInitial: z.string().regex(/^[A-Z]?$/),
  }).strict()).max(50),
  allTime: z.array(z.object({
    memberNumber: z.string().regex(/^[A-Za-z0-9-]{1,32}$/),
    visits: z.number().int().min(1).max(100_000),
  }).strict()).max(2000),
}).strict().superRefine((event, context) => {
  if (idPattern.exec(event.event_id)?.[1] !== event.date) {
    context.addIssue({ code: "custom", path: ["event_id"], message: "event_id does not match date" });
  }
});

export type TvTodayEvent = z.infer<typeof tvTodayEventSchema>;
