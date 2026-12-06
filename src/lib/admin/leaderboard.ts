import { addDays } from "@/lib/domain/attendance";

// The weekly leaderboard for staff and the daily award run (shapes agreed with
// Jimmy, 4 Dec). Pure, so the week rules can be tested; the database does the
// ranking (admin_week_standings, award_week_bonus). Member numbers only: the
// dashboard adds names from ClubFit.

export type LeaderboardSeason = { id: string; name: string; opens_on: string | null; starts_on: string; ends_on: string; target_sessions: number; target_points?: number | null; bonus_points: number[] };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const weekCount = (season: LeaderboardSeason) => Math.max(1, Math.floor((daysBetween(season.starts_on, season.ends_on) + 1) / 7));

// Every week the season has, as the database counts them (season_week_start):
// the pre-season (opens_on to the day before week 1) is its own short week;
// the season's final day belongs to the last week.
export function seasonWeeks(season: LeaderboardSeason): { start: string; end: string; preseason: boolean }[] {
  const weeks = weekCount(season);
  const list = Array.from({ length: weeks }, (_, index) => {
    const start = addDays(season.starts_on, 7 * index);
    return { start, end: index === weeks - 1 ? season.ends_on : addDays(start, 6), preseason: false };
  });
  return season.opens_on && season.opens_on < season.starts_on
    ? [{ start: season.opens_on, end: addDays(season.starts_on, -1), preseason: true }, ...list]
    : list;
}

// The week holding today (null outside the season).
export function weekOf(season: LeaderboardSeason, today: string) {
  return seasonWeeks(season).find((week) => today >= week.start && today <= week.end) ?? null;
}

// Weeks the daily run should award: finished, and not the pre-season (testing
// only, pays nothing). award_week_bonus is idempotent, so asking again for a
// week already awarded just answers "already".
export function weeksToAward(season: LeaderboardSeason, today: string): string[] {
  return seasonWeeks(season).filter((week) => !week.preseason && week.end < today).map((week) => week.start);
}

// points: public points, the ranking since migration 20261206020000 (absent before it: 0).
export type StandingRow = { rank: number; prize_rank: number | null; member_number: string | null; sessions: number; points?: number | null; opted_in: boolean };
export const standingRows = (rows: StandingRow[]) => rows
  .filter((row) => row.member_number)
  .map((row) => ({ rank: row.rank, prizeRank: row.prize_rank, memberNumber: row.member_number as string, publicSessions: row.sessions, publicPoints: row.points ?? 0, optedIn: row.opted_in }));
