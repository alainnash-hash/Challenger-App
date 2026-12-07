import { addDays, attendanceKinds, localDate, summariseWeeks, weekStart, type AttendanceKind } from "./attendance-core";

// What the "You" screen shows, from the member's own rows (already read for
// Home: attendance_days, away_workouts, holiday_weeks and the gym's settings).
// Pure, so the week maths can be tested. This is the member's own private
// screen: physio and coaching days count here (the public-numbers rule only
// applies to what other members can see), but they are never named as such:
// the words used are neutral ("Session", never "Physio" or "Coaching").

export const PROFILE_WEEKS = 12;

// The neutral words for a day's activity.
export type DayLabel = "Gym" | "Recovery" | "Session" | "Logged workout" | "Away workout";
const kindLabel: Record<AttendanceKind, DayLabel> = {
  gym: "Gym", recovery: "Recovery", physio: "Session", coaching: "Session", logged: "Logged workout",
};
const labelOrder: DayLabel[] = ["Gym", "Recovery", "Session", "Logged workout", "Away workout"];

// A week's bar in the chart. "before": the member hadn't started yet.
// "holiday": a holiday week (protected); "saver": a missed week a streak saver covered.
export type WeekBar = "completed" | "holiday" | "saver" | "missed" | "current" | "before";
export type ProfileWeek = { start: string; sessions: number; bar: WeekBar };

export type ProfileDay = {
  date: string;
  // 0 (Monday) to 6 (Sunday).
  weekday: number;
  labels: DayLabel[];
  // 0 nothing, 1 one kind of activity, 2 two, 3 three or more: sizes the bubble.
  level: 0 | 1 | 2 | 3;
  future: boolean;
  today: boolean;
};

export type ProfileData = {
  today: string;
  target: number;
  streak: number;
  // This week: session days so far, check-ins and away workouts (one per day).
  week: { start: string; sessions: number; target: number; holiday: boolean };
  // The last PROFILE_WEEKS (12) weeks, oldest first; the last one is this week.
  weeks: ProfileWeek[];
  // Monday to Sunday of this week.
  log: ProfileDay[];
  // Every date with a check-in or an away workout, oldest first, for the calendar.
  trained: string[];
  // The Monday of every holiday week.
  holidayWeeks: string[];
  // The first day the member trained, if any; the calendar doesn't go earlier.
  firstDate: string | null;
};

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const levelOf = (count: number): ProfileDay["level"] => (count >= 3 ? 3 : count === 2 ? 2 : count === 1 ? 1 : 0);

