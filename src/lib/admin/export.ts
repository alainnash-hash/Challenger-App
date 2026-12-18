// The nightly backup's read-only export (Nash, 8 Dec: a free nightly copy into the gym's Sydney Postgres; shape agreed
// with Wanda). Every table is listed here with its exact columns, never "*", so a new column is never copied by itself;
// a test fails when a table or column appears that this file hasn't decided on. Order: parents before children, safe
// to restore in. "text" columns are bigint/numeric, sent as strings so nothing loses precision.
export type ExportTable = { name: string; pk: string[]; columns: string[]; text?: string[] };

const t = (name: string, pk: string, columns: string, text?: string): ExportTable =>
  ({ name, pk: pk.split(","), columns: columns.split(","), ...(text ? { text: text.split(",") } : {}) });

export const exportTables: ExportTable[] = [
  t("settings", "id", "id,gym_name,timezone,core_checkins_per_week,holiday_max_days,photo_approval,points_checkin,points_core_mission,points_recovery,points_all_missions_bonus,bonus_coaching_points,bonus_checkup_points,points_start_date,updated_at,comeback_points,comeback_days,referral_join_points,referral_card_on"),
  t("membership_rules", "membership_type", "membership_type,coaching_offer,physio_offer,show_recovery_missions,notes,updated_at"),
  t("streak_milestones", "weeks", "weeks,reward"),
  t("recipes", "slug", "slug,title,episode,points,active,created_at"),
  t("seasons", "id", "id,slug,name,label,starts_on,ends_on,opens_on,target_sessions,target_points,reward_text,prize_text,away_per_week,holiday_weeks_max,mission_points,share_points,bonus_points,singlet_order_cutoff"),
  t("season_missions", "id", "id,season_id,week,title,body,alt_title,alt_body,place,points,proof,unlocks_on,archived_at"),
  t("workouts", "id", "id,title,coach_name,note,due_on,points,for_everyone,created_by,created_at,archived_at"),
  t("workout_exercises", "workout_id,position", "workout_id,position,name,detail"),
  t("community_goals", "month", "month,target,reward,min_visits,awarded_at"),
  t("community_goal_progress", "month", "month,member_days,event_seq,as_of,today,updated_at"),
  t("tv_announcements", "id", "id,title,body,date_line,image,image_label,starts_at,ends_at,sort_order,created_at,updated_at"),
  t("week_awards", "season_id,week_start", "season_id,week_start,awarded_at"),
  t("non_competitors", "member_number", "member_number,reason,set_by,set_at"),
  t("sync_events", "event_id", "event_id,received_at"),
  // claim_token is left out: a one-time linking secret has no place in a backup.
  t("members", "id", "id,auth_user_id,email,first_name,nickname,clubfit_member_id,status,link_issue,membership_type,membership_seq,entitlements,entitlements_updated_at,photo_consent,show_on_leaderboard,claimed_at,linked_at,link_checked_at,backfilled_at,created_at,updated_at", "membership_seq"),
  t("attendance_days", "member_id,local_date", "member_id,local_date,kinds,early_bird,recovery_from_log,seq,updated_at", "seq"),
  t("away_workouts", "member_id,local_date", "member_id,local_date,workout,created_at"),
  t("points_ledger", "id", "id,member_id,amount,reason,source_type,source_id,created_at"),
  t("weekly_streaks", "member_id,week_start", "member_id,week_start,core_met,holiday_protected,updated_at"),
  t("member_badges", "member_id,badge", "member_id,badge,earned_at,seen_at"),
  t("member_rewards", "id", "id,member_id,kind,ref,reward,earned_at,given_at,given_by"),
  t("season_members", "season_id,member_id", "season_id,member_id,joined_at,singlet_size"),
  t("holiday_weeks", "season_id,member_id,week_start", "season_id,member_id,week_start,ended_at"),
  t("season_winners", "season_id,member_id", "season_id,member_id,rank,sessions,points,awarded_at"),
  t("week_winners", "season_id,week_start,member_id", "season_id,week_start,member_id,rank,sessions,points,awarded_at"),
  t("game_plan_goals", "member_id,season_id", "member_id,season_id,goals,created_at,updated_at"),
  t("workout_assignments", "workout_id,member_id", "workout_id,member_id,completed_at"),
  t("workout_starts", "member_id", "member_id,workout,started_at"),
  t("share_claims", "member_id,week_start", "id,member_id,week_start,review_state,review_note,reviewed_at,reviewed_by,created_at"),
  t("recipe_shares", "member_id,recipe_slug", "id,member_id,recipe_slug,review_state,review_note,reviewed_at,reviewed_by,created_at"),
  t("benchmark_exercises", "id", "id,member_id,slug,name,unit,better,sort,created_at,archived_at"),
  t("community_posts", "id", "id,member_id,mission_id,body,created_at,hidden_at,hidden_by"),
  t("community_replies", "id", "id,post_id,member_id,body,created_at,hidden_at,hidden_by"),
  t("high_fives", "post_id,member_id", "post_id,member_id,created_at"),
  // Photos: the rows (storage paths) only, never a file.
  t("community_photos", "post_id", "post_id,photo_id,member_id,path,thumb_path,alt,width,height,bytes,status,approved_at,approved_by,confirmed_at,created_at"),
  t("profile_photos", "member_id", "member_id,photo_id,path,bytes,updated_at"),
  t("display_name_changes", "id", "id,member_id,old_name,new_name,changed_at,changed_by", "id"),
  t("benchmark_entries", "id", "id,member_id,exercise_id,value,reps,recorded_on,note,shared_at,shared_post_id,created_at", "value"),
  t("mission_completions", "member_id,mission_id", "member_id,mission_id,completed_on,result_seconds,post_id,created_at"),
  // Members' own recovery room logs, removals included (kept forever), and the change counter the sync reads them by.
  t("recovery_log_seq", "id", "id,last", "last"),
  t("recovery_logs", "id", "id,member_id,member,day,source,created_at,removed_at,removed_by,seq", "seq"),
  // Bring a friend v2 (Nash, 17-18 Dec): members' codes, and friends' invites (last name, email and mobile erased on
  // joining or closing).
  t("referral_codes", "member_id", "member_id,code,created_at"),
  t("referral_invites", "id", "id,member_id,first_name,last_name,email,mobile,consent_at,created_at,expires_at,state,state_at,joined_member_number,joined_on,points,payout_given_at,payout_given_by"),
  t("admin_audit", "id", "id,action,staff_name,target_type,target_id,details,created_at"),
];

