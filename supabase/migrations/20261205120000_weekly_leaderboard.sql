-- The weekly Summer Survivor leaderboard and its top-3 bonus (rules v1,
-- Nash 4 Dec; design from Jimmy, 5 Dec; Nash: "continue building").
--
-- Ranked per season week (Mon-Sun; the pre-season is week 0) by PUBLIC
-- sessions: days with a gym, recovery or logged visit (never physio- or
-- coaching-only days), plus away workouts, plus days a gym mission was done.
-- Ties: more mission points that week, then whoever reached their count first.
-- Only members who opted in appear; everyone sees their own rank.

-- Opt-in, as agreed: nobody is shown until they choose to be. The first schema
-- had this on by default; everyone starts hidden now.
alter table public.members alter column show_on_leaderboard set default false;
update public.members set show_on_leaderboard = false where show_on_leaderboard;

-- The season's prizes (Nash, 5 Dec): "so at end everyone who finished the
-- season commited gets the singlet i sent. then top 5 gets goodies and that
-- duffle bag", and the target is 21 sessions ("make it 3 times a week maybe?
-- so 21?"). Staff can edit the wording.
alter table public.seasons add column prize_text text check (prize_text is null or char_length(prize_text) between 1 and 160);
update public.seasons set target_sessions = 21,
  reward_text = 'Survivor singlet',
  prize_text = 'Top 5 at the end of the season win an AHP duffle bag with goodies'
  where slug = 'summer-survivor-2026';

-- The singlet size, asked for once a member reaches the target; changeable
-- until the season ends. Cut and size in one value.
alter table public.season_members add column singlet_size text
  check (singlet_size is null or singlet_size in ('mens-xs', 'mens-s', 'mens-m', 'mens-l', 'mens-xl', 'mens-2xl', 'mens-3xl',
                                                  'womens-xs', 'womens-s', 'womens-m', 'womens-l', 'womens-xl', 'womens-2xl'));

-- The top-3 bonus for each week, staff can change it (each 0-500).
alter table public.seasons add column bonus_points int[] not null default '{100,60,30}'
  check (array_ndims(bonus_points) = 1 and array_lower(bonus_points, 1) = 1 and cardinality(bonus_points) = 3
         and array_position(bonus_points, null) is null and 0 <= all (bonus_points) and 500 >= all (bonus_points));

-- Who won each week, for "last week's winners" and the dashboard.
create table public.week_winners (
  season_id uuid not null references public.seasons on delete cascade,
  week_start date not null,
  member_id uuid not null references public.members on delete cascade,
  rank int not null check (rank between 1 and 3),
  points int not null check (points >= 0),
  sessions int not null,
  awarded_at timestamptz not null default now(),
  primary key (season_id, week_start, member_id)
);
alter table public.week_winners enable row level security;
revoke all on public.week_winners from public, anon, authenticated;
grant select on public.week_winners to service_role;

-- Everyone's standing between two days of a season (server only). Only
-- joined, active, current members. Used for one week and for the whole season.
create or replace function public.range_standings(p_season public.seasons, p_from date, p_to date)
returns table (member_id uuid, opted_in boolean, sessions int, mission_points int, reached date)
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
  -- Only the joined players' days, counted once each (Jimmy's M2).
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
  per_member as (
    select member_id, count(*)::int as sessions, max(day) as reached from days group by member_id
  ),
  missions as (
    select c.member_id, sum(public.mission_points(sm, p_season))::int as points
    from public.mission_completions c join public.season_missions sm on sm.id = c.mission_id, bounds b
    where c.member_id in (select id from players) and sm.season_id = p_season.id
      and c.completed_on between b.week_from and b.week_to
    group by c.member_id
  )
  select p.id, p.show_on_leaderboard, coalesce(pm.sessions, 0), coalesce(mi.points, 0), pm.reached
  from players p
  left join per_member pm on pm.member_id = p.id
  left join missions mi on mi.member_id = p.id
  where exists (select 1 from bounds)
$$;
revoke all on function public.range_standings(public.seasons, date, date) from public, anon, authenticated;

