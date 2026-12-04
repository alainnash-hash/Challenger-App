import { addDays, attendanceKinds, localDate, pointsForDay, weekStart, type AttendanceKind, type PointRules } from "./attendance";

// The "Last week" card on Home: how the week that just finished (Monday to
// Sunday in the gym's time zone) went. Pure and read-only; it works from the
// member's own rows and never changes the streak rules in ./attendance.

// Points that are not visits are read from the ledger (the member can read
// their own rows). Visit points are worked out from the days instead, with the
// same rule the webhook uses, so the two never drift apart.
export const recapLedgerSources = ["season_mission", "story_share", "workout"] as const;

// Never guilt: every line is something that is true and kind. Listed from the
// most impressive down (see pickHighlight).
export type RecapHighlight =
  | { kind: "personal_best" }
  | { kind: "best_since"; since: string }
  | { kind: "streak"; weeks: number }
  | { kind: "target_met" }
  | { kind: "showed_up" }
  | { kind: "fresh" };

export type WeeklyRecap = {
  // The Monday that starts last week.
  weekStart: string;
  // Monday to Sunday: whether the member had a visit that day.
  days: boolean[];
  visits: number;
  target: number;
  // Weeks in a row that met the target, counting back from last week.
  streak: number;
  points: number;
  // Survivor missions done last week; undefined when the member isn't in Survivor.
  missionsDone?: number;
  highlight: RecapHighlight;
};

export type RecapInput = {
  today: string;
  timeZone: string;
  target: number;
  days: { local_date: string; kinds: string[] }[];
  rules: PointRules;
  ledger: { amount: number; source_type: string; created_at: string }[];
  // The dates Survivor missions were completed; null when not in Survivor.
  missionDays: string[] | null;
};

const knownKinds: ReadonlySet<string> = new Set(attendanceKinds);
const weeksBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (7 * 86_400_000));

// Last week's recap, or null while the member has no visits before this week
// (a recap of nothing says nothing).
export function weeklyRecap(input: RecapInput): WeeklyRecap | null {
  const { today, timeZone, target } = input;
  if (!Number.isSafeInteger(target) || target < 1) throw new RangeError("Expected a positive weekly target.");

  const thisMonday = weekStart(today);
  const start = addDays(thisMonday, -7);
  const end = addDays(thisMonday, -1);

  // Visit days before this week (a revoked day has no kinds left and doesn't count).
  const visited = new Set<string>();
  for (const day of input.days) if (day.kinds.length > 0 && day.local_date < thisMonday) visited.add(day.local_date);
  const perWeek = new Map<string, number>();
  for (const date of visited) perWeek.set(weekStart(date), (perWeek.get(weekStart(date)) ?? 0) + 1);
  const first = [...perWeek.keys()].sort()[0];
  if (!first) return null;

  const visits = perWeek.get(start) ?? 0;
  const dayFlags = Array.from({ length: 7 }, (_, index) => visited.has(addDays(start, index)));

  // Weeks from the member's first visit up to the week before last, oldest first, zeros included.
  const prior: { start: string; visits: number }[] = [];
  for (let week = first; week < start; week = addDays(week, 7)) prior.push({ start: week, visits: perWeek.get(week) ?? 0 });

  let streak = 0;
  for (let week = start; (perWeek.get(week) ?? 0) >= target; week = addDays(week, -7)) streak += 1;

  let points = 0;
  for (const day of input.days) {
    if (day.kinds.length === 0 || day.local_date < start || day.local_date > end) continue;
    points += pointsForDay(day.local_date, day.kinds.filter((kind): kind is AttendanceKind => knownKinds.has(kind)), input.rules);
  }
  for (const row of input.ledger) {
    if (!(recapLedgerSources as readonly string[]).includes(row.source_type)) continue;
    const date = localDate(Date.parse(row.created_at), timeZone);
    if (date >= start && date <= end) points += row.amount;
  }

  return {
    weekStart: start,
    days: dayFlags,
    visits,
    target,
    streak,
    points: Math.max(points, 0),
    ...(input.missionDays ? { missionsDone: input.missionDays.filter((date) => date >= start && date <= end).length } : {}),
    highlight: pickHighlight({ visits, target, streak, start, prior }),
  };
}

// The most impressive line that is true:
//   a new personal best, a long streak, best week since a while ago, a shorter
//   streak, the target met, any visits, and otherwise a plain fresh start.
// A "best" needs at least two visits and enough earlier weeks to mean something.
function pickHighlight({ visits, target, streak, start, prior }: {
  visits: number; target: number; streak: number; start: string; prior: { start: string; visits: number }[];
}): RecapHighlight {
  const enough = visits >= 2 && prior.length >= 3;
  if (enough && visits > Math.max(...prior.map((week) => week.visits))) return { kind: "personal_best" };
  if (streak >= 4) return { kind: "streak", weeks: streak };
  if (enough) {
    const blocker = [...prior].reverse().find((week) => week.visits > visits);
    if (blocker && weeksBetween(blocker.start, start) >= 4) return { kind: "best_since", since: blocker.start };
  }
  if (streak >= 2) return { kind: "streak", weeks: streak };
  if (visits >= target) return { kind: "target_met" };
  if (visits > 0) return { kind: "showed_up" };
  return { kind: "fresh" };
}
