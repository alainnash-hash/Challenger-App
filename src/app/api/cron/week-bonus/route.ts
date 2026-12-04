import { reply } from "@/lib/admin/http";
import { weeksToAward } from "@/lib/admin/leaderboard";
import { adminStore } from "@/lib/admin/store";
import { localDate } from "@/lib/domain/attendance";
import { getServerEnv } from "@/lib/env.server";
import { adminKeyMatches } from "@/lib/security/admin-key";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The daily award run (vercel.json: 00:00 UTC, 11:00 Melbourne in summer,
// after ahp-sync's nightly run has sent Sunday's visits). Vercel sends
// "Authorization: Bearer <CRON_SECRET>"; nothing runs without it, and nothing
// runs at all if the secret isn't set. The key check hashes both sides before a
// constant-time compare. It asks the database to award every finished season
// week (the pre-season never pays); a week already awarded just answers
// "already", so a missed day is caught up the next. Then the season's top 5,
// once the season has ended.
export async function GET(request: Request) {
  let secret: string | undefined;
  try { secret = getServerEnv().CRON_SECRET; } catch { secret = undefined; }
  if (!secret) return reply({ error: "not_configured" }, 503);
  if (!adminKeyMatches(request.headers.get("authorization"), secret)) return reply({ error: "unauthorized" }, 401);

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
    const failed = weeks.some((week) => week.result === "unavailable") || seasonPrizes.result === "unavailable";
    return reply({ today, weeks, seasonPrizes }, failed ? 503 : 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
