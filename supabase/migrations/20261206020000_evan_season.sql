-- Summer Survivor switches to Evan's roadmap (Nash, 4 Dec, via Jimmy's plan
-- outputs/rewards-connect/PLAN-evan-roadmap-2026-12-04.md):
--   * 6 weeks, Mon 7 Dec 2026 to Sun 17 Jan 2027.
--   * Finisher (the singlet) = 20 sessions AND 600 points.
--   * The board ranks by total POINTS. Top 5 at the end win the duffle bag;
--     an extra prize for the highest total is announced later.
--   * Evan's 6 challenges replace the draft weekly missions, 50 points each.
--   * Weekly top-3 bonus stays (100/60/30), ranked by public points that week.
-- Points:
--   * Season points = every ledger point earned in the season dates. A visit
--     day's points belong to the day visited (not the night it synced).
--   * PUBLIC points (anything other members see) leave out points from days
--     whose only visits were clinic visits (physio or coaching), and the bonus
--     missions (coaching / check-up). The member's own total (the singlet) uses all.

-- ---- Weeks: a season of whole weeks ending on a Sunday ----
-- The old formula counted (ends - starts) / 7 weeks, which assumed the last day
-- was an extra Monday. (ends - starts + 1) / 7 gives the same 7 weeks for the
-- old 7 Dec - 25 Jan season and 6 weeks for 7 Dec - 17 Jan.
create or replace function public.season_week_start(p_season public.seasons, p_today date) returns date
language sql immutable security definer set search_path = ''
as $$ select case when p_today < p_season.starts_on then public.season_opens(p_season)
  else p_season.starts_on + 7 * least((p_today - p_season.starts_on) / 7, (p_season.ends_on - p_season.starts_on + 1) / 7 - 1) end $$;

-- ---- The season ----
alter table public.seasons add column target_points int not null default 0 check (target_points between 0 and 100000);
update public.seasons set ends_on = date '2027-01-17', target_sessions = 20, target_points = 600,
  reward_text = 'Survivor singlet',
  prize_text = 'Top 5 at the end win an AHP duffle bag with goodies. An extra prize for the highest total will be announced.'
  where slug = 'summer-survivor-2026';

-- ---- Evan's 6 challenges (his wording; 50 points each) ----
-- place 'challenge': done in the app on the honour system (or a door scan, or
-- staff), not a gym session of its own. proof: how it's completed.
alter table public.season_missions drop constraint if exists season_missions_place_check;
alter table public.season_missions add constraint season_missions_place_check check (place in ('app', 'gym', 'challenge'));
alter table public.season_missions add column proof text check (proof is null or proof in ('time', 'scan', 'honour', 'staff', 'goals'));
alter table public.mission_completions add column result_seconds int check (result_seconds is null or result_seconds between 30 and 7200);

do $$
declare
  v_season uuid := (select id from public.seasons where slug = 'summer-survivor-2026');
  v_start date := (select starts_on from public.seasons where slug = 'summer-survivor-2026');
  r record;
begin
  if v_season is null then return; end if;
  for r in select * from (values
    (1, 'Summer Benchmark', 'Row 1,000 m for time. Scale it to 750 m, or 1,000 m with rests. Enter your time here; you''ll try to beat it in week 6.', 'time'),
    (2, 'Christmas Countdown 25', '12 exercises × 25 reps, 35-minute cap. Do it in the gym: your door scan that day counts.', 'scan'),
    (3, 'Festive Fuel', 'Log a meal photo or your protein on 4 of the 7 days this week. Once you''ve done 4 days, tick it here.', 'honour'),
    (4, 'The Summer K', '10,000 steps every day for 7 days.', 'honour'),
    (5, 'Bring the Fam', 'Bring a friend or family member to train with you. The front desk logs your guest. +150 more if they join by Sun 17 Jan.', 'staff'),
    (6, '2027 Game Plan', 'Set 3 goals for the next 8 weeks and book a check-in with a coach.', 'goals')
  ) as t(week, title, body, proof) loop
    update public.season_missions set title = r.title, body = r.body, place = 'challenge', points = 50, proof = r.proof,
      alt_title = null, alt_body = null, unlocks_on = v_start + 7 * (r.week - 1)
      where season_id = v_season and week = r.week and archived_at is null;
    -- Only live rows (an archived week with a replacement must not come back,
    -- review M2); every week 1-6 has one live row on live today.
    if not found then raise exception 'Summer Survivor week % has no live mission to turn into a challenge', r.week; end if;
  end loop;
  -- The old season's 7th week no longer exists.
  update public.season_missions set archived_at = now() where season_id = v_season and week > 6 and archived_at is null;
