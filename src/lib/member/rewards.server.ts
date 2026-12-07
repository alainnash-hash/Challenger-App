import "server-only";

import { STREAK_REWARD, type RewardsDashboardData } from "@/lib/domain/rewards";
import { createClient } from "@/lib/supabase/server";

// The streak milestones (everyone's) and the member's own earned rewards
// (RLS: only theirs), migration 20261206010000. Unreadable, or before that
// migration, means none: the Rewards tab still shows the balance and streak.
type Row = { kind: string; ref: string; reward: string; given_at: string | null };
// Streak rewards are not named to members yet (Nash, 7 Dec: "the week streak dont add
// names to it yet. just add reward"): the names stay in the database for staff, and
// members see "Reward". The gym goal keeps its reward, which Nash has named.
const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", timeZone: "UTC" });

export function rewardsFromRows(milestoneRows: { weeks: number; reward: string }[], earned: Row[]): Pick<RewardsDashboardData, "milestones" | "ready"> {
  const streak = new Map(earned.filter((row) => row.kind === "streak").map((row) => [row.ref, row]));
  const milestones = [...milestoneRows].sort((a, b) => a.weeks - b.weeks).slice(0, 6).map((row) => {
    const mine = streak.get(String(row.weeks));
    return { weeks: row.weeks, reward: STREAK_REWARD, claimed: Boolean(mine?.given_at), ...(mine && !mine.given_at ? { earned: true } : {}) };
  });
  // Streak rewards are off the Rewards tab for now (Nash, 7 Dec: "remove the 4 and 8 weeks
  // reward"): ones already earned stay valid for staff, but only the gym goal shows here.
  const ready = earned.filter((row) => !row.given_at && row.kind !== "streak").slice(0, 12).map((row) => ({
    reward: row.kind === "streak" ? STREAK_REWARD : row.reward.slice(0, 80),
    why: row.kind === "goal" && /^\d{4}-\d{2}$/.test(row.ref) ? `${monthName.format(new Date(`${row.ref}-01T00:00:00Z`))} gym goal` : `${row.ref}-week streak`,
  }));
  return { milestones, ready };
}

export async function memberRewards(): Promise<Pick<RewardsDashboardData, "milestones" | "ready">> {
  try {
    const client = await createClient();
    const from = client.from.bind(client) as unknown as (table: string) => { select: (columns: string) => PromiseLike<{ data: unknown[] | null; error: unknown }> };
    const [milestones, earned] = await Promise.all([
      from("streak_milestones").select("weeks, reward"),
      from("member_rewards").select("kind, ref, reward, given_at"),
    ]);
    if (milestones.error || earned.error) return { milestones: [], ready: [] };
    return rewardsFromRows((milestones.data ?? []) as { weeks: number; reward: string }[], (earned.data ?? []) as Row[]);
  } catch {
    return { milestones: [], ready: [] };
  }
}
