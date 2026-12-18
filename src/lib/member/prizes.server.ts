import "server-only";

import { createClient } from "@/lib/supabase/server";

// What the Prizes page reads beyond Home's own data: the season's prize words and
// weekly bonus (the seasons row), and the visit points (settings). Members can read
// both tables (RLS); anything unreadable leaves that part out, never an error.
// Bring a friend (v2, Nash 17 Dec: only while its card is on) and the comeback bonus (Nash, 15 Dec) are optional:
// a screen without them leaves those lines out.
export type PrizeFacts = {
  prizeText: string | null; weeklyBonus: number[]; visitPoints: number | null; recoveryPoints: number | null;
  referralJoinPoints?: number | null; comebackPoints?: number | null; comebackDays?: number | null;
};

export async function getPrizeFacts(now: number): Promise<PrizeFacts> {
  const none: PrizeFacts = { prizeText: null, weeklyBonus: [], visitPoints: null, recoveryPoints: null };
  try {
    const client = await createClient();
    const [season, settings] = await Promise.all([
      client.from("seasons").select("bonus_points, prize_text")
        .gte("ends_on", new Date(now - 86_400_000).toISOString().slice(0, 10)).order("starts_on").limit(1).maybeSingle(),
      client.from("settings").select("points_checkin, points_recovery, referral_card_on, referral_join_points, comeback_points, comeback_days").single(),
    ]);
    const bonus = season.data?.bonus_points;
    return {
      prizeText: season.data?.prize_text?.slice(0, 200) ?? null,
      weeklyBonus: Array.isArray(bonus) ? bonus.filter((value): value is number => Number.isSafeInteger(value) && value > 0).slice(0, 3) : [],
      visitPoints: settings.data?.points_checkin ?? null,
      recoveryPoints: settings.data?.points_recovery ?? null,
      referralJoinPoints: settings.data?.referral_card_on ? settings.data.referral_join_points || null : null,
      comebackPoints: settings.data?.comeback_points || null,
      comebackDays: settings.data?.comeback_days ?? null,
    };
  } catch {
    return none;
  }
}