end $$;

-- A challenge, done (or entered) by the member. 'time' needs the time in
-- seconds; 'scan' needs a gym, recovery or logged visit that day; 'staff' and
-- 'goals' are ticked by staff (not here). Points via the ledger, once.
create or replace function public.survivor_complete_challenge(p_mission uuid, p_seconds int default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_mission public.season_missions;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < public.season_opens(v_season) then return jsonb_build_object('result', 'not_running'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id and archived_at is null for share;
  if v_mission.id is null or v_mission.unlocks_on <> public.season_mission_week(v_season, v_today) then
    return jsonb_build_object('result', 'not_this_week');
  end if;
  if v_mission.place <> 'challenge' then return jsonb_build_object('result', 'not_challenge'); end if;
  if v_mission.proof in ('staff', 'goals') then return jsonb_build_object('result', 'staff_only'); end if;
  -- Holiday mode pauses the gym-based ones (Nash, 4 Dec); Festive Fuel and The
  -- Summer K work at home or away (review M4).
  if v_mission.proof in ('time', 'scan') and public.holiday_on(v_member, v_season, v_today) then
    return jsonb_build_object('result', 'on_holiday');
  end if;
  if v_mission.proof = 'time' and (p_seconds is null or p_seconds not between 30 and 7200) then
    return jsonb_build_object('result', 'invalid');
  end if;
  if v_mission.proof = 'scan' and not exists (select 1 from public.attendance_days
      where member_id = v_member and local_date = v_today and kinds && array['gym', 'recovery', 'logged']) then
    return jsonb_build_object('result', 'needs_scan');
  end if;
  insert into public.mission_completions (member_id, mission_id, completed_on, result_seconds)
    values (v_member, v_mission.id, v_today, case when v_mission.proof = 'time' then p_seconds end)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, public.mission_points(v_mission, v_season), 'Survivor challenge', 'season_mission', v_member::text || ':' || v_mission.id::text);
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.survivor_complete_challenge(uuid, int) from public, anon;
grant execute on function public.survivor_complete_challenge(uuid, int) to authenticated;

-- ---- Points in a date range (server only) ----
-- The day a ledger row belongs to:
--   * a visit day: the day visited (from its source id), not the night it synced;
--   * a weekly bonus: its week's Monday (review H2: week 6's is paid on Mon 18 Jan
--     and still belongs to the season);
--   * a staff reversal of a story or recipe share: the day of the row it
--     reverses (review M1), else the day it was written;
--   * anything else: the gym-local day it was written.
-- Every such day is on or before the row's own created_at, so rows written
-- before p_from can be skipped (the created_at index; review M5). p_member:
-- one member only (the singlet check and Home), else everyone.
create or replace function public.ledger_points(p_from date, p_to date, p_public boolean, p_weekly boolean, p_member uuid default null)
returns table (member_id uuid, points int)
language sql stable security definer set search_path = ''
as $$
  with tz as (select coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne') as zone),
  rows as (
    select l.member_id, l.amount, l.source_type,
      case
        when l.source_type = 'attendance_day' then split_part(split_part(l.source_id, ':', 2), '#', 1)::date
        when l.source_type = 'week_bonus' then split_part(l.source_id, ':', 2)::date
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
    -- Public: no bonus missions (coaching / check-up), no coach workouts (a
    -- one-member workout suggests 1:1 coaching; review H1), no clinic-only days.
    and (not p_public or r.source_type not in ('bonus_mission', 'workout'))
    and (not p_public or r.source_type <> 'attendance_day' or exists (
      select 1 from public.attendance_days d where d.member_id = r.member_id and d.local_date = r.visit_day
        and d.kinds && array['gym', 'recovery', 'logged']))
    -- A week's race leaves out the weekly bonuses themselves.
    and (not p_weekly or r.source_type <> 'week_bonus')
  group by r.member_id
$$;
revoke all on function public.ledger_points(date, date, boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.ledger_points(date, date, boolean, boolean, uuid) to service_role;
create index if not exists points_ledger_created_at on public.points_ledger (created_at);

-- ---- Standings, now with points (return types change: drop and recreate) ----
drop function if exists public.leaderboard_season();
drop function if exists public.leaderboard_week(date);
drop function if exists public.admin_week_standings(date);
drop function if exists public.admin_season_standings();
drop function if exists public.week_standings(public.seasons, date);
drop function if exists public.season_standings(public.seasons);
drop function if exists public.range_standings(public.seasons, date, date);

-- Everyone's standing between two days (server only): sessions as before,
-- plus PUBLIC points. Ranked by points, then sessions, then who got there first.
create function public.range_standings(p_season public.seasons, p_from date, p_to date, p_weekly boolean default false)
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
  ),
  days as (
    select d.member_id, d.local_date as day from public.attendance_days d, bounds b
      where d.member_id in (select id from players)
        and d.local_date between b.week_from and b.week_to and d.kinds && array['gym', 'recovery', 'logged']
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

create function public.week_standings(p_season public.seasons, p_week_start date)
returns table (member_id uuid, opted_in boolean, sessions int, points int, mission_points int, reached date)
language sql stable security definer set search_path = ''
as $$
  select * from public.range_standings(p_season, p_week_start, public.season_week_end(p_season, p_week_start), true)
  where p_week_start = public.season_week_start(p_season, p_week_start)
    and p_week_start >= public.season_opens(p_season) and p_week_start <= p_season.ends_on
$$;
revoke all on function public.week_standings(public.seasons, date) from public, anon, authenticated;

-- The whole season so far, from week 1 (the pre-season never counts).
create function public.season_standings(p_season public.seasons)
returns table (member_id uuid, opted_in boolean, sessions int, points int, mission_points int, reached date)
language sql stable security definer set search_path = ''
as $$ select * from public.range_standings(p_season, p_season.starts_on, least(public.gym_today(), p_season.ends_on), false) $$;
revoke all on function public.season_standings(public.seasons) from public, anon, authenticated;

-- The board a member sees: the top 10 opted-in members with points (ties share
-- a rank), plus their own row. Names only; no member ids.
create function public.leaderboard_week(p_week_start date)
returns table (rank int, name text, initial text, sessions int, points int, me boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons := public.running_season(public.gym_today());
begin
  if v_member is null or v_season.id is null then return; end if;
  return query
    with standing as (
      select * from public.week_standings(v_season, p_week_start) where p_week_start is not null
      union all
      select * from public.season_standings(v_season) where p_week_start is null
    ),
    shown as (
      select s.*, rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last)::int as place
      from standing s where s.opted_in and s.points > 0
    ),
    mine as (
      select s.member_id, s.sessions, s.points,
             case when s.points <= 0 then null else
             (1 + (select count(*) from shown o where o.member_id <> s.member_id and
                    (o.points, o.sessions, -coalesce(o.reached - date '2000-01-01', 0))
                    > (s.points, s.sessions, -coalesce(s.reached - date '2000-01-01', 0))))::int end as place
      from standing s where s.member_id = v_member
    )
    select x.place, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           x.sessions, x.points, x.member_id = v_member
    from (
      select member_id, sessions, points, place from shown where place <= 10
      union
      select member_id, sessions, points, place from mine
    ) x join public.members m on m.id = x.member_id
    order by x.place nulls last, x.member_id = v_member desc;
end $$;
revoke all on function public.leaderboard_week(date) from public, anon;
grant execute on function public.leaderboard_week(date) to authenticated;

create function public.leaderboard_season()
returns table (rank int, name text, initial text, sessions int, points int, me boolean)
language sql stable security definer set search_path = ''
as $$ select * from public.leaderboard_week(null) $$;
revoke all on function public.leaderboard_season() from public, anon;
grant execute on function public.leaderboard_season() to authenticated;

-- ---- The member's own season points (all of them: the singlet check) ----
create or replace function public.own_season_points(p_season public.seasons, p_member uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce((select lp.points from public.ledger_points(p_season.starts_on, least(public.gym_today(), p_season.ends_on), false, false, p_member) lp
                   where lp.member_id = p_member), 0)
$$;
revoke all on function public.own_season_points(public.seasons, uuid) from public, anon, authenticated;

-- The signed-in member's own season points, for their Survivor card (only
-- theirs: there is no member argument). Null outside a season or when not linked.
create or replace function public.my_season_points()
returns int language sql stable security definer set search_path = ''
as $$
  select public.own_season_points(x.s, x.m)
  from (select public.running_season(public.gym_today()) as s, public.current_member_id() as m) x
  where (x.s).id is not null and x.m is not null
$$;
revoke all on function public.my_season_points() from public, anon;
grant execute on function public.my_season_points() to authenticated;

-- The singlet: 20 sessions AND 600 points (as in 20261205120000 otherwise).
create or replace function public.set_singlet_size(p_size text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons := public.running_season(public.gym_today());
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  -- A last-day finisher's Sunday visit syncs on Monday: the season that just
  -- ended still takes sizes for 14 days (review L7).
  if v_season.id is null then
    select * into v_season from public.seasons x
      where x.ends_on < public.gym_today() and x.ends_on >= public.gym_today() - 14 order by x.ends_on desc limit 1;
  end if;
  if v_season.id is null then return jsonb_build_object('result', 'not_running'); end if;
  if p_size is null or p_size not in ('mens-xs', 'mens-s', 'mens-m', 'mens-l', 'mens-xl', 'mens-2xl', 'mens-3xl',
                                      'womens-xs', 'womens-s', 'womens-m', 'womens-l', 'womens-xl', 'womens-2xl') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if public.own_season_sessions(v_season, v_member) < v_season.target_sessions
     or public.own_season_points(v_season, v_member) < v_season.target_points then
    return jsonb_build_object('result', 'not_reached');
  end if;
  update public.season_members set singlet_size = p_size where season_id = v_season.id and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'size_saved' else 'not_joined' end);
end $$;
revoke all on function public.set_singlet_size(text) from public, anon;
grant execute on function public.set_singlet_size(text) to authenticated;

-- ---- Weekly bonus: the top 3 by public points that week ----
create or replace function public.award_week_bonus(p_week_start date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := public.gym_today();
  v_season public.seasons := (select s from public.seasons s
    where p_week_start between coalesce(s.opens_on, s.starts_on) and s.ends_on order by s.starts_on limit 1);
  r record;
  v_awarded int := 0;
begin
  if v_season.id is null or p_week_start <> public.season_week_start(v_season, p_week_start) then
    return jsonb_build_object('result', 'not_a_week');
  end if;
  if p_week_start < v_season.starts_on then return jsonb_build_object('result', 'preseason'); end if;
  if v_today <= public.season_week_end(v_season, p_week_start) then return jsonb_build_object('result', 'not_finished'); end if;
  insert into public.week_awards (season_id, week_start) values (v_season.id, p_week_start) on conflict do nothing;
  if not found then return jsonb_build_object('result', 'already'); end if;
  for r in
    select s.member_id, s.sessions, s.points,
           rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last)::int as place
    from public.week_standings(v_season, p_week_start) s
    where s.points > 0
  loop
    if r.place > 3 then continue; end if;
    insert into public.week_winners (season_id, week_start, member_id, rank, points, sessions)
      values (v_season.id, p_week_start, r.member_id, r.place, v_season.bonus_points[r.place], r.sessions)
      on conflict do nothing;
    if found then
      v_awarded := v_awarded + 1;
      if v_season.bonus_points[r.place] > 0 then
        insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
          values (r.member_id, v_season.bonus_points[r.place], 'Weekly top ' || r.place, 'week_bonus', r.member_id::text || ':' || p_week_start::text)
          on conflict (source_type, source_id) do nothing;
      end if;
    end if;
  end loop;
  return jsonb_build_object('result', 'awarded', 'winners', v_awarded);
end $$;
revoke all on function public.award_week_bonus(date) from public, anon, authenticated;
grant execute on function public.award_week_bonus(date) to service_role;

-- ---- Staff standings with points ----
create function public.admin_week_standings(p_week_start date)
returns table (rank int, prize_rank int, member_number text, display_name text, sessions int, points int, opted_in boolean)
language sql stable security definer set search_path = ''
as $$
  with s as (
    select * from public.week_standings((select x from public.seasons x where p_week_start between coalesce(x.opens_on, x.starts_on) and x.ends_on
                                         order by x.starts_on limit 1), p_week_start)
  ),
  shown as (
    select member_id, (rank() over (order by points desc, sessions desc, reached asc nulls last))::int as place
    from s where points > 0
  )
  select (rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last))::int, shown.place,
         m.clubfit_member_id, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
         s.sessions, s.points, s.opted_in
  from s join public.members m on m.id = s.member_id left join shown on shown.member_id = s.member_id
  order by 1, 4
$$;
revoke all on function public.admin_week_standings(date) from public, anon, authenticated;
grant execute on function public.admin_week_standings(date) to service_role;

create function public.admin_season_standings()
returns table (rank int, prize_rank int, member_number text, display_name text, sessions int, points int, opted_in boolean)
language sql stable security definer set search_path = ''
as $$
  with s as (
    select * from public.season_standings((select x from public.seasons x where coalesce(x.opens_on, x.starts_on) <= public.gym_today()
                                           order by x.starts_on desc limit 1))
  ),
  shown as (
    select member_id, (rank() over (order by points desc, sessions desc, reached asc nulls last))::int as place
    from s where points > 0
  )
  select (rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last))::int, shown.place,
         m.clubfit_member_id, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
         s.sessions, s.points, s.opted_in
  from s join public.members m on m.id = s.member_id left join shown on shown.member_id = s.member_id
  order by 1, 4
$$;
revoke all on function public.admin_season_standings() from public, anon, authenticated;
grant execute on function public.admin_season_standings() to service_role;

-- ---- Staff mission saves (as in 20261204210000, two changes) ----
-- 1. The week check counts weeks like season_week_start: 7 Dec to 17 Jan is
--    6 weeks, so week 6 (from 11 Jan) can be edited.
-- 2. Editing a challenge keeps it a challenge (its proof stays): staff can
--    reword it or change its points, not turn it into an app or gym mission.
create or replace function public.admin_mission_save(p_id uuid, p_week_start date, p_title text, p_body text, p_place text, p_points int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.seasons := public.running_season(public.gym_today());
  v_week int;
  v_existing public.season_missions;
  v_id uuid;
begin
  if v_season.id is null then return jsonb_build_object('result', 'no_season'); end if;
  if p_week_start is null or p_title is null or p_body is null or coalesce(p_place, '') not in ('app', 'gym')
     or char_length(btrim(p_title)) not between 1 and 80 or char_length(btrim(p_body)) not between 1 and 500
     or p_points is null or p_points not between 1 and 200 then
    return jsonb_build_object('result', 'invalid');
  end if;
  if p_week_start < v_season.starts_on or p_week_start > v_season.ends_on or (p_week_start - v_season.starts_on) % 7 <> 0
     or (p_week_start - v_season.starts_on) / 7 >= (v_season.ends_on - v_season.starts_on + 1) / 7 then
    return jsonb_build_object('result', 'invalid_week');
  end if;
  v_week := (p_week_start - v_season.starts_on) / 7 + 1;

  if p_id is not null then
    select * into v_existing from public.season_missions where id = p_id and season_id = v_season.id and archived_at is null for update;
    if v_existing.id is null then return jsonb_build_object('result', 'not_found'); end if;
    if exists (select 1 from public.mission_completions where mission_id = p_id) then
      return jsonb_build_object('result', 'has_completions');
    end if;
  end if;
  if exists (select 1 from public.season_missions where season_id = v_season.id and week = v_week and archived_at is null
             and id is distinct from p_id) then
    return jsonb_build_object('result', 'week_taken');
  end if;

  if p_id is null then
    insert into public.season_missions (season_id, week, title, body, place, unlocks_on, points)
      values (v_season.id, v_week, btrim(p_title), btrim(p_body), p_place, p_week_start, p_points)
      returning id into v_id;
    return jsonb_build_object('result', 'created', 'id', v_id);
  end if;
  -- The no-recovery alternative (week 4) stays unless the mission itself was rewritten (M1).
  update public.season_missions set week = v_week, unlocks_on = p_week_start, title = btrim(p_title), body = btrim(p_body),
    place = case when v_existing.place = 'challenge' then 'challenge' else p_place end, points = p_points,
    alt_title = case when btrim(p_title) = v_existing.title and btrim(p_body) = v_existing.body then v_existing.alt_title end,
    alt_body = case when btrim(p_title) = v_existing.title and btrim(p_body) = v_existing.body then v_existing.alt_body end
  where id = p_id;
  return jsonb_build_object('result', 'updated', 'id', p_id);
exception when unique_violation then
  -- Another save took the week at the same moment (L6).
  return jsonb_build_object('result', 'week_taken');
end $$;
revoke all on function public.admin_mission_save(uuid, date, text, text, text, int) from public, anon, authenticated;
grant execute on function public.admin_mission_save(uuid, date, text, text, text, int) to service_role;

-- ---- The season's top 5 by public points ----
alter table public.season_winners add column points int;
create or replace function public.award_season_prizes()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.seasons := (select x from public.seasons x where x.ends_on < public.gym_today() order by x.ends_on desc limit 1);
  v_rows int;
begin
  if v_season.id is null then return jsonb_build_object('result', 'not_finished'); end if;
  if exists (select 1 from public.season_winners where season_id = v_season.id) then
    return jsonb_build_object('result', 'already');
  end if;
  -- The last week's bonus is part of the season total (review H2): wait for it.
  if not exists (select 1 from public.week_awards where season_id = v_season.id
                 and week_start = public.season_week_start(v_season, v_season.ends_on)) then
    return jsonb_build_object('result', 'last_week_pending');
  end if;
  insert into public.season_winners (season_id, member_id, rank, sessions, points)
    select v_season.id, member_id, place, sessions, points from (
      select member_id, sessions, points, (rank() over (order by points desc, sessions desc, reached asc nulls last))::int as place
      from public.season_standings(v_season) where points > 0
    ) ranked where place <= 5;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', 'awarded', 'winners', v_rows);
end $$;
revoke all on function public.award_season_prizes() from public, anon, authenticated;
grant execute on function public.award_season_prizes() to service_role;