-- One season week. p_week_start must be one of the season's week starts.
create or replace function public.week_standings(p_season public.seasons, p_week_start date)
returns table (member_id uuid, opted_in boolean, sessions int, mission_points int, reached date)
language sql stable security definer set search_path = ''
as $$
  select * from public.range_standings(p_season, p_week_start, public.season_week_end(p_season, p_week_start))
  where p_week_start = public.season_week_start(p_season, p_week_start)
    and p_week_start >= public.season_opens(p_season) and p_week_start <= p_season.ends_on
$$;
revoke all on function public.week_standings(public.seasons, date) from public, anon, authenticated;

-- The whole season so far (the duffle-bag race), from week 1 (7 Dec) to
-- today: the pre-season is only for testing (Nash, 5 Dec: "the preseason is
-- only for my clients and me to test and make fixes"), so it never counts.
create or replace function public.season_standings(p_season public.seasons)
returns table (member_id uuid, opted_in boolean, sessions int, mission_points int, reached date)
language sql stable security definer set search_path = ''
as $$ select * from public.range_standings(p_season, p_season.starts_on, least(public.gym_today(), p_season.ends_on)) $$;
revoke all on function public.season_standings(public.seasons) from public, anon, authenticated;

-- The leaderboard a member sees: the top 10 opted-in members with at least
-- one session (ties share a rank), plus their own row ("You: 14th") even if
-- they are hidden. Names only (nickname, else first name); no member ids.
create or replace function public.leaderboard_week(p_week_start date)
returns table (rank int, name text, initial text, sessions int, me boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons := public.running_season(public.gym_today());
begin
  if v_member is null or v_season.id is null then return; end if;
  return query
    -- A week, or (with no date) the whole season so far.
    with standing as (
      select * from public.week_standings(v_season, p_week_start) where p_week_start is not null
      union all
      select * from public.season_standings(v_season) where p_week_start is null
    ),
    shown as (
      select s.*, rank() over (order by s.sessions desc, s.mission_points desc, s.reached asc nulls last)::int as place
      from standing s where s.opted_in and s.sessions > 0
    ),
    mine as (
      -- The viewer's place among the shown members, without moving anyone
      -- else; no place until they have a session (L3: never "You: 1st" at 0).
      select s.member_id, s.sessions,
             case when s.sessions = 0 then null else
             (1 + (select count(*) from shown o where o.member_id <> s.member_id and
                    (o.sessions, o.mission_points, -coalesce(o.reached - date '2000-01-01', 0))
                    > (s.sessions, s.mission_points, -coalesce(s.reached - date '2000-01-01', 0))))::int end as place
      from standing s where s.member_id = v_member
    )
    select x.place, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           x.sessions, x.member_id = v_member
    from (
      select member_id, sessions, place from shown where place <= 10
      union
      select member_id, sessions, place from mine
    ) x join public.members m on m.id = x.member_id
    order by x.place nulls last, x.member_id = v_member desc;
end $$;
revoke all on function public.leaderboard_week(date) from public, anon;
grant execute on function public.leaderboard_week(date) to authenticated;

-- The season-overall board ("Season: you're 7th"): the same rules over the whole season.
create or replace function public.leaderboard_season()
returns table (rank int, name text, initial text, sessions int, me boolean)
language sql stable security definer set search_path = ''
as $$ select * from public.leaderboard_week(null) $$;
revoke all on function public.leaderboard_season() from public, anon;
grant execute on function public.leaderboard_season() to authenticated;

-- A member's own session count for the season (any visit kind: it's their own
-- count), for the singlet: reached = at least the target. From week 1 (7 Dec):
-- pre-season test days never count.
create or replace function public.own_season_sessions(p_season public.seasons, p_member uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select count(*)::int from (
    select d.local_date from public.attendance_days d
      where d.member_id = p_member and cardinality(d.kinds) > 0
        and d.local_date between p_season.starts_on and least(public.gym_today(), p_season.ends_on)
    union
    select a.local_date from public.away_workouts a
      where a.member_id = p_member and a.local_date between p_season.starts_on and least(public.gym_today(), p_season.ends_on)
    union
    select c.completed_on from public.mission_completions c join public.season_missions sm on sm.id = c.mission_id
      where c.member_id = p_member and sm.place = 'gym' and sm.season_id = p_season.id
        and c.completed_on between p_season.starts_on and least(public.gym_today(), p_season.ends_on)
  ) days
$$;
revoke all on function public.own_season_sessions(public.seasons, uuid) from public, anon, authenticated;

-- The member picks their singlet size once they've reached the target;
-- changeable until the season ends. Deliberately no member_current check: a
-- member who earned the singlet can still give their size if their membership
-- lapses (Jimmy's L7). Keep this size list the same as the column check above.
create or replace function public.set_singlet_size(p_size text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons := public.running_season(public.gym_today());
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if v_season.id is null then return jsonb_build_object('result', 'not_running'); end if;
  if p_size is null or p_size not in ('mens-xs', 'mens-s', 'mens-m', 'mens-l', 'mens-xl', 'mens-2xl', 'mens-3xl',
                                      'womens-xs', 'womens-s', 'womens-m', 'womens-l', 'womens-xl', 'womens-2xl') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if public.own_season_sessions(v_season, v_member) < v_season.target_sessions then
    return jsonb_build_object('result', 'not_reached');
  end if;
  update public.season_members set singlet_size = p_size where season_id = v_season.id and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'size_saved' else 'not_joined' end);
end $$;
revoke all on function public.set_singlet_size(text) from public, anon;
grant execute on function public.set_singlet_size(text) to authenticated;

-- Last finished week's winners, for the members' "Last week's winners" card.
create or replace function public.last_week_winners()
returns table (week_start date, rank int, name text, initial text, points int, me boolean)
language sql stable security definer set search_path = ''
as $$
  select w.week_start, w.rank,
         coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
         upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
         w.points, w.member_id = public.current_member_id()
  from public.week_winners w join public.members m on m.id = w.member_id
  where public.current_member_id() is not null
    and w.week_start = (select max(week_start) from public.week_winners)
    -- Someone who has since hidden themselves, lapsed or unlinked isn't shown
    -- (H2); a gap such as 1, 3 is fine.
    and m.show_on_leaderboard and m.status = 'active' and public.member_current(m.id)
  order by w.rank, m.id
$$;
revoke all on function public.last_week_winners() from public, anon;
grant execute on function public.last_week_winners() to authenticated;

-- Each week is awarded once and then frozen (H1): a later run, a late
-- opt-in or a visit logged afterwards never changes that week's winners.
create table public.week_awards (
  season_id uuid not null references public.seasons on delete cascade,
  week_start date not null,
  awarded_at timestamptz not null default now(),
  primary key (season_id, week_start)
);
alter table public.week_awards enable row level security;
revoke all on public.week_awards from public, anon, authenticated;
grant select on public.week_awards to service_role;

-- Awards the top-3 bonus for a FINISHED week (server only). The daily cron
-- runs at 11:00 Melbourne, after ahp-sync's nightly run has sent Sunday's
-- visits (M1); visits logged after that never change the week's winners.
-- Everyone who qualifies can win (Nash, 5 Dec: "everyone as long as they
-- qualify"): joined, active, current, at least one public session, opted in
-- to the board or not; a hidden winner is paid but never named to others.
-- Everyone tied at a rank gets that rank's bonus. The week is frozen on its
-- first run. The pre-season (before week 1) is for testing and pays nothing.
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
  if p_week_start < v_season.starts_on then
    return jsonb_build_object('result', 'preseason');
  end if;
  if v_today <= public.season_week_end(v_season, p_week_start) then
    return jsonb_build_object('result', 'not_finished');
  end if;
  insert into public.week_awards (season_id, week_start) values (v_season.id, p_week_start) on conflict do nothing;
  if not found then return jsonb_build_object('result', 'already'); end if;
  for r in
    select s.member_id, s.sessions,
           rank() over (order by s.sessions desc, s.mission_points desc, s.reached asc nulls last)::int as place
    from public.week_standings(v_season, p_week_start) s
    where s.sessions > 0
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

-- Staff standings (server only). rank counts everyone; prize_rank is the
-- place among everyone who qualifies for prizes (opted in or not, at least one
-- public session; Nash: "everyone as long as they qualify"), null at 0.
-- opted_in lets the dashboard grey out members hidden from the board.
create or replace function public.admin_week_standings(p_week_start date)
returns table (rank int, prize_rank int, member_number text, display_name text, sessions int, opted_in boolean)
language sql stable security definer set search_path = ''
as $$
  with s as (
    select * from public.week_standings((select x from public.seasons x where p_week_start between coalesce(x.opens_on, x.starts_on) and x.ends_on
                                         order by x.starts_on limit 1), p_week_start)
  ),
  shown as (
    select member_id, (rank() over (order by sessions desc, mission_points desc, reached asc nulls last))::int as place
    from s where sessions > 0
  )
  select (rank() over (order by s.sessions desc, s.mission_points desc, s.reached asc nulls last))::int, shown.place,
         m.clubfit_member_id, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
         s.sessions, s.opted_in
  from s join public.members m on m.id = s.member_id left join shown on shown.member_id = s.member_id
  order by 1, 4
$$;
revoke all on function public.admin_week_standings(date) from public, anon, authenticated;
grant execute on function public.admin_week_standings(date) to service_role;

create or replace function public.admin_season_standings()
returns table (rank int, prize_rank int, member_number text, display_name text, sessions int, opted_in boolean)
language sql stable security definer set search_path = ''
as $$
  -- The latest season that has opened, so staff still see it after it ends.
  with s as (
    select * from public.season_standings((select x from public.seasons x where coalesce(x.opens_on, x.starts_on) <= public.gym_today()
                                           order by x.starts_on desc limit 1))
  ),
  shown as (
    select member_id, (rank() over (order by sessions desc, mission_points desc, reached asc nulls last))::int as place
    from s where sessions > 0
  )
  select (rank() over (order by s.sessions desc, s.mission_points desc, s.reached asc nulls last))::int, shown.place,
         m.clubfit_member_id, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
         s.sessions, s.opted_in
  from s join public.members m on m.id = s.member_id left join shown on shown.member_id = s.member_id
  order by 1, 4
$$;
revoke all on function public.admin_season_standings() from public, anon, authenticated;
grant execute on function public.admin_season_standings() to service_role;

-- The duffle bags (M3): the season's top 5 among everyone who qualifies
-- (opted in or not, from week 1), snapshotted once the season has ended, so
-- someone who lapses afterwards stays on the list.
-- Run by the same daily cron; no points (it's a physical prize).
create table public.season_winners (
  season_id uuid not null references public.seasons on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  rank int not null check (rank between 1 and 5),
  sessions int not null,
  awarded_at timestamptz not null default now(),
  primary key (season_id, member_id)
);
alter table public.season_winners enable row level security;
revoke all on public.season_winners from public, anon, authenticated;
grant select on public.season_winners to service_role;

create or replace function public.award_season_prizes()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_season public.seasons := (select x from public.seasons x where x.ends_on < public.gym_today()
                              order by x.ends_on desc limit 1);
  v_rows int;
begin
  if v_season.id is null then return jsonb_build_object('result', 'not_finished'); end if;
  if exists (select 1 from public.season_winners where season_id = v_season.id) then
    return jsonb_build_object('result', 'already');
  end if;
  insert into public.season_winners (season_id, member_id, rank, sessions)
    select v_season.id, member_id, place, sessions from (
      select member_id, sessions, (rank() over (order by sessions desc, mission_points desc, reached asc nulls last))::int as place
      from public.season_standings(v_season) where sessions > 0
    ) ranked where place <= 5;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', 'awarded', 'winners', v_rows);
end $$;
revoke all on function public.award_season_prizes() from public, anon, authenticated;
grant execute on function public.award_season_prizes() to service_role;

-- Staff: the top-3 bonus amounts for the running season.
create or replace function public.admin_set_bonus_points(p_points int[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_season public.seasons := public.running_season(public.gym_today());
begin
  if v_season.id is null then return jsonb_build_object('result', 'no_season'); end if;
  if p_points is null or cardinality(p_points) <> 3 or array_position(p_points, null) is not null
     or not (0 <= all (p_points) and 500 >= all (p_points)) then
    return jsonb_build_object('result', 'invalid');
  end if;
  update public.seasons set bonus_points = p_points where id = v_season.id;
  return jsonb_build_object('result', 'updated', 'points', to_jsonb(p_points));
end $$;
revoke all on function public.admin_set_bonus_points(int[]) from public, anon, authenticated;
grant execute on function public.admin_set_bonus_points(int[]) to service_role;

-- Staff changing the bonus gets a requestId like every other dashboard write.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points'));
