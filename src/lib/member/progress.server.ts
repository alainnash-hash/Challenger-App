import "server-only";

import { after } from "next/server";
import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { profileFromRows } from "@/lib/domain/profile";
import { recapLedgerSources } from "@/lib/domain/recap";
import { getServerEnv } from "@/lib/env.server";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { backfill } from "./link";
import { supabaseLinkStore } from "./store";
import type { LinkIssue } from "./link";
import type { AwayWorkout } from "@/lib/domain/survivor";
import { isCoach } from "./coach";
import { homeFromRows, type MemberProgress, type SeasonRows } from "./progress";

// Reads only the signed-in member's own rows, with their session: row level
// security limits every query to them, so no member id is passed around.
// Speed (Nash, 4 Dec: "should be less than 1 sec"): the session is checked
// locally (getClaims verifies the token's signature with the project's public
// key, no network call), then every read goes out at once, in one round.
export async function getMemberProgress(now: number): Promise<MemberProgress> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError || !userId) {
      const status = (authError as { status?: number } | null)?.status ?? 0;
      return status >= 500 ? { kind: "unavailable" } : { kind: "signed_out" };
    }

    const [memberRow, settings, days, balance, seasonRow, joined, away, completions, holiday, shares, workouts, ledger, workoutStart, seasonPoints, gamePlan, competes] = await Promise.all([
      client.from("members").select("id, first_name, nickname, status, link_issue, entitlements, clubfit_member_id, backfilled_at").eq("auth_user_id", userId).maybeSingle(),
      // "*": the bonus points arrive with migration 20261206010000; this read works before and after it.
      client.from("settings").select("*").single(),
      // Newest first; about two and a half years of visits is plenty for a streak.
      client.from("attendance_days").select("local_date, kinds").order("local_date", { ascending: false }).limit(1000),
      client.rpc("my_points_balance"),
      // The season still running or coming up (a day of slack for time zones;
      // survivorProgress works out whether it is running today), with its live
      // missions (members can't read archived ones).
      // "*": singlet_order_cutoff (the singlet pre-order cut-off) arrives with its migration; this read works before and after it.
      client.from("seasons").select("*, season_missions(id, week, title, body, place, alt_title, alt_body, unlocks_on, points, proof)")
        .gte("ends_on", new Date(now - 86_400_000).toISOString().slice(0, 10)).order("starts_on").limit(1).maybeSingle(),
      // The member's own Survivor rows, for every season; matched to the season below.
      client.from("season_members").select("season_id, singlet_size"),
      client.from("away_workouts").select("local_date").order("local_date", { ascending: false }).limit(400),
      client.from("mission_completions").select("mission_id, completed_on, result_seconds"),
      // "*": ended_at arrives with migration 20261205150000; this read works before and after it.
      client.from("holiday_weeks").select("*"),
      client.from("share_claims").select("week_start").order("week_start", { ascending: false }).limit(100),
      memberWorkouts(client),
      // The "Last week" card's non-visit points. The gym's time zone isn't known yet in
      // this round, so take every such row from the last 15 days (more than any week
      // plus the last one can span in any time zone) and let weeklyRecap pick the week.
      client.from("points_ledger").select("amount, source_type, created_at").in("source_type", [...recapLedgerSources])
        .gte("created_at", new Date(now - 15 * 86_400_000).toISOString()).limit(500),
      openWorkout(client, now),
      // The member's own season points (Evan's season: 20 sessions AND 600 points).
      client.rpc("my_season_points"),
      // The member's own Game Plan goals (RLS: only theirs); unreadable just means none.
      client.from("game_plan_goals").select("season_id, goals"),
      // Staff and the not-competing list (Nash, 8 Dec: "use app, never compete"); unreadable: shown as usual.
      client.rpc("i_compete"),
    ]);
    if (memberRow.error) return { kind: "unavailable" };
    const member = memberRow.data;
    if (!member || member.status !== "active") {
      return { kind: "unlinked", linkIssue: (member?.link_issue as LinkIssue | null) ?? null };
    }

    // Past visits didn't load when they linked: try again (at most every 10 minutes).
    // Runs after the page is sent, so Home never waits on it (M4).
    if (!member.backfilled_at && member.clubfit_member_id) {
      const { id, clubfit_member_id: number } = member;
      try { after(() => retryBackfill(id, number)); } catch { /* never let this affect Home (N4) */ }
    }

    // The holiday weeks protect the streak, so Home needs them to show it right: unreadable means unavailable, not a streak broken by an outage.
    if (settings.error || !settings.data || days.error || balance.error || holiday.error || typeof balance.data !== "number") return { kind: "unavailable" };
    // A season that can't be read leaves Home without the card rather than failing it.
    const seasonReadable = !seasonRow.error && seasonRow.data && !joined.error && !away.error && !completions.error && !holiday.error && !shares.error;
    let season: SeasonRows | null = null;
    if (seasonReadable && seasonRow.data) {
      const { season_missions: missions, ...row } = seasonRow.data;
      season = {
        season: row,
        missions: [...(missions ?? [])].sort((a, b) => a.week - b.week).map((mission) => ({ ...mission, place: mission.place === "gym" || mission.place === "challenge" ? mission.place : "app" as const })),
        joined: (joined.data ?? []).some((entry) => entry.season_id === row.id),
        singletSize: (joined.data ?? []).find((entry) => entry.season_id === row.id)?.singlet_size ?? null,
        gamePlan: gamePlan.error ? null : (gamePlan.data ?? []).find((entry) => entry.season_id === row.id)?.goals ?? null,
        away: away.data ?? [],
        completions: completions.data ?? [],
        holidayWeeks: (holiday.data ?? []).filter((entry) => entry.season_id === row.id).map((entry) => entry.week_start),
        endedHolidayWeeks: (holiday.data ?? []).filter((entry) => entry.season_id === row.id && (entry as { ended_at?: string | null }).ended_at)
          .map((entry) => entry.week_start),
        shareWeeks: (shares.data ?? []).map((entry) => entry.week_start),
        workoutStart,
        // Unreadable: no points line rather than a wrong one.
        points: seasonPoints.error || typeof seasonPoints.data !== "number" ? null : seasonPoints.data,
        ...(isCoach(competes) ? { coach: true } : {}),
      };
    }
    // Every holiday week the member has used, in any season (already read in the same round; RLS limits it to their own).
    const holidayWeeks = (holiday.data ?? []).map((entry) => entry.week_start);
    return {
      kind: "linked",
      home: homeFromRows({ member, settings: settings.data, days: days.data ?? [], balance: balance.data, now, season, workouts, holidayWeeks, ledger: ledger.error ? null : ledger.data }),
      // The "You" screen reads the same rows again: an unreadable away list just leaves those days out.
      profile: profileFromRows({ days: days.data ?? [], away: away.error ? [] : away.data ?? [], settings: settings.data, holidayWeeks, now }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

type Client = Awaited<ReturnType<typeof createClient>>;

// The member's timed away workout, if one is running (migration 20261205200000).
// The start time is the server's. Over 4 hours it has expired. Unreadable (or
// before the migration) means none, never an error on Home.
const awayKinds = new Set(["run", "walk", "swim", "ride", "home", "other"]);
async function openWorkout(client: Client, now: number): Promise<{ workout: AwayWorkout; startedAt: string } | null> {
  try {
    const from = client.from.bind(client) as unknown as (table: string) => { select: (columns: string) => { maybeSingle: () => PromiseLike<{ data: { workout: string; started_at: string } | null; error: unknown }> } };
    const { data, error } = await from("workout_starts").select("workout, started_at").maybeSingle();
    if (error || !data || !awayKinds.has(data.workout)) return null;
    const started = Date.parse(data.started_at);
    if (!Number.isFinite(started) || now - started >= 4 * 3_600_000) return null;
    return { workout: data.workout as AwayWorkout, startedAt: new Date(started).toISOString() };
  } catch {
    return null;
  }
}

// The member's own coach workouts (RLS: only theirs, archived ones hidden), plus
// the workouts for everyone (migration 20261208020000), which have no assignment
// row until the member first completes one. Open ones first, soonest due first.
// Can't be read: shown as none.
type WorkoutRow = { id: string; title: string; coach_name: string; note: string | null; due_on: string; points: number;
  workout_exercises: { position: number; name: string; detail: string | null }[] | null };
const workoutColumns = "id, title, coach_name, note, due_on, points, workout_exercises(position, name, detail)";
async function memberWorkouts(client: Client) {
  const [assigned, everyone] = await Promise.all([
    client.from("workout_assignments").select(`completed_at, workouts!inner(${workoutColumns})`).limit(50),
    client.from("workouts").select(workoutColumns).eq("for_everyone", true).limit(10),
  ]);
  if (assigned.error || !assigned.data) return [];
  const view = (workout: WorkoutRow, done: boolean) => ({
    id: workout.id, title: workout.title, coach: workout.coach_name, note: workout.note, dueOn: workout.due_on, points: workout.points, done,
    exercises: [...(workout.workout_exercises ?? [])].sort((a, b) => a.position - b.position).map(({ name, detail }) => ({ name, detail })),
  });
  const mine = assigned.data.map((row) => view(row.workouts as unknown as WorkoutRow, row.completed_at !== null));
  const seen = new Set(mine.map((workout) => workout.id));
  // A failed read of the shared ones still shows the member's own.
  const open = everyone.error ? [] : ((everyone.data ?? []) as unknown as WorkoutRow[]).filter((workout) => !seen.has(workout.id)).map((workout) => view(workout, false));
  return [...mine, ...open].sort((a, b) => Number(a.done) - Number(b.done) || a.dueOn.localeCompare(b.dueOn));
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