export function profileFromRows({ days, away, settings, holidayWeeks = [], now }: {
  days: { local_date: string; kinds: string[] }[];
  away: { local_date: string }[];
  settings: { timezone: string; core_checkins_per_week: number };
  holidayWeeks?: string[];
  now: number;
}): ProfileData {
  const today = localDate(now, settings.timezone);
  const target = settings.core_checkins_per_week;
  const known = new Set<string>(attendanceKinds);

  // Activity per date. A revoked day (no kinds left) doesn't count.
  const activity = new Map<string, Set<DayLabel>>();
  const checkIns = new Set<string>();
  const add = (date: string, label: DayLabel) => activity.set(date, (activity.get(date) ?? new Set()).add(label));
  for (const day of days) {
    if (!isDate(day.local_date) || day.local_date > today) continue;
    const kinds = day.kinds.filter((kind): kind is AttendanceKind => known.has(kind));
    if (kinds.length === 0) continue;
    checkIns.add(day.local_date);
    for (const kind of kinds) add(day.local_date, kindLabel[kind]);
  }
  for (const { local_date: date } of away) {
    if (isDate(date) && date <= today) add(date, "Away workout");
  }

  const holidays = new Set(holidayWeeks.filter(isDate).map(weekStart));
  const thisWeek = weekStart(today);
  const finished = PROFILE_WEEKS - 1;
  const summary = summariseWeeks(checkIns, today, target, finished, holidayWeeks);

  // The ring and the chart count away workouts as sessions too (Nash, 4 Dec:
  // "Yes, count them"), one per day. The streak above still follows check-ins,
  // as on Home; holiday weeks keep it safe anyway.
  const sessionDays = new Set(checkIns);
  for (const { local_date: date } of away) if (isDate(date) && date <= today) sessionDays.add(date);
  const perWeek = new Map<string, number>();
  for (const date of sessionDays) perWeek.set(weekStart(date), (perWeek.get(weekStart(date)) ?? 0) + 1);

  // summariseWeeks lists the finished weeks since the member's first visit
  // (oldest first, at most 11 of them): the last one is last week, and any
  // week before the first has no entry.
  const weeks: ProfileWeek[] = [];
  for (let back = finished; back >= 1; back -= 1) {
    const start = addDays(thisWeek, -7 * back);
    const status = summary.history[summary.history.length - back];
    const sessions = perWeek.get(start) ?? 0;
    if (!status) weeks.push({ start, sessions, bar: "before" });
    else if (holidays.has(start)) weeks.push({ start, sessions, bar: "holiday" });
    else weeks.push({ start, sessions, bar: status === "completed" ? "completed" : status === "protected" ? "saver" : "missed" });
  }
  const sessionsNow = perWeek.get(thisWeek) ?? 0;
  const holidayNow = holidays.has(thisWeek);
  weeks.push({ start: thisWeek, sessions: sessionsNow, bar: holidayNow ? "holiday" : sessionsNow >= target ? "completed" : "current" });

  const log: ProfileDay[] = Array.from({ length: 7 }, (_, weekday) => {
    const date = addDays(thisWeek, weekday);
    const labels = labelOrder.filter((label) => activity.get(date)?.has(label));
    return { date, weekday, labels, level: levelOf(labels.length), future: date > today, today: date === today };
  });

  const trained = [...activity.keys()].sort();
  return {
    today, target, streak: summary.weeklyStreak,
    week: { start: thisWeek, sessions: sessionsNow, target, holiday: holidayNow },
    weeks, log, trained, holidayWeeks: [...holidays].sort(), firstDate: trained[0] ?? null,
  };
}

// ---- The streak calendar ----

export type CalendarCell = {
  date: string;
  day: number;
  inMonth: boolean;
  trained: boolean;
  today: boolean;
  future: boolean;
  holiday: boolean;
};

// "2026-12" for a date, and the month a number of months away (any year edge).
export const monthOf = (date: string) => date.slice(0, 7);
export function addMonths(month: string, count: number): string {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const index = year * 12 + (number - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const monthFormat = new Intl.DateTimeFormat("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthLabel = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));

// The weeks (Monday first) that cover a month, six at most, with the days of
// the neighbouring months filling the first and last row.
export function monthGrid(month: string, trained: ReadonlySet<string>, today: string, holidayWeeks: ReadonlySet<string> = new Set()): CalendarCell[][] {
  const first = `${month}-01`;
  const next = `${addMonths(month, 1)}-01`;
  const last = addDays(next, -1);
  const rows: CalendarCell[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    rows.push(Array.from({ length: 7 }, (_, index) => {
      const date = addDays(start, index);
      return {
        date, day: Number(date.slice(8)), inMonth: monthOf(date) === month, trained: trained.has(date),
        today: date === today, future: date > today, holiday: holidayWeeks.has(start),
      };
    }));
  }
  return rows;
}

// How many days a month holds a dot for, for its label.
export const trainedInMonth = (month: string, trained: ReadonlySet<string>) => [...trained].filter((date) => monthOf(date) === month).length;

// ---- Words for the screen ----

// "Gym and Recovery" / "Gym, Recovery and Session"
export function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

export const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
export const shortDate = (date: string) => dayFormat.format(new Date(`${date}T00:00:00Z`));

// What the ring says under the number.
export function ringNote(week: ProfileData["week"]): string {
  if (week.holiday) return "Holiday week: your streak is safe";
  if (week.sessions >= week.target) return week.sessions > week.target ? "Target met, with extra" : "Target met";
  const left = week.target - week.sessions;
  return `${left} to go`;
}
