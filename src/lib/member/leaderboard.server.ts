import "server-only";

import { weekOf } from "@/lib/admin/leaderboard";
import { localDate } from "@/lib/domain/attendance";
import { createClient } from "@/lib/supabase/server";

// The Summer Survivor board for the signed-in member, with their own session:
// leaderboard_week / leaderboard_season return only opted-in members' names
// (nickname, else first name) plus the member's own row, and no member ids.
// points: public points (migration 20261206020000 ranks by them); 0 before it.
export type BoardRow = { rank: number | null; name: string; initial: string; sessions: number; points: number; me: boolean };
export type Board = {
  optedIn: boolean;
  // The season's count runs from week 1 (startsOn) to its last day.
  season: { startsOn: string; endsOn: string; prize: string | null };
  week: { start: string; end: string; preseason: boolean } | null;
  weekRows: BoardRow[];
  seasonRows: BoardRow[];
  winners: { weekStart: string; rows: { rank: number; name: string; initial: string; points: number; me: boolean }[] } | null;
};
export type BoardLoad = { kind: "signed_out" | "unlinked" | "unavailable" | "no_season" } | { kind: "linked"; board: Board };

type RpcRow = { rank: number | null; name: string; initial: string; sessions: number; points?: number | null; me: boolean };
const rows = (data: unknown): BoardRow[] => ((data ?? []) as RpcRow[]).map((row) => ({
  rank: row.rank, name: row.name.slice(0, 40), initial: row.initial.slice(0, 2) || "M", sessions: row.sessions, points: typeof row.points === "number" ? row.points : 0, me: row.me,
}));

export async function getBoard(now: number): Promise<BoardLoad> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError || !userId) return { kind: "signed_out" };
    // One round: who they are, the gym's time zone, the season, the season board and last week's winners.
    const [memberRow, settings, seasonRow, season, winners] = await Promise.all([
      client.from("members").select("status, show_on_leaderboard").eq("auth_user_id", userId).maybeSingle(),
      client.from("settings").select("timezone").single(),
      client.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions, bonus_points, prize_text")
        .gte("ends_on", new Date(now - 86_400_000).toISOString().slice(0, 10)).order("starts_on").limit(1).maybeSingle(),
      client.rpc("leaderboard_season"),
      client.rpc("last_week_winners"),
    ]);
    if (memberRow.error || settings.error || seasonRow.error) return { kind: "unavailable" };
    if (!memberRow.data || memberRow.data.status !== "active") return { kind: "unlinked" };
    if (!seasonRow.data) return { kind: "no_season" };
    const today = localDate(now, settings.data.timezone);
    const week = weekOf(seasonRow.data, today);
    const weekly = week ? await client.rpc("leaderboard_week", { p_week_start: week.start }) : null;
    if (season.error || winners.error || weekly?.error) return { kind: "unavailable" };
    const won = (winners.data ?? []) as { week_start: string; rank: number; name: string; initial: string; points: number; me: boolean }[];
    return {
      kind: "linked",
      board: {
        optedIn: memberRow.data.show_on_leaderboard,
        season: { startsOn: seasonRow.data.starts_on, endsOn: seasonRow.data.ends_on, prize: seasonRow.data.prize_text?.slice(0, 200) ?? null },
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
