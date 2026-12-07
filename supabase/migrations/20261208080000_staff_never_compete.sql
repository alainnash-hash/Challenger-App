-- Staff "use app, never compete" (Nash, 8 Dec, via Jimmy): "staff and admin and the directors logging in can you
-- double check that rewards dont mistake them as members". Staff, directors and the owner can sign in, see every
-- screen and keep their own points, streaks and badges; they never rank on the weekly or season boards and never
-- take a weekly bonus, a season prize, the singlet or the gym-goal reward. This replaces the 3 Dec "STAFF ACCESS gets
-- Rewards" decision for competing only. No existing points, sizes or rewards rows are changed.
--
-- Who doesn't compete: ClubFit's plan class "staff" (entitlements.member_class, kept fresh by membership.changed;
-- the directors are on STAFF ACCESS plans), plus anyone on the not-competing list, kept by ClubFit member number so
-- it holds before they link. Seeded with the owner's number (Jimmy for Nash, 8 Dec: a customer plan, not linked yet).
-- The gym goal's total already leaves staff out (the sync's count).

-- ---- 1. The list and the rule ----
create table public.non_competitors (
  member_number text primary key check (member_number ~ '^[A-Z0-9-]{1,32}$'),
  reason text not null check (reason in ('owner', 'director', 'staff', 'test')),
  set_by text not null check (char_length(set_by) between 1 and 100),
  set_at timestamptz not null default now()
);
alter table public.non_competitors enable row level security;
revoke all on public.non_competitors from public, anon, authenticated;
grant select on public.non_competitors to service_role;

insert into public.non_competitors (member_number, reason, set_by) values ('ASSE1882', 'owner', 'Jimmy for Nash, 8 Dec');

-- False for a staff-plan member or a listed number. Internal: called by the ranking and award functions.
create or replace function public.member_competes(p_member uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (
    select 1 from public.members m
    where m.id = p_member
      and (coalesce(m.entitlements->>'member_class', '') = 'staff'
           or exists (select 1 from public.non_competitors c where c.member_number = upper(m.clubfit_member_id)))
  )
$$;
revoke all on function public.member_competes(uuid) from public, anon, authenticated, service_role;

-- For the member's own screens (the board says "Staff don't rank" in place of "Show me on the board").
create or replace function public.i_compete() returns boolean
language sql stable security definer set search_path = ''
as $$ select public.current_member_id() is not null and public.member_competes(public.current_member_id()) $$;
revoke all on function public.i_compete() from public, anon;
grant execute on function public.i_compete() to authenticated;

-- ---- 2. Staff take a number off the competition, or put it back (through the audited admin route) ----
--   {result: not_competing | competes | staff_plan}. staff_plan: the member is on a staff plan, which always wins.
create or replace function public.admin_set_competes(p_member_number text, p_competes boolean, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_number text := upper(btrim(coalesce(p_member_number, '')));
begin
  if v_number !~ '^[A-Z0-9-]{1,32}$' or p_competes is null or char_length(coalesce(p_staff, '')) not between 1 and 80 then
    raise exception 'invalid competes request';
  end if;
  if not p_competes then
    insert into public.non_competitors (member_number, reason, set_by) values (v_number, 'staff', 'staff: ' || p_staff)
      on conflict (member_number) do nothing;
    return jsonb_build_object('result', 'not_competing');
  end if;
  delete from public.non_competitors where member_number = v_number;
  if exists (select 1 from public.members m where upper(m.clubfit_member_id) = v_number
             and coalesce(m.entitlements->>'member_class', '') = 'staff') then
    return jsonb_build_object('result', 'staff_plan');
  end if;
  return jsonb_build_object('result', 'competes');
end $$;
revoke all on function public.admin_set_competes(text, boolean, text) from public, anon, authenticated;
grant execute on function public.admin_set_competes(text, boolean, text) to service_role;

alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove',
                    'competes_set'));

