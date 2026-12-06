import { adminLeaderboardQuerySchema, guardAdmin, invalidField, reply } from "@/lib/admin/http";
import { seasonWeeks, weekOf } from "@/lib/admin/leaderboard";
import { adminStore } from "@/lib/admin/store";
import { seasonSummary } from "@/lib/admin/survivor-overview";
import { localDate } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The Summer Survivor leaderboard for the dashboard (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?week=YYYY-MM-DD (a season week start; default this week) ->
//     { season, week, weekEnd, preseason, rows: [{ rank, prizeRank, memberNumber, publicSessions, publicPoints, optedIn }],
//       winners: [{ rank, memberNumber, points, awardedAt }], bonusPoints }
//   ?scope=season -> { season, scope: "season", rows, seasonWinners: [{ rank, memberNumber, publicSessions, publicPoints, awardedAt }] }
// Ranked by public points, then sessions (migration 20261206020000). rank counts
// everyone joined; prizeRank is the place among everyone with public points
// (opted in or not); null at 0. season carries targetPoints.
// Member numbers only: the dashboard adds names from ClubFit.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const query = adminLeaderboardQuerySchema.safeParse(params);
  if (!query.success) return invalidField(query.error);
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    const season = await store.leaderboardSeason(today);
    if ("scope" in query.data) {
      if (!season) return reply({ season: null, scope: "season", rows: [], seasonWinners: [] }, 200);
      const [rows, seasonWinners] = await Promise.all([store.seasonStandings(), store.seasonWinners(season.id)]);
      return reply({ season: seasonSummary(season, today), scope: "season", rows, seasonWinners }, 200);
    }
    if (!season) return reply({ season: null, week: null, rows: [], winners: [], bonusPoints: null }, 200);
    const weeks = seasonWeeks(season);
    // Default: this week; before the season its first week, after it the last.
    const fallback = weekOf(season, today) ?? (today < weeks[0]!.start ? weeks[0]! : weeks.at(-1)!);
    const asked = query.data.week;
    const week = asked === undefined ? fallback : weeks.find((entry) => entry.start === asked);
    if (!week) return reply({ error: "invalid", field: "week" }, 400);
    const [rows, winners] = await Promise.all([store.weekStandings(week.start), store.weekWinners(season.id, week.start)]);
    return reply({ season: seasonSummary(season, today), week: week.start, weekEnd: week.end, preseason: week.preseason, rows, winners, bonusPoints: season.bonus_points }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
