import "server-only";

import { avatarSrc } from "@/lib/profile/avatar";
import { isCoach } from "./coach";
import { weekOf, type LeaderboardSeason } from "@/lib/admin/leaderboard";
import { localDate } from "@/lib/domain/attendance";
import { createClient } from "@/lib/supabase/server";
import { sessionEnded } from "@/lib/auth/session";
import { ttlCache } from "@/lib/ttl-cache";

// The Summer Survivor board for the signed-in member, with their own session:
// leaderboard_week / leaderboard_season return only opted-in members' names
// (nickname, else first name) plus the member's own row, and no member ids.
// points: public points (migration 20261206020000 ranks by them); 0 before it.
export type BoardRow = { rank: number | null; name: string; initial: string; sessions: number; points: number; me: boolean; avatar?: string };
export type Board = {
  optedIn: boolean;
  // Staff and the not-competing list (Nash, 8 Dec: "use app, never compete"): never on the board, told why.
  coach?: boolean;
  // The season's count runs from week 1 (startsOn) to its last day.
  season: { startsOn: string; endsOn: string; prize: string | null };
  week: { start: string; end: string; preseason: boolean } | null;
  weekRows: BoardRow[];
  seasonRows: BoardRow[];
  winners: { weekStart: string; rows: { rank: number; name: string; initial: string; points: number; me: boolean }[] } | null;
};
export type BoardLoad = { kind: "signed_out" | "unlinked" | "unavailable" | "no_season" } | { kind: "linked"; board: Board };

type RpcRow = { rank: number | null; name: string; initial: string; sessions: number; points?: number | null; me: boolean; avatar?: string | null };
const rows = (data: unknown): BoardRow[] => ((data ?? []) as RpcRow[]).map((row) => ({
  rank: row.rank, name: row.name.slice(0, 40), initial: row.initial.slice(0, 2) || "M", sessions: row.sessions, points: typeof row.points === "number" ? row.points : 0, me: row.me,
  ...(avatarSrc(row.avatar) ? { avatar: avatarSrc(row.avatar) } : {}),
}));

// The gym's time zone and the running season's dates are the same for every member and change a few times a
// season, so a warm server remembers them for a minute. With them known, the week's board is asked for in the
// same round as everything else instead of after it (one database round trip less on Community). Nothing about
// a member is kept: their own row, opt-in and standings are always read fresh.
type SeasonRow = LeaderboardSeason & { prize_text: string | null };
const gym = ttlCache<{ timezone: string; season: SeasonRow | null; on: string }>(60_000);

export async function getBoard(now: number): Promise<BoardLoad> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError && !sessionEnded(authError)) return { kind: "unavailable" };
    if (authError || !userId) return { kind: "signed_out" };
    // The remembered season counts only while it is still the running one (a day of slack for time zones).
    const day = new Date(now - 86_400_000).toISOString().slice(0, 10);
    const known = gym.get();
    const remembered = known && (known.season === null || known.season.ends_on >= day) ? known : undefined;
    const knownWeek = remembered?.season ? weekOf(remembered.season, localDate(now, remembered.timezone)) : null;
    // One round: who they are, the season board and last week's winners (and, when the season is remembered, this week's board).
    const [memberRow, settings, seasonRow, season, winners, earlyWeekly, competes] = await Promise.all([
      client.from("members").select("status, show_on_leaderboard").eq("auth_user_id", userId).maybeSingle(),
      remembered ? null : client.from("settings").select("timezone").single(),
      remembered ? null : client.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions, bonus_points, prize_text")
        .gte("ends_on", day).order("starts_on").limit(1).maybeSingle(),
      client.rpc("leaderboard_season"),
      client.rpc("last_week_winners"),
      knownWeek ? client.rpc("leaderboard_week", { p_week_start: knownWeek.start }) : null,
      client.rpc("i_compete"),
    ]);
    if (memberRow.error || settings?.error || seasonRow?.error) return { kind: "unavailable" };
    if (!memberRow.data || memberRow.data.status !== "active") return { kind: "unlinked" };
    const timezone = remembered ? remembered.timezone : settings!.data!.timezone;
    const current: SeasonRow | null = remembered ? remembered.season : (seasonRow!.data as SeasonRow | null);
    if (!remembered) gym.set({ timezone, season: current, on: day });
    if (!current) return { kind: "no_season" };
    const today = localDate(now, timezone);
    const week = weekOf(current, today);
    const weekly = earlyWeekly && knownWeek?.start === week?.start ? earlyWeekly : week ? await client.rpc("leaderboard_week", { p_week_start: week.start }) : null;
    if (season.error || winners.error || weekly?.error) return { kind: "unavailable" };
    const won = (winners.data ?? []) as { week_start: string; rank: number; name: string; initial: string; points: number; me: boolean }[];
    return {
      kind: "linked",
      board: {
        optedIn: memberRow.data.show_on_leaderboard,
        ...(isCoach(competes) ? { coach: true } : {}),
        season: { startsOn: current.starts_on, endsOn: current.ends_on, prize: current.prize_text?.slice(0, 200) ?? null },
        week,
        weekRows: rows(weekly?.data),
        seasonRows: rows(season.data),
        winners: won.length === 0 ? null : {
          weekStart: won[0]!.week_start,
          rows: won.map((row) => ({ rank: row.rank, name: row.name.slice(0, 40), initial: row.initial.slice(0, 2) || "M", points: row.points, me: row.me })),
        },
      },
    };
  } catch {
    return { kind: "unavailable" };
  }
}
