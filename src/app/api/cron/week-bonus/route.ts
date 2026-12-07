import { reply } from "@/lib/admin/http";
import { weeksToAward } from "@/lib/admin/leaderboard";
import { goalRewardsOn, streakRewardsOn, streakRows } from "@/lib/admin/streaks";
import { adminStore } from "@/lib/admin/store";
import { addDays, localDate } from "@/lib/domain/attendance";
import { getServerEnv } from "@/lib/env.server";
import { adminKeyMatches } from "@/lib/security/admin-key";
import { recordSecurityEvent } from "@/lib/security/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The daily award run (vercel.json: 00:00 UTC, 11:00 Melbourne in summer,
// after ahp-sync's nightly run has sent Sunday's visits). Vercel sends
// "Authorization: Bearer <CRON_SECRET>"; nothing runs without it, and nothing
// runs at all if the secret isn't set. The key check hashes both sides before a
// constant-time compare. It asks the database to award every finished season
// week (the pre-season never pays); a week already awarded just answers
// "already", so a missed day is caught up the next. Then the season's top 5,
// once the season has ended. Then streak rewards (milestones reached, recorded
// once, from the same streak as Home) and last month's gym goal once the month
// is over (migration 20261206010000). Each step fails on its own.
export async function GET(request: Request) {
  let secret: string | undefined;
  try { secret = getServerEnv().CRON_SECRET; } catch { secret = undefined; }
  if (!secret) {
    recordSecurityEvent(request, "cron_not_configured");
    return reply({ error: "not_configured" }, 503);
  }
  if (!adminKeyMatches(request.headers.get("authorization"), secret)) {
    recordSecurityEvent(request, "cron_401");
    return reply({ error: "unauthorized" }, 401);
  }

  // Security Watch's dead-man check (RW17): every run that got past the key
  // leaves one cron_run row with counts only, whatever happened.
  let counts: [number, number, number] = [0, 0, 0];
  let ok = false;
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    const season = await store.leaderboardSeason(today);
    const weeks: { weekStart: string; result: string; winners?: number }[] = [];
    for (const weekStart of season ? weeksToAward(season, today) : []) {
      // One week failing doesn't stop the others; the next run tries it again.
      try { weeks.push({ weekStart, ...(await store.awardWeek(weekStart)) }); } catch { weeks.push({ weekStart, result: "unavailable" }); }
    }
    let seasonPrizes: { result: string; winners?: number };
    try { seasonPrizes = await store.awardSeason(); } catch { seasonPrizes = { result: "unavailable" }; }
    let streaks: { result: string; members?: number; added?: number };
    if (!streakRewardsOn()) streaks = { result: "paused" };
    else try {
      const input = await store.streakInputs(addDays(today, -364));
      const rows = input.firstMilestone === null ? [] : streakRows(input, today, input.target, input.firstMilestone);
      streaks = rows.length === 0 ? { result: "none", members: 0 } : { members: rows.length, ...(await store.recordStreaks(rows)) };
    } catch { streaks = { result: "unavailable" }; }
    let goal: { result: string; months?: number; winners?: number };
    if (!goalRewardsOn()) goal = { result: "paused" };
    else try { goal = await store.awardGoal(); } catch { goal = { result: "unavailable" }; }
    const failed = weeks.some((week) => week.result === "unavailable") || [seasonPrizes, streaks, goal].some((step) => step.result === "unavailable");
    const awarded = weeks.filter((week) => week.result === "awarded");
    counts = [awarded.length, awarded.reduce((sum, week) => sum + (week.winners ?? 0), 0),
      seasonPrizes.result === "awarded" ? seasonPrizes.winners ?? 0 : 0];
    ok = !failed;
    return reply({ today, weeks, seasonPrizes, streaks, goal }, failed ? 503 : 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  } finally {
    recordSecurityEvent(request, "cron_run", { detail: ok ? "ok" : "unavailable", counts });
  }
}
