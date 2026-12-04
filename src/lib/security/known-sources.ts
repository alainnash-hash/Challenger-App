// Every points_ledger source_type a migration writes (Security Watch RW11: a row
// from any other source is a finding). grants.test.ts reads every ledger insert
// in supabase/migrations and fails when a new source is missing here.
// Not yet on main when this was written (Jimmy, 4 Dec):
// - bonus_mission: the bonus missions (migration 20261206010000). Its key can name a
//   clinic check-up, so it is never broken down per member by source type in any
//   signal, only totals.
// - fam_signup: +150 per new guest member (Steve's staff challenges, 20261206110000);
//   public, not clinical.
export const KNOWN_LEDGER_SOURCES = [
  "attendance_day",
  "season_mission",
  "workout",
  "story_share",
  "share_reversed",
  "recipe_share",
  "recipe_share_reversed",
  "week_bonus",
  "bonus_mission",
  "fam_signup",
] as const;
