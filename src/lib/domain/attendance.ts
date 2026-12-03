import { z } from "zod";

// Attended days from ahp-sync (contract: ahp-sync outputs/rewards-connect
// BRIEF-rewards-connect-build-2026-12-03.md). One event carries a member-day's
// full set of kinds; an empty set means the day no longer counts.
export const attendanceKinds = ["gym", "recovery", "physio", "coaching", "logged"] as const;
export type AttendanceKind = (typeof attendanceKinds)[number];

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
}).strict();

export const attendanceWebhookSchema = z.object({
  events: z.array(attendanceEventSchema).min(1).max(500),
}).strict();

export type AttendanceEvent = z.infer<typeof attendanceEventSchema>;

// Backfill rows from GET /api/rewards/attendance.
export const attendanceDaySchema = z.object({ date: isoDate, kinds: kindsSchema }).strict();
export type AttendanceDay = z.infer<typeof attendanceDaySchema>;

// Privacy rule (Jimmy's ruling for Nash, 2026-12-03): any number other members
// can see (leaderboards, community or milestone posts, anything shared) leaves
// out days whose only kinds are physio and/or coaching, so nobody can tell that
// someone goes to physio. A member's own private screens may count them.
const publicKinds: ReadonlySet<AttendanceKind> = new Set(["gym", "recovery", "logged"]);
export function countsPublicly(kinds: readonly AttendanceKind[]): boolean {
  return kinds.some((kind) => publicKinds.has(kind));
}

export type PointRules = { pointsStartDate: string | null; checkin: number; recovery: number };

// Points a day is worth. Nash's decision (2026-12-03): past visits count for
// streaks, but points start from launch, so days before the start date (or any
// day while no start date is set) are worth nothing.
export function pointsForDay(date: string, kinds: readonly AttendanceKind[], rules: PointRules): number {
  if (kinds.length === 0 || !rules.pointsStartDate || date < rules.pointsStartDate) return 0;
  return rules.checkin + (kinds.includes("recovery") ? rules.recovery : 0);
}

// The calendar date at an instant in the gym's time zone, as YYYY-MM-DD.
export function localDate(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const DAY = 86_400_000;
const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
const toDate = (time: number) => new Date(time).toISOString().slice(0, 10);
export function addDays(date: string, days: number): string {
  return toDate(toTime(date) + days * DAY);
}

// The Monday that starts the week holding this date (weeks run Monday to Sunday).
export function weekStart(date: string): string {
  const weekday = (new Date(toTime(date)).getUTCDay() + 6) % 7;
  return addDays(date, -weekday);
}

export type WeekStatus = "completed" | "missed";
export type WeekSummary = {
  weeklyStreak: number;
  // Finished weeks, oldest first, at most `weeks` of them.
  history: WeekStatus[];
  current: { completed: number; target: number; days: boolean[] };
};

// Streak rules from AGENTS.md: a week continues the streak when the core target
// of attended days is met; the current, unfinished week never breaks it.
// Holiday protection is not built yet, so no week is protected.
export function summariseWeeks(attended: Iterable<string>, today: string, target: number, weeks = 8): WeekSummary {
  if (!Number.isSafeInteger(target) || target < 1) throw new RangeError("Expected a positive weekly target.");
  const byWeek = new Map<string, Set<string>>();
  for (const date of attended) {
    if (date > today) continue;
    const start = weekStart(date);
    byWeek.set(start, (byWeek.get(start) ?? new Set()).add(date));
  }
  const thisWeek = weekStart(today);
  const met = (start: string) => (byWeek.get(start)?.size ?? 0) >= target;

  let streak = 0;
  for (let start = addDays(thisWeek, -7); met(start); start = addDays(start, -7)) streak += 1;
  if (met(thisWeek)) streak += 1;

  const history: WeekStatus[] = [];
  for (let back = weeks; back >= 1; back -= 1) history.push(met(addDays(thisWeek, -7 * back)) ? "completed" : "missed");
  // Weeks before the member's first visit are not "missed": drop them from the front.
  const first = [...byWeek.keys()].sort()[0];
  const shown = first ? history.slice(Math.max(0, weeks - Math.ceil((toTime(thisWeek) - toTime(first)) / (7 * DAY)))) : [];

  const days = Array.from({ length: 7 }, (_, index) => byWeek.get(thisWeek)?.has(addDays(thisWeek, index)) ?? false);
  return { weeklyStreak: streak, history: shown, current: { completed: days.filter(Boolean).length, target, days } };
}
