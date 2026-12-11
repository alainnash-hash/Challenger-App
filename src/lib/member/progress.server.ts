import "server-only";

import { after } from "next/server";
import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { profileFromRows } from "@/lib/domain/profile";
import { recapLedgerSources } from "@/lib/domain/recap";
import { getServerEnv } from "@/lib/env.server";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";
import { backfill } from "./link";
import { supabaseLinkStore } from "./store";
import type { LinkIssue } from "./link";
import type { AwayWorkout } from "@/lib/domain/survivor";
import { isCoach } from "./coach";
import { sessionEnded } from "@/lib/auth/session";
import { homeFromRows, type MemberProgress, type SeasonRows } from "./progress";

// Reads only the signed-in member's own rows, with their session: row level
// security limits every query to them, so no member id is passed around.
// Speed (Nash, 4 Dec: "should be less than 1 sec"): the session is checked
// locally (getClaims verifies the token's signature with the project's public
// key, no network call), then everything comes back in one database call,
// my_home (migration 20261208100000; live load test, 8 Dec: 16 separate reads per
// page queued a crowd opening the app at once). It runs as the member, so row
// level security still limits every row to them.
export async function getMemberProgress(now: number): Promise<MemberProgress> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError && !sessionEnded(authError)) return { kind: "unavailable" };
    if (authError || !userId) return { kind: "signed_out" };

    const { data: answer, error: answerError } = await client.rpc("my_home", {
      // The season still running or coming up (a day of slack for time zones; survivorProgress works out whether it is
      // running today). The "Last week" card's non-visit points: every such row from the last 15 days (more than any
      // week plus the last one can span in any time zone); weeklyRecap picks the week.
      p_season_from: new Date(now - 86_400_000).toISOString().slice(0, 10),
      p_ledger_since: new Date(now - 15 * 86_400_000).toISOString(),
      p_ledger_sources: [...recapLedgerSources],
    });
    if (answerError || !answer) return { kind: "unavailable" };
    const h = answer as unknown as HomeAnswer;
    // Each part in the shape the separate reads had, so everything below reads it the same way.
    const ok = <T>(data: T) => ({ data, error: null });
    const [memberRow, settings, days, balance, seasonRow, joined, away, completions, holiday, shares, ledger, seasonPoints, gamePlan, competes] = [
      ok(h.member), ok(h.settings), ok(h.days), ok(h.balance), ok(h.season), ok(h.joined), ok(h.away), ok(h.completions), ok(h.holiday),
      ok(h.shares), ok(h.ledger), ok(h.season_points), ok(h.game_plan), ok(h.competes)] as const;
    const workouts = memberWorkouts(h.assigned ?? [], h.everyone ?? []);
    const workoutStart = openWorkout(h.workout_start, now);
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
      home: homeFromRows({ member, settings: settings.data, days: days.data ?? [], balance: balance.data, now, season, workouts, holidayWeeks, ledger: ledger.error ? null : ledger.data,
        coach: isCoach(competes) }),
      // The "You" screen reads the same rows again: an unreadable away list just leaves those days out.
      profile: profileFromRows({ days: days.data ?? [], away: away.error ? [] : away.data ?? [], settings: settings.data, holidayWeeks, now }),
    };
  } catch {
    return { kind: "unavailable" };
  }
}

type Rows = Database["public"]["Tables"];
type Row<T extends keyof Rows> = Rows[T]["Row"];
// my_home's answer: the same columns the separate reads selected.
type HomeAnswer = {
  member: Pick<Row<"members">, "id" | "first_name" | "nickname" | "status" | "link_issue" | "entitlements" | "clubfit_member_id" | "backfilled_at"> | null;
  settings: Row<"settings"> | null;
  days: Pick<Row<"attendance_days">, "local_date" | "kinds">[];
  balance: number;
  season: (Row<"seasons"> & { season_missions: Pick<Row<"season_missions">, "id" | "week" | "title" | "body" | "place" | "alt_title" | "alt_body" | "unlocks_on" | "points" | "proof">[] }) | null;
  joined: Pick<Row<"season_members">, "season_id" | "singlet_size">[];
  away: Pick<Row<"away_workouts">, "local_date">[];
  completions: Pick<Row<"mission_completions">, "mission_id" | "completed_on" | "result_seconds">[];
  holiday: Row<"holiday_weeks">[];
  shares: Pick<Row<"share_claims">, "week_start">[];
  assigned: { completed_at: string | null; workouts: WorkoutRow }[] | null;
  everyone: WorkoutRow[] | null;
  ledger: Pick<Row<"points_ledger">, "amount" | "source_type" | "created_at">[];
  workout_start: { workout: string; started_at: string } | null;
  season_points: number | null;
  game_plan: Pick<Row<"game_plan_goals">, "season_id" | "goals">[];
  competes: boolean | null;
};

// The member's timed away workout, if one is running (migration 20261205200000).
// The start time is the server's. Over 4 hours it has expired. None or unreadable means none, never an error on Home.
const awayKinds = new Set(["run", "walk", "swim", "ride", "home", "other"]);
function openWorkout(data: HomeAnswer["workout_start"], now: number): { workout: AwayWorkout; startedAt: string } | null {
  try {
    if (!data || !awayKinds.has(data.workout)) return null;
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
function memberWorkouts(assigned: { completed_at: string | null; workouts: WorkoutRow }[], everyone: WorkoutRow[]) {
  const view = (workout: WorkoutRow, done: boolean) => ({
    id: workout.id, title: workout.title, coach: workout.coach_name, note: workout.note, dueOn: workout.due_on, points: workout.points, done,
    exercises: [...(workout.workout_exercises ?? [])].sort((a, b) => a.position - b.position).map(({ name, detail }) => ({ name, detail })),
  });
  const mine = assigned.map((row) => view(row.workouts, row.completed_at !== null));
  const seen = new Set(mine.map((workout) => workout.id));
  const open = everyone.filter((workout) => !seen.has(workout.id)).map((workout) => view(workout, false));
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
