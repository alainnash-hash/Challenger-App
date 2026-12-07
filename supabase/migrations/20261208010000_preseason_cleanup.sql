-- ONE-OFF cleanup of the Summer Survivor pre-season TEST rows. Not a new rule.
--
-- Nash, 4 Dec: "the preseason is only for my clients and me to test and make
-- fixes". Cleanup: "Clean up Mon morning" (in challenger-app-97's tab) and
-- "im ok with the preseason cleanup" (in Jimmy's). The pre-season is Fri 4 to
-- Sun 6 Dec 2026 (summer-survivor-2026: opens_on 2026-12-04, starts_on
-- 2026-12-07). It runs on Mon 7 Dec, about 6am Melbourne.
--
-- The points ledger is append-only everywhere else (AGENTS.md); this migration
-- is the single deliberate exception, a DELETE of test credits so a tester can
-- do the week-1 mission for real. Deleting, not adding a negative row, is the
-- point: the ledger's unique (source_type, source_id) key is freed, so the
-- mission pays exactly once again with no function change. Weekly recap cards
-- will drop those test points, which is correct.
--
-- What goes (ONLY rows dated from opens_on up to, not including, starts_on,
-- reached through the seasons row; no member ids are written here):
--   ledger  'story_share'      the pre-season share credits (a share_claims row for the pre-season week)
--   ledger  'share_reversed'   a staff reversal of one of those shares (it would otherwise leave a negative balance)
--   ledger  'season_mission'   credits for a mission_completions row dated in the pre-season
--   mission_completions        dated in the pre-season, for this season's missions
--   share_claims               for the pre-season week (week_start = opens_on)
--   holiday_weeks              for this season, week_start in the pre-season
--   away_workouts              dated in the pre-season
-- What stays: attendance_day points (real visits) and every other source_type
-- ('workout' coach workouts, 'week_bonus' which the pre-season never pays), season_members
-- (everyone stays joined), community posts and high-fives, and everything dated
-- on or after starts_on.
--
-- Safe if run late or twice: it touches nothing dated on or after starts_on, and a
-- second run finds nothing to remove. One admin_audit row records the counts.
do $$
declare
  s public.seasons;
  v_n int;
  v_p bigint;
  v_details jsonb := '{}'::jsonb;
  v_total int := 0;
begin
  select * into s from public.seasons where slug = 'summer-survivor-2026';
  if not found or s.opens_on is null or s.opens_on >= s.starts_on then
    return;
  end if;
  v_details := jsonb_build_object('from', s.opens_on, 'before', s.starts_on);

  -- 1. Ledger rows first: they are found through the claims and completions below.
  with gone as (
    delete from public.points_ledger l
    where l.source_type = 'share_reversed'
      and exists (select 1 from public.share_claims c
                  where c.id::text = l.source_id and c.week_start >= s.opens_on and c.week_start < s.starts_on)
    returning l.amount)
  select count(*), coalesce(sum(amount), 0) into v_n, v_p from gone;
  v_details := v_details || jsonb_build_object('share_reversed', jsonb_build_object('rows', v_n, 'points', v_p));
  v_total := v_total + v_n;

  with gone as (
    delete from public.points_ledger l
    where l.source_type = 'story_share'
      and exists (select 1 from public.share_claims c
                  where l.source_id = c.member_id::text || ':' || c.week_start::text
                    and c.week_start >= s.opens_on and c.week_start < s.starts_on)
    returning l.amount)
  select count(*), coalesce(sum(amount), 0) into v_n, v_p from gone;
  v_details := v_details || jsonb_build_object('story_share', jsonb_build_object('rows', v_n, 'points', v_p));
  v_total := v_total + v_n;

  with gone as (
    delete from public.points_ledger l
    where l.source_type = 'season_mission'
      and exists (select 1 from public.mission_completions mc
                  join public.season_missions m on m.id = mc.mission_id
                  where m.season_id = s.id and mc.completed_on >= s.opens_on and mc.completed_on < s.starts_on
                    and l.source_id = mc.member_id::text || ':' || mc.mission_id::text)
    returning l.amount)
  select count(*), coalesce(sum(amount), 0) into v_n, v_p from gone;
  v_details := v_details || jsonb_build_object('season_mission', jsonb_build_object('rows', v_n, 'points', v_p));
  v_total := v_total + v_n;

  -- 2. The rows that made them.
  with gone as (
    delete from public.mission_completions mc
    where mc.completed_on >= s.opens_on and mc.completed_on < s.starts_on
      and exists (select 1 from public.season_missions m where m.id = mc.mission_id and m.season_id = s.id)
    returning 1)
  select count(*) into v_n from gone;
  v_details := v_details || jsonb_build_object('mission_completions', jsonb_build_object('rows', v_n));
  v_total := v_total + v_n;

  with gone as (
    delete from public.share_claims c where c.week_start >= s.opens_on and c.week_start < s.starts_on returning 1)
  select count(*) into v_n from gone;
  v_details := v_details || jsonb_build_object('share_claims', jsonb_build_object('rows', v_n));
  v_total := v_total + v_n;

  with gone as (
    delete from public.holiday_weeks h
    where h.season_id = s.id and h.week_start >= s.opens_on and h.week_start < s.starts_on returning 1)
  select count(*) into v_n from gone;
  v_details := v_details || jsonb_build_object('holiday_weeks', jsonb_build_object('rows', v_n));
  v_total := v_total + v_n;

  with gone as (
    delete from public.away_workouts a where a.local_date >= s.opens_on and a.local_date < s.starts_on returning 1)
  select count(*) into v_n from gone;
  v_details := v_details || jsonb_build_object('away_workouts', jsonb_build_object('rows', v_n));
  v_total := v_total + v_n;

  -- One audit row: the first run always, a later run only if it removed something.
  if v_total > 0 or not exists (select 1 from public.admin_audit where action = 'preseason.cleanup' and target_id = s.id::text) then
    insert into public.admin_audit (staff_name, action, target_type, target_id, details)
      values ('system: pre-season cleanup', 'preseason.cleanup', 'season', s.id::text, v_details);
  end if;
end $$;
