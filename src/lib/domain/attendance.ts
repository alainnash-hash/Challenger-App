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

export type WeekStatus = "completed" | "protected" | "missed";
export type WeekSummary = {
  weeklyStreak: number;
  // Finished weeks, oldest first, at most `weeks` of them. "protected" = a holiday week or a week a streak saver covered.
  history: WeekStatus[];
  current: { completed: number; target: number; days: boolean[] };
  // Streak savers banked right now (0 to SAVERS_MAX), and whether one was used for last week (the last finished week).
  savers: number;
  savedLastWeek: boolean;
};

// Streak savers (Nash's defaults, 2026-12-05): every 4th consecutive met week of a streak earns one, at most 2 are banked.
export const SAVER_EVERY_WEEKS = 4;
export const SAVERS_MAX = 2;
const dateText = /^\d{4}-\d{2}-\d{2}$/;

// Streak rules from AGENTS.md: a week continues the streak when the core target
// of attended days is met, or the week is holiday-protected; the current,
// unfinished week never breaks it. Streak savers are worked out from history,
// oldest finished week to newest, so they are never stored and a saver can never
// be spent twice:
//  - a met week adds 1 to the run, and every 4th week of the run earns a saver (cap 2);
//  - a holiday week (any date inside it will do) is "protected": the run carries on unchanged, nothing is earned and no saver is used;
//  - a missed week with a saver banked uses it: "protected", the run carries on unchanged, no points;
//  - a missed week with none resets the run to 0.
// The walk starts at the member's first attended week (earlier weeks are not "missed") and stops at the last finished week:
// the current week never uses or earns a saver, it only adds 1 to the streak shown once its own target is met.
export function summariseWeeks(attended: Iterable<string>, today: string, target: number, weeks = 8, holidayWeeks: Iterable<string> = []): WeekSummary {
  if (!Number.isSafeInteger(target) || target < 1) throw new RangeError("Expected a positive weekly target.");
  const byWeek = new Map<string, Set<string>>();
  for (const date of attended) {
    if (date > today) continue;
    const start = weekStart(date);
    byWeek.set(start, (byWeek.get(start) ?? new Set()).add(date));
  }
  const holidays = new Set([...holidayWeeks].filter((date) => dateText.test(date)).map(weekStart));
  const thisWeek = weekStart(today);
  const lastWeek = addDays(thisWeek, -7);
  const met = (start: string) => (byWeek.get(start)?.size ?? 0) >= target;

  const statuses = new Map<string, WeekStatus>();
  let run = 0;
  let savers = 0;
  let savedLastWeek = false;
  const first = [...byWeek.keys()].sort()[0];
  for (let start = first ?? thisWeek; start < thisWeek; start = addDays(start, 7)) {
    if (holidays.has(start)) {
      statuses.set(start, "protected");
    } else if (met(start)) {
      run += 1;
      if (run % SAVER_EVERY_WEEKS === 0) savers = Math.min(SAVERS_MAX, savers + 1);
      statuses.set(start, "completed");
    } else if (savers > 0) {
      savers -= 1;
      statuses.set(start, "protected");
      if (start === lastWeek) savedLastWeek = true;
    } else {
      run = 0;
      statuses.set(start, "missed");
    }
  }
  const streak = run + (met(thisWeek) ? 1 : 0);

  // Weeks before the member's first visit have no status: they are left out.
  const history: WeekStatus[] = [];
  for (let back = weeks; back >= 1; back -= 1) {
    const status = statuses.get(addDays(thisWeek, -7 * back));
    if (status) history.push(status);
  }

  const days = Array.from({ length: 7 }, (_, index) => byWeek.get(thisWeek)?.has(addDays(thisWeek, index)) ?? false);
  return { weeklyStreak: streak, history, current: { completed: days.filter(Boolean).length, target, days }, savers, savedLastWeek };
}
