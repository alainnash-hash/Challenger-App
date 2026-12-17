import { createClient } from "@supabase/supabase-js";
import { pathToFileURL } from "node:url";
import { getPublicEnv } from "../src/lib/env.ts";

// migrations.test.ts fails when a migration adds a table that is missing here.
export const tables = [
  "settings",
  "members",
  "points_ledger",
  "weekly_streaks",
  "membership_rules",
  "admin_audit",
  "rate_limits",
  "attendance_days",
  "sync_events",
  "admin_requests",
  "seasons",
  "season_missions",
  "season_members",
  "holiday_weeks",
  "away_workouts",
  "workout_starts",
  "community_posts",
  "mission_completions",
  "share_claims",
  "benchmark_exercises",
  "benchmark_entries",
  "game_plan_goals",
  "recipes",
  "recipe_shares",
  "streak_milestones",
  "member_rewards",
  "community_goals",
  "community_goal_progress",
  "tv_announcements",
  "tv_days",
  "member_badges",
  "community_photos",
  "storage_purge_queue",
  "high_fives",
  "workouts",
  "workout_exercises",
  "workout_assignments",
  "community_replies",
  "week_winners",
  "week_awards",
  "season_winners",
  "security_events",
  "security_event_drops",
  "display_name_changes",
  "profile_photos",
  "non_competitors",
  "recovery_logs",
  "recovery_log_seq",
  "referral_codes",
  "referral_invites",
];

/**
 * @param {string} url
 * @param {string} publishableKey
 * @param {(message: string) => void} [log]
 */
export async function checkAnonymousAccess(url, publishableKey, log = console.log) {
  const client = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  let passed = true;

  for (const table of tables) {
    try {
      // Bound the response if access is accidentally open. Never print row values.
      const { data, count, error, status } = await client
        .from(table)
        .select("*", { count: "exact" })
        .limit(1)
        .abortSignal(AbortSignal.timeout(15000));

      // PostgREST uses 401 for anonymous privilege denials and 403 after login.
      if ((status === 401 || status === 403) && error?.code === "42501") {
        log(`${table}: PASS permission denied (HTTP ${status}, 42501)`);
      } else if (
        status === 200 &&
        !error &&
        Array.isArray(data) &&
        data.length === 0 &&
        (count === 0 || count === null)
      ) {
        log(`${table}: PASS 0 readable rows`);
      } else {
        passed = false;
        const rows = typeof count === "number"
          ? count
          : Array.isArray(data) ? data.length : "unknown";
        log(`${table}: FAIL HTTP ${status}, readable row count ${rows}`);
      }
    } catch {
      passed = false;
      // Network errors may contain URLs or credentials, so do not print the error.
      log(`${table}: FAIL request could not complete`);
    }
  }

  return passed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = getPublicEnv();
    const passed = await checkAnonymousAccess(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
    console.log(passed
      ? `PASS: all ${tables.length} tables deny anonymous data access.`
      : "FAIL: anonymous access was not proven safe.");
    process.exitCode = passed ? 0 : 1;
  } catch {
    console.error("Anonymous-access check could not start. Check the two public Supabase environment variables.");
    process.exitCode = 1;
  }
}