// Decided against, so the drift test knows they were considered: short-lived counters and queues, request replay
// records, and security telemetry (hashed addresses) that is purged on its own schedule.
// tv_days: the sync's daily TV numbers (today's birthdays, all-time visits), kept a week and re-sent every day.
export const exportSkipped = ["rate_limits", "admin_requests", "storage_purge_queue", "security_events", "security_event_drops", "tv_days"];

export const exportTable = (name: string | null) => exportTables.find((table) => table.name === name) ?? null;

// The cursor is the last row's primary key, opaque to the caller.
export const encodeCursor = (values: unknown[]) => Buffer.from(JSON.stringify(values)).toString("base64url");
export function decodeCursor(cursor: string, size: number): string[] | null {
  try {
    const values: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    return Array.isArray(values) && values.length === size && values.every((value) => typeof value === "string" || typeof value === "number")
      ? values.map(String) : null;
  } catch { return null; }
}

// Keyset "after this key" as a PostgREST or() filter: (a > x) or (a = x and b > y) or ... Values are quoted, so commas,
// dots and brackets in keys (paths, text ids) can't break the filter.
const quote = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
export function afterKey(pk: string[], values: string[]): string {
  return pk.map((column, index) => {
    const equal = pk.slice(0, index).map((before, at) => `${before}.eq.${quote(values[at]!)}`);
    const greater = `${column}.gt.${quote(values[index]!)}`;
    return equal.length ? `and(${[...equal, greater].join(",")})` : greater;
  }).join(",");
}

// The select list, bigint/numeric columns cast to text.
export const selectList = (table: ExportTable) =>
  table.columns.map((column) => (table.text?.includes(column) ? `${column}:${column}::text` : column)).join(",");
