-- PT on the board (Nash, 15 Dec: "thats why we include pt and 1:1 coaching. encourage others who doesnt have free.
-- book one."). Replaces the rule that the board leaves out every bonus mission and coach workout (20261206020000).
--   * Counts on the board and for the weekly top 3: the 1:1 coaching bonus, coach workouts, and days whose only
--     visit was PT (the session and its visit points).
--   * The coaching bonus pays for every PT day, not once a week (Nash, 15 Dec: "+100 every PT day", from week 1,
--     7 Dec). The sync sends days, not sessions: two sessions on one day are one PT day. The pre-season week stays at
--     once a week. Week 1's extra PT days are paid now.
--   * Stays private (the member's own total and the singlet only): the check-up bonus and physio-only days.
--   * A bonus paid after its week or month ends (a Sunday PT session the sync sends on Monday, or past sessions brought
--     in when a member signs up) counts on the last day of the period it was earned in, so it lands in the right
--     week's race. Bonuses paid before 15 Dec keep the day they were paid (Nash, 15 Dec: leave the pre-season ones).
--   * Any bonus row of another shape stays private, dated by when it was paid.
-- Weeks already awarded stay as paid (award_week_bonus freezes a week on its first run): week 1 is unchanged.

create or replace function public.ledger_points(p_from date, p_to date, p_public boolean, p_weekly boolean, p_member uuid default null)
returns table (member_id uuid, points int)
language sql stable security definer set search_path = ''
as $$
  with tz as (select coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne') as zone),
  rows as (
    select l.member_id, l.amount, l.source_type,
      substring(l.source_id from ':(coaching|checkup):\d{4}-\d{2}-\d{2}#') as bonus_kind,
      case
        when l.source_type = 'attendance_day' then split_part(split_part(l.source_id, ':', 2), '#', 1)::date
        when l.source_type = 'week_bonus' then split_part(l.source_id, ':', 2)::date
        when l.source_type = 'bonus_mission' and l.created_at >= timestamptz '2026-12-15 00:00:00+11'
             and l.source_id ~ ':(coaching|checkup):\d{4}-\d{2}-\d{2}#' then least(
          (l.created_at at time zone (select zone from tz))::date,
          case when l.source_id like '%:coaching:%'
            then substring(l.source_id from ':coaching:(\d{4}-\d{2}-\d{2})#')::date + 6
            else (date_trunc('month', substring(l.source_id from ':checkup:(\d{4}-\d{2}-\d{2})#')::date) + interval '1 month - 1 day')::date end)
        when l.source_type = 'share_reversed' then coalesce(
          (select (o.created_at at time zone (select zone from tz))::date
             from public.share_claims c
             join public.points_ledger o on o.source_type = 'story_share' and o.source_id = c.member_id::text || ':' || c.week_start::text
            where c.id::text = l.source_id limit 1),
          (l.created_at at time zone (select zone from tz))::date)
        when l.source_type = 'recipe_share_reversed' then coalesce(
          (select (o.created_at at time zone (select zone from tz))::date
             from public.recipe_shares rs
             join public.points_ledger o on o.source_type = 'recipe_share' and o.source_id = rs.member_id::text || ':' || rs.recipe_slug
            where rs.id::text = l.source_id limit 1),
          (l.created_at at time zone (select zone from tz))::date)
        else (l.created_at at time zone (select zone from tz))::date end as day,
      case when l.source_type = 'attendance_day' then split_part(split_part(l.source_id, ':', 2), '#', 1)::date end as visit_day
    from public.points_ledger l
    where (p_member is null or l.member_id = p_member)
      and l.created_at >= (p_from::timestamp at time zone (select zone from tz))
  )
  select r.member_id, sum(r.amount)::int
  from rows r
  where r.day between p_from and p_to
    -- Public: the 1:1 coaching bonus counts; the check-up (and any other bonus) never does. Coach workouts count.
    and (not p_public or r.source_type <> 'bonus_mission' or r.bonus_kind = 'coaching')
    -- Public: a day counts unless its only visit was physio.
    and (not p_public or r.source_type <> 'attendance_day' or exists (
      select 1 from public.attendance_days d where d.member_id = r.member_id and d.local_date = r.visit_day
        and d.kinds && array['gym', 'recovery', 'logged', 'coaching']))
    -- A week's race leaves out the weekly bonuses themselves.
    and (not p_weekly or r.source_type <> 'week_bonus')
  group by r.member_id
$$;
revoke all on function public.ledger_points(date, date, boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.ledger_points(date, date, boolean, boolean, uuid) to service_role;

-- The board's sessions: a PT-only day is a session; a physio-only day still isn't.
create or replace function public.range_standings(p_season public.seasons, p_from date, p_to date, p_weekly boolean default false)
returns table (member_id uuid, opted_in boolean, sessions int, points int, mission_points int, reached date)
language sql stable security definer set search_path = ''
as $$
  with bounds as (
    select greatest(p_from, public.season_opens(p_season)) as week_from, least(p_to, p_season.ends_on) as week_to
    where p_season.id is not null and p_from is not null and p_to is not null
  ),
  players as (
    select m.id, m.show_on_leaderboard
    from public.season_members sm join public.members m on m.id = sm.member_id
    where sm.season_id = p_season.id and m.status = 'active' and public.member_current(m.id)
      and public.member_competes(m.id)
  ),
  days as (
    select d.member_id, d.local_date as day from public.attendance_days d, bounds b
      where d.member_id in (select id from players)
        and d.local_date between b.week_from and b.week_to and d.kinds && array['gym', 'recovery', 'logged', 'coaching']
    union
    select a.member_id, a.local_date from public.away_workouts a, bounds b
      where a.member_id in (select id from players) and a.local_date between b.week_from and b.week_to
    union
    select c.member_id, c.completed_on from public.mission_completions c
      join public.season_missions sm on sm.id = c.mission_id, bounds b
      where c.member_id in (select id from players) and sm.season_id = p_season.id
        and sm.place = 'gym' and c.completed_on between b.week_from and b.week_to
  ),
  per_member as (select member_id, count(*)::int as sessions, max(day) as reached from days group by member_id),
  missions as (
    select c.member_id, sum(public.mission_points(sm, p_season))::int as points
    from public.mission_completions c join public.season_missions sm on sm.id = c.mission_id, bounds b
    where c.member_id in (select id from players) and sm.season_id = p_season.id and c.completed_on between b.week_from and b.week_to
    group by c.member_id
  ),
  pts as (select lp.member_id, lp.points from bounds b, public.ledger_points(b.week_from, b.week_to, true, p_weekly) lp)
  select p.id, p.show_on_leaderboard, coalesce(pm.sessions, 0), coalesce(pt.points, 0), coalesce(mi.points, 0), pm.reached
  from players p
  left join per_member pm on pm.member_id = p.id
  left join missions mi on mi.member_id = p.id
  left join pts pt on pt.member_id = p.id
  where exists (select 1 from bounds)
$$;
revoke all on function public.range_standings(public.seasons, date, date, boolean) from public, anon, authenticated;

-- ---- Every PT day pays the coaching bonus (Nash, 15 Dec) ----
-- The bonus for a period is worked out again from the member's days each time a day changes, so the ledger always holds
-- exactly what the days earn (a removed PT day takes its bonus back). Coaching weeks from 7 Dec pay per PT day; the
-- pre-season week and the check-up (once a month) pay once.
create or replace function public.reconcile_bonus(p_member uuid, p_key text, p_from date, p_to date, p_kind text, p_points int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_start date := (select points_start_date from public.settings limit 1);
  v_prefix text := p_member::text || ':' || p_key || ':' || p_from::text;
  v_days int;
  v_earned int;
  v_current int;
  v_rows int;
begin
  select count(*) into v_days from public.attendance_days d
    where d.member_id = p_member and d.local_date between greatest(p_from, coalesce(v_start, p_from)) and p_to and p_kind = any (d.kinds);
  v_earned := case
    when p_key = 'coaching' and p_from >= date '2026-12-07' then p_points * v_days
    when v_days > 0 then p_points
    else 0 end;
  select coalesce(sum(amount), 0), count(*) into v_current, v_rows from public.points_ledger
    where member_id = p_member and source_type = 'bonus_mission' and source_id like v_prefix || '#%';
  if v_earned <> v_current then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (p_member, v_earned - v_current, case when v_earned > v_current then 'Bonus mission' else 'Bonus mission removed' end,
              'bonus_mission', v_prefix || '#' || (v_rows + 1)::text);
  end if;
end $$;
revoke all on function public.reconcile_bonus(uuid, text, date, date, text, int) from public, anon, authenticated;

-- Week 1 onwards, paid now: every member-week with a PT day since 7 Dec is worked out again. The new rows count in the
-- week the sessions were in (ledger_points above), so week 1's extra PT days land in week 1 (already awarded).
do $$
declare r record;
begin
  for r in select distinct d.member_id, d.local_date - (extract(isodow from d.local_date)::int - 1) as week_start
           from public.attendance_days d where 'coaching' = any (d.kinds) and d.local_date >= date '2026-12-07'
  loop
    perform public.reconcile_bonus_missions(r.member_id, r.week_start);
  end loop;
end $$;
