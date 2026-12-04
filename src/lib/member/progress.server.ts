import "server-only";

import { after } from "next/server";
import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { getServerEnv } from "@/lib/env.server";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { backfill } from "./link";
import { supabaseLinkStore } from "./store";
import type { LinkIssue } from "./link";
import { homeFromRows, type MemberProgress, type SeasonRows } from "./progress";

// Reads only the signed-in member's own rows, with their session: row level
// security limits every query to them, so no member id is passed around.
export async function getMemberProgress(now: number): Promise<MemberProgress> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) {
      const status = (authError as { status?: number } | null)?.status ?? 0;
      return status >= 500 ? { kind: "unavailable" } : { kind: "signed_out" };
    }

    const { data: member, error: memberError } = await client.from("members")
      .select("id, first_name, nickname, status, link_issue, entitlements, clubfit_member_id, backfilled_at").eq("auth_user_id", auth.user.id).maybeSingle();
    if (memberError) return { kind: "unavailable" };
    if (!member || member.status !== "active") {
      return { kind: "unlinked", linkIssue: (member?.link_issue as LinkIssue | null) ?? null };
    }

    // Past visits didn't load when they linked: try again (at most every 10 minutes).
    // Runs after the page is sent, so Home never waits on it (M4).
    if (!member.backfilled_at && member.clubfit_member_id) {
      const { id, clubfit_member_id: number } = member;
      try { after(() => retryBackfill(id, number)); } catch { /* never let this affect Home (N4) */ }
    }

    const [settings, days, balance, seasonRow] = await Promise.all([
      client.from("settings").select("timezone, core_checkins_per_week, points_start_date").single(),
      // Newest first; about two and a half years of visits is plenty for a streak.
      client.from("attendance_days").select("local_date, kinds").order("local_date", { ascending: false }).limit(1000),
      client.rpc("my_points_balance"),
      // The season still running or coming up (a day of slack for time zones;
      // survivorProgress works out whether it is running today).
      client.from("seasons").select("id, name, label, opens_on, starts_on, ends_on, target_sessions, reward_text, away_per_week, holiday_weeks_max, mission_points, share_points")
        .gte("ends_on", new Date(now - 86_400_000).toISOString().slice(0, 10)).order("starts_on").limit(1).maybeSingle(),
    ]);
    if (settings.error || !settings.data || days.error || balance.error || typeof balance.data !== "number") return { kind: "unavailable" };
    // A season that can't be read leaves Home without the card rather than failing it.
    const [season, workouts] = await Promise.all([
      seasonRow.error || !seasonRow.data ? null : seasonRows(client, seasonRow.data),
      memberWorkouts(client),
    ]);
    return { kind: "linked", home: homeFromRows({ member, settings: settings.data, days: days.data ?? [], balance: balance.data, now, season, workouts }) };
  } catch {
    return { kind: "unavailable" };
  }
}

type Client = Awaited<ReturnType<typeof createClient>>;

// The member's own Summer Survivor rows; RLS limits each read to them.
async function seasonRows(client: Client, season: SeasonRows["season"]): Promise<SeasonRows | null> {
  const [missions, joined, away, completions, holiday, shares] = await Promise.all([
    client.from("season_missions").select("id, week, title, body, place, alt_title, alt_body, unlocks_on, points").eq("season_id", season.id).is("archived_at", null).order("week"),
    client.from("season_members").select("member_id").eq("season_id", season.id).maybeSingle(),
    client.from("away_workouts").select("local_date").gte("local_date", season.starts_on).lte("local_date", season.ends_on),
    client.from("mission_completions").select("mission_id, completed_on"),
    client.from("holiday_weeks").select("week_start").eq("season_id", season.id),
    client.from("share_claims").select("week_start").gte("week_start", season.starts_on),
  ]);
  if (missions.error || joined.error || away.error || completions.error || holiday.error || shares.error) return null;
  return {
    season,
    missions: (missions.data ?? []).map((mission) => ({ ...mission, place: mission.place === "gym" ? "gym" as const : "app" as const })),
    joined: Boolean(joined.data),
    away: away.data ?? [],
    completions: completions.data ?? [],
    holidayWeeks: (holiday.data ?? []).map((row) => row.week_start),
    shareWeeks: (shares.data ?? []).map((row) => row.week_start),
  };
}

// The member's own coach workouts (RLS: only theirs, archived ones hidden),
// open ones first, soonest due first. Can't be read: shown as none.
async function memberWorkouts(client: Client) {
  const { data, error } = await client.from("workout_assignments")
    .select("completed_at, workouts!inner(id, title, coach_name, note, due_on, points, workout_exercises(position, name, detail))").limit(50);
  if (error || !data) return [];
  return data.map((row) => {
    const workout = row.workouts as unknown as { id: string; title: string; coach_name: string; note: string | null; due_on: string; points: number;
      workout_exercises: { position: number; name: string; detail: string | null }[] | null };
    return {
      id: workout.id, title: workout.title, coach: workout.coach_name, note: workout.note, dueOn: workout.due_on, points: workout.points,
      done: row.completed_at !== null,
      exercises: [...(workout.workout_exercises ?? [])].sort((a, b) => a.position - b.position).map(({ name, detail }) => ({ name, detail })),
    };
  }).sort((a, b) => Number(a.done) - Number(b.done) || a.dueOn.localeCompare(b.dueOn));
}

async function retryBackfill(memberId: string, memberNumber: string) {
  try {
    if (await takeRateLimit("backfill-retry", memberId, 1, 600) !== "ok") return;
    const sync = createAhpSyncClient(getServerEnv());
    if (sync) await backfill({ memberId, memberNumber, store: supabaseLinkStore(), sync });
  } catch {
    // Tried again on a later visit.
  }
}
