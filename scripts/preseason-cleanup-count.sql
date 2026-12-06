-- READ-ONLY dry run for supabase/migrations/20261208010000_preseason_cleanup.sql.
-- One SELECT, no writes: what the cleanup WOULD remove, per kind, as row counts
-- and (for ledger rows) summed points. No ids, no names, no member numbers.
-- Same rules as the migration: this season only (reached through the seasons row),
-- only rows dated from opens_on up to, not including, starts_on.
-- Run it before the migration and again after: the second run must show 0 everywhere.
with s as (
  select id, opens_on, starts_on from public.seasons
  where slug = 'summer-survivor-2026' and opens_on is not null and opens_on < starts_on
)
select 'ledger story_share' as kind, count(*) as rows_removed, coalesce(sum(l.amount), 0) as points
from s, public.points_ledger l
where l.source_type = 'story_share'
  and exists (select 1 from public.share_claims c where l.source_id = c.member_id::text || ':' || c.week_start::text
              and c.week_start >= s.opens_on and c.week_start < s.starts_on)
union all
select 'ledger share_reversed', count(*), coalesce(sum(l.amount), 0)
from s, public.points_ledger l
where l.source_type = 'share_reversed'
  and exists (select 1 from public.share_claims c where c.id::text = l.source_id
              and c.week_start >= s.opens_on and c.week_start < s.starts_on)
union all
select 'ledger season_mission', count(*), coalesce(sum(l.amount), 0)
from s, public.points_ledger l
where l.source_type = 'season_mission'
  and exists (select 1 from public.mission_completions mc join public.season_missions m on m.id = mc.mission_id
              where m.season_id = s.id and mc.completed_on >= s.opens_on and mc.completed_on < s.starts_on
                and l.source_id = mc.member_id::text || ':' || mc.mission_id::text)
union all
select 'mission_completions', count(*), null
from s, public.mission_completions mc
where mc.completed_on >= s.opens_on and mc.completed_on < s.starts_on
  and exists (select 1 from public.season_missions m where m.id = mc.mission_id and m.season_id = s.id)
union all
select 'share_claims', count(*), null
from s, public.share_claims c where c.week_start >= s.opens_on and c.week_start < s.starts_on
union all
select 'holiday_weeks', count(*), null
from s, public.holiday_weeks h where h.season_id = s.id and h.week_start >= s.opens_on and h.week_start < s.starts_on
union all
select 'away_workouts', count(*), null
from s, public.away_workouts a where a.local_date >= s.opens_on and a.local_date < s.starts_on
union all
-- For comparison, never touched: visit points dated in the pre-season (they stay).
select 'KEPT attendance_day ledger rows', count(*), coalesce(sum(l.amount), 0)
from s, public.points_ledger l
where l.source_type = 'attendance_day'
  and case when split_part(split_part(l.source_id, ':', 2), '#', 1) ~ '^\d{4}-\d{2}-\d{2}$'
           then split_part(split_part(l.source_id, ':', 2), '#', 1)::date end >= s.opens_on
  and case when split_part(split_part(l.source_id, ':', 2), '#', 1) ~ '^\d{4}-\d{2}-\d{2}$'
           then split_part(split_part(l.source_id, ':', 2), '#', 1)::date end < s.starts_on;
