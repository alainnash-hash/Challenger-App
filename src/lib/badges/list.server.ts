import "server-only";

import { localDate, summariseWeeks } from "@/lib/domain/attendance";
import { composeBadges, myBadgesRpcSchema, type MyBadges } from "@/lib/domain/badges";
import { badgesEnabled } from "@/lib/member/badges-flag.server";
import { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

export type BadgesLoad =
  // "off": Badges is dark for this member (BADGES flag): nothing is read and nothing shows.
  | { kind: "off" | "signed_out" | "unlinked" | "unavailable" }
  | { kind: "linked"; data: MyBadges };

// The member's current weekly streak, worked out exactly as Home does it (summariseWeeks over their own attended
// days, every holiday week they have used protected), from their own rows. Null when it can't be read: the streak
// badges then show no progress rather than a wrong one.
async function currentStreak(client: Client, now: number): Promise<number | null> {
  try {
    const [settings, days, holiday] = await Promise.all([
      client.from("settings").select("timezone, core_checkins_per_week").single(),
      client.from("attendance_days").select("local_date, kinds").order("local_date", { ascending: false }).limit(1000),
      client.from("holiday_weeks").select("week_start"),
    ]);
    if (settings.error || !settings.data || days.error || holiday.error) return null;
    const today = localDate(now, settings.data.timezone);
    const attended = (days.data ?? []).filter((day) => day.kinds.length > 0).map((day) => day.local_date);
    return summariseWeeks(attended, today, settings.data.core_checkins_per_week, 8, (holiday.data ?? []).map((row) => row.week_start)).weeklyStreak;
  } catch {
    return null;
  }
}

// The member's own badges through their own session (my_badges() answers only their data, and earns what is cheap and
// exact for them first). Same shape as GET /api/badges. Never throws.
export async function readBadges(client: Client, now = Date.now()): Promise<Exclude<BadgesLoad, { kind: "signed_out" | "off" }>> {
  try {
    const { data, error } = await client.rpc("my_badges");
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return { kind: "unavailable" };
    const answer = data as { result?: unknown; best?: unknown; newest?: unknown; badges?: unknown };
    if (answer.result === "not_linked") return { kind: "unlinked" };
    if (answer.result !== "ok") return { kind: "unavailable" };
    const parsed = myBadgesRpcSchema.safeParse({ best: answer.best, newest: answer.newest, badges: answer.badges });
    if (!parsed.success) return { kind: "unavailable" };
    return { kind: "linked", data: composeBadges(parsed.data, await currentStreak(client, now)) };
  } catch {
    return { kind: "unavailable" };
  }
}

// For server-rendered pages. Never throws.
export async function loadBadges(): Promise<BadgesLoad> {
  try {
    if (!(await badgesEnabled())) return { kind: "off" };
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    if (authError || !auth?.claims?.sub) return { kind: "signed_out" };
    return await readBadges(client);
  } catch {
    return { kind: "unavailable" };
  }
}