-- ---- 3. Every ranking and award reads one population: range_standings' players ----
-- Recreated from its latest body (Evan's season, 20261206020000) with one line added. week_standings and
-- season_standings read it, so the boards (leaderboard_week, leaderboard_season), the weekly bonus
-- (award_week_bonus), the season prizes (award_season_prizes) and the staff standings all leave staff out.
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

-- ---- 4. The singlet: recreated from its latest body (singlet pre-order, 20261208040000) with the staff answer ----
--   Answers: saved | locked | invalid | not_joined | not_current | not_running | not_linked | staff.
create or replace function public.set_singlet_size(p_size text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons := public.running_season(public.gym_today());
  v_has text;
  v_found boolean;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  -- A last-day finisher's Sunday visit syncs on Monday: the season that just
  -- ended still takes sizes for 14 days (review L7).
  if v_season.id is null then
    select * into v_season from public.seasons x
      where x.ends_on < v_today and x.ends_on >= v_today - 14 order by x.ends_on desc limit 1;
  end if;
  if v_season.id is null then return jsonb_build_object('result', 'not_running'); end if;
  if p_size is null or p_size not in ('mens-xs', 'mens-s', 'mens-m', 'mens-l', 'mens-xl', 'mens-2xl', 'mens-3xl',
                                      'womens-xs', 'womens-s', 'womens-m', 'womens-l', 'womens-xl', 'womens-2xl') then
    return jsonb_build_object('result', 'invalid');
  end if;
  select sm.singlet_size, true into v_has, v_found from public.season_members sm
    where sm.season_id = v_season.id and sm.member_id = v_member;
  if v_found is not true then return jsonb_build_object('result', 'not_joined'); end if;
  -- Staff use the app but never win the singlet (Nash, 8 Dec: "use app, never compete").
  if not public.member_competes(v_member) then return jsonb_build_object('result', 'staff'); end if;
  -- A lapsed membership gets no pre-order, but a member who earned the singlet keeps their right to give a size.
  if not public.member_current(v_member)
     and (public.own_season_sessions(v_season, v_member) < v_season.target_sessions
          or public.own_season_points(v_season, v_member) < coalesce(v_season.target_points, 0)) then
    return jsonb_build_object('result', 'not_current');
  end if;
  -- The cut-off is the last day to change; after it only a first pick (no size yet) goes through.
  if v_season.singlet_order_cutoff is not null and v_today > v_season.singlet_order_cutoff and v_has is not null then
    return jsonb_build_object('result', 'locked');
  end if;
  update public.season_members set singlet_size = p_size where season_id = v_season.id and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'saved' else 'not_joined' end);
end $$;
revoke all on function public.set_singlet_size(text) from public, anon;
grant execute on function public.set_singlet_size(text) to authenticated;

-- ---- 5. The gym-goal reward: recreated from its latest body (gym month total, 20261208050000), staff left out ----
create or replace function public.award_community_goal()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  g public.community_goals;
  v_this date := date_trunc('month', public.gym_today())::date;
  v_settled int := 0;
  v_winners int := 0;
  v_rows int;
begin
  for g in select * from public.community_goals where month < v_this and awarded_at is null order by month for update loop
    if public.month_gym_total(g.month) >= g.target then
      insert into public.member_rewards (member_id, kind, ref, reward)
        select m.id, 'goal', to_char(g.month, 'YYYY-MM'), g.reward from public.members m
        where m.status = 'active' and public.month_checkins(g.month, m.id) >= g.min_visits
          and public.member_competes(m.id)
        on conflict (member_id, kind, ref) do nothing;
      get diagnostics v_rows = row_count;
      v_winners := v_winners + v_rows;
    end if;
    update public.community_goals set awarded_at = now() where month = g.month;
    v_settled := v_settled + 1;
  end loop;
  return jsonb_build_object('result', 'settled', 'months', v_settled, 'winners', v_winners);
end $$;
revoke all on function public.award_community_goal() from public, anon, authenticated;
grant execute on function public.award_community_goal() to service_role;

-- ---- 6. The "Coach" label in Community (Nash, 8 Dec: "just add coach") ----
-- Anyone who doesn't compete (the same rule) shows as a coach on their posts and replies. Recreated from its latest
-- body (profile photo + display name, 20261208070000) with one more field per person: coach.
drop function public.community_feed(int);
create function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean, reply_count int, replies jsonb,
               photo_id uuid, photo_alt text, photo_state text, badge text, avatar uuid, coach boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then return; end if;
  return query
    select p.id,
           coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           p.created_at, p.body, sm.title,
           (select count(*)::int from public.high_fives h where h.post_id = p.id),
           p.member_id = v_member,
           exists (select 1 from public.high_fives h where h.post_id = p.id and h.member_id = v_member),
           (select count(*)::int from public.community_replies r where r.post_id = p.id and r.hidden_at is null),
           coalesce((select jsonb_agg(jsonb_build_object(
                       'id', r.id,
                       'name', coalesce(nullif(btrim(rm.nickname), ''), nullif(btrim(rm.first_name), ''), 'Member'),
                       'initial', upper(left(coalesce(nullif(btrim(rm.nickname), ''), nullif(btrim(rm.first_name), ''), 'M'), 1)),
                       'posted_at', r.created_at,
                       'body', r.body,
                       'mine', r.member_id = v_member,
                       'badge', public.member_best_badge(rm.id),
                       'avatar', (select pp.photo_id from public.profile_photos pp where pp.member_id = rm.id),
                       'coach', not public.member_competes(rm.id)) order by r.created_at)
                     from (select * from public.community_replies r0 where r0.post_id = p.id and r0.hidden_at is null
                           order by r0.created_at desc limit 20) r
                     join public.members rm on rm.id = r.member_id), '[]'::jsonb),
           ph.photo_id, ph.alt, ph.status,
           public.member_best_badge(p.member_id),
           (select pp.photo_id from public.profile_photos pp where pp.member_id = p.member_id),
           not public.member_competes(p.member_id)
    from public.community_posts p
    join public.members m on m.id = p.member_id
    left join public.season_missions sm on sm.id = p.mission_id
    left join public.community_photos ph on ph.post_id = p.id and (ph.status = 'live' or ph.member_id = v_member)
    where p.hidden_at is null
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;
revoke all on function public.community_feed(int) from public, anon;
grant execute on function public.community_feed(int) to authenticated;
