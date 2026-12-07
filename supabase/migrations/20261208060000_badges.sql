-- Badges (Nash, 7 Dec: "badges should be a thing ... if they earn a badge show it in home ... and show what badge
-- they have or about to get in the account main page"). His rules: Early bird = "5 gym visits before 7am";
-- Monthly challenge = "Hitting that month's gym goal"; Community name badge = "Yes, show it".
--
-- A badge is earned once and kept: nothing here ever removes one (staff unlinking a wrongly linked account is the
-- only thing that clears them, because they were earned from another person's data). No points, no rewards.
-- Nothing from physio, coaching or any clinic data is read for any badge.
--
-- 1. attendance_days.early_bird: true when the day's first gym or recovery scan was before 07:00 Melbourne
--    (ahp-sync sends an optional boolean `earlyBird`, no time, for privacy). Stored only on days whose kinds include
--    gym or recovery. apply_attendance_days is recreated from its latest body to store it.
-- 2. member_badges (member, badge, earned_at, seen_at): a member reads their own; nobody writes it directly.
-- 3. The award logic, all server-side and idempotent: first-post, contributor, core-mission, early-bird,
--    summer-survivor and monthly-challenge from the database's own data (badges_refresh_member); the streak badges
--    from the weekly streak the daily run works out exactly as Home does (record_streak_badges). The thresholds are
--    in badge_target(), the "best badge" order in badge_rank().
-- 4. my_badges() (member): earns what is cheap and exact for the caller, then lists all eleven with dates, whether
--    seen, and progress. badge_mark_seen(badge) marks one as seen.
-- 5. community_feed carries each author's (and replier's) one best badge. Others see only that one.
-- 6. unlink_member also clears the member's badges.

-- ---- 1. Early bird on a day ----
alter table public.attendance_days add column early_bird boolean not null default false;

create or replace function public.apply_attendance_days(p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_member uuid;
  v_date date;
  v_kinds text[];
  v_seq bigint;
  v_points int;
  v_early boolean;
  v_current int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_unknown jsonb := '[]'::jsonb;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000 then
    raise exception 'invalid attendance events';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    v_member := null;
    select id into v_member from public.members
      where clubfit_member_id = e->>'member' and status = 'active';
    if v_member is null then
      v_unknown := v_unknown || to_jsonb(coalesce(e->>'event_id', e->>'member'));
      continue;
    end if;

    if e->>'event_id' is not null then
      insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        v_duplicate := v_duplicate + 1;
        continue;
      end if;
    end if;

    v_date := (e->>'date')::date;
    v_kinds := array(select jsonb_array_elements_text(e->'kinds'));
    v_seq := (e->>'seq')::bigint;
    v_points := (e->>'points')::int;
    if v_seq is null or v_seq < 0 or v_points is null or v_points < 0 then
      raise exception 'invalid attendance event';
    end if;
    -- Early bird only on a day with a gym or recovery visit; never from physio, coaching or a logged visit.
    v_early := coalesce((e->>'early_bird')::boolean, false) and v_kinds && array['gym', 'recovery']::text[];

    insert into public.attendance_days as d (member_id, local_date, kinds, seq, early_bird)
    values (v_member, v_date, v_kinds, v_seq, v_early)
    on conflict (member_id, local_date) do update
      set kinds = excluded.kinds, seq = excluded.seq, early_bird = excluded.early_bird, updated_at = now()
      where d.seq < excluded.seq;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
      continue;
    end if;

    select coalesce(sum(amount), 0) into v_current from public.points_ledger
      where member_id = v_member and source_type = 'attendance_day'
        and source_id like v_member::text || ':' || v_date::text || '#%';
    if v_points <> v_current then
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (v_member, v_points - v_current,
              case when v_points > v_current then 'Gym visit' else 'Visit removed' end,
              'attendance_day', v_member::text || ':' || v_date::text || '#' || v_seq::text);
    end if;
    v_applied := v_applied + 1;
  end loop;

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale,
                            'unknown', jsonb_array_length(v_unknown), 'unknown_ids', v_unknown);
end
$$;
revoke all on function public.apply_attendance_days(jsonb) from public, anon, authenticated;
grant execute on function public.apply_attendance_days(jsonb) to service_role;

-- ---- 2. The table ----
create table public.member_badges (
  member_id uuid not null references public.members on delete cascade,
  badge text not null check (badge in ('streak-4', 'streak-8', 'streak-12', 'streak-26', 'streak-52', 'early-bird',
                                       'monthly-challenge', 'core-mission', 'contributor', 'first-post', 'summer-survivor')),
  earned_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (member_id, badge)
);
alter table public.member_badges enable row level security;
revoke all on public.member_badges from public, anon, authenticated, service_role;
create policy "member reads own badges" on public.member_badges
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select on public.member_badges to authenticated;

-- ---- 3. Thresholds, the order, and the grant (none of them callable by anyone) ----
-- Streak badges are the weekly streak reaching N (4, 8, 12, 26, 52 weeks). The rest: one early-bird = a gym or
-- recovery visit day with early_bird; core-mission = weeks with the core check-in target met (not in a row);
-- contributor = visible community posts; first-post = the first one.
create or replace function public.badge_target(p_badge text)
returns int language sql immutable set search_path = ''
as $$
  select case p_badge
    when 'streak-4' then 4 when 'streak-8' then 8 when 'streak-12' then 12 when 'streak-26' then 26 when 'streak-52' then 52
    when 'early-bird' then 5 when 'core-mission' then 8 when 'contributor' then 10 when 'first-post' then 1
  end
$$;
revoke all on function public.badge_target(text) from public, anon, authenticated, service_role;

-- Which badge shows after a name when someone has several: the hardest first.
create or replace function public.badge_rank(p_badge text)
returns int language sql immutable set search_path = ''
as $$
  select case p_badge
    when 'streak-52' then 1 when 'streak-26' then 2 when 'summer-survivor' then 3 when 'streak-12' then 4
    when 'monthly-challenge' then 5 when 'streak-8' then 6 when 'core-mission' then 7 when 'early-bird' then 8
    when 'streak-4' then 9 when 'contributor' then 10 when 'first-post' then 11
  end
$$;
revoke all on function public.badge_rank(text) from public, anon, authenticated, service_role;

create or replace function public.badge_grant(p_member uuid, p_badge text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  insert into public.member_badges (member_id, badge) values (p_member, p_badge) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;
revoke all on function public.badge_grant(uuid, text) from public, anon, authenticated, service_role;

-- The one badge shown after a member's name (null when they have none).
create or replace function public.member_best_badge(p_member uuid)
returns text language sql stable security definer set search_path = ''
as $$ select b.badge from public.member_badges b where b.member_id = p_member order by public.badge_rank(b.badge) limit 1 $$;
revoke all on function public.member_best_badge(uuid) from public, anon, authenticated, service_role;

-- ---- 4. The counts behind the database-side badges (and the progress shown for them) ----
create or replace function public.badge_counts(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := public.gym_today();
  v_month date := date_trunc('month', public.gym_today())::date;
  v_target int := (select s.core_checkins_per_week from public.settings s limit 1);
  v_posts int;
  v_core int;
  v_early int;
  v_season public.seasons;
  v_goal public.community_goals;
begin
  select count(*)::int into v_posts from public.community_posts p where p.member_id = p_member and p.hidden_at is null;
  -- Weeks (Monday to Sunday) with the core target met; a week of holiday mode doesn't count.
  select count(*)::int into v_core from (
    select date_trunc('week', d.local_date)::date as w from public.attendance_days d
      where d.member_id = p_member and cardinality(d.kinds) > 0
      group by 1 having count(*) >= coalesce(v_target, 3)
  ) x where not exists (select 1 from public.holiday_weeks h where h.member_id = p_member and h.week_start = x.w and h.ended_at is null);
  select count(*)::int into v_early from public.attendance_days d
    where d.member_id = p_member and d.early_bird and d.kinds && array['gym', 'recovery']::text[];
  -- The member's latest season that has begun, for the Summer Survivor progress.
  select s.* into v_season from public.seasons s join public.season_members sm on sm.season_id = s.id and sm.member_id = p_member
    where s.starts_on <= v_today order by s.starts_on desc limit 1;
  select * into v_goal from public.community_goals g where g.month = v_month;
  return jsonb_build_object(
    'posts', v_posts, 'coreWeeks', v_core, 'earlyDays', v_early,
    'sessions', case when v_season.id is null then null else public.own_season_sessions(v_season, p_member) end,
    'sessionsTarget', v_season.target_sessions,
    'points', case when v_season.id is null then null else public.own_season_points(v_season, p_member) end,
    'pointsTarget', v_season.target_points,
    'goalOwn', case when v_goal.month is null then null else public.month_checkins(v_month, p_member) end,
    'goalMin', v_goal.min_visits,
    'goalTotal', case when v_goal.month is null then null else public.month_gym_total(v_month) end,
    'goalTarget', v_goal.target);
end $$;
revoke all on function public.badge_counts(uuid) from public, anon, authenticated, service_role;

-- ---- 5. Earn every badge the database itself can tell (idempotent; never removes one) ----
create or replace function public.badges_refresh_member(p_member uuid)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := public.gym_today();
  v_counts jsonb := public.badge_counts(p_member);
  v_added int := 0;
  s public.seasons;
  g public.community_goals;
begin
  if p_member is null then return 0; end if;
  if (v_counts->>'posts')::int >= public.badge_target('first-post') and public.badge_grant(p_member, 'first-post') then v_added := v_added + 1; end if;
  if (v_counts->>'posts')::int >= public.badge_target('contributor') and public.badge_grant(p_member, 'contributor') then v_added := v_added + 1; end if;
  if (v_counts->>'coreWeeks')::int >= public.badge_target('core-mission') and public.badge_grant(p_member, 'core-mission') then v_added := v_added + 1; end if;
  if (v_counts->>'earlyDays')::int >= public.badge_target('early-bird') and public.badge_grant(p_member, 'early-bird') then v_added := v_added + 1; end if;

  -- Summer Survivor: in a season they joined, their own sessions AND points reached its targets.
  for s in select x.* from public.seasons x join public.season_members sm on sm.season_id = x.id and sm.member_id = p_member
           where x.starts_on <= v_today order by x.starts_on desc loop
    if public.own_season_sessions(s, p_member) >= s.target_sessions and public.own_season_points(s, p_member) >= s.target_points then
      if public.badge_grant(p_member, 'summer-survivor') then v_added := v_added + 1; end if;
      exit;
    end if;
  end loop;

  -- Monthly challenge: a FINISHED month whose gym goal was hit (everyone's check-ins reached the target) and in
  -- which the member's own check-ins reached the goal's minimum. A month is settled once its final count has
  -- arrived (as_of the month's last day) or on day 8 of the next month, whichever is first.
  for g in select x.* from public.community_goals x where x.month < date_trunc('month', v_today)::date order by x.month loop
    if (exists (select 1 from public.community_goal_progress p where p.month = g.month and p.as_of = (g.month + interval '1 month')::date - 1)
        or v_today >= (g.month + interval '1 month')::date + 7)
       and public.month_gym_total(g.month) >= g.target
       and public.month_checkins(g.month, p_member) >= g.min_visits then
      if public.badge_grant(p_member, 'monthly-challenge') then v_added := v_added + 1; end if;
      exit;
    end if;
  end loop;
  return v_added;
end $$;
revoke all on function public.badges_refresh_member(uuid) from public, anon, authenticated, service_role;

-- The daily run (server only): every active member, the database-side badges.
create or replace function public.award_badges_daily()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
  v_members int := 0;
  v_added int := 0;
begin
  for v_member in select m.id from public.members m where m.status = 'active' loop
    v_added := v_added + public.badges_refresh_member(v_member);
    v_members := v_members + 1;
  end loop;
  return jsonb_build_object('result', 'ok', 'members', v_members, 'added', v_added);
end $$;
revoke all on function public.award_badges_daily() from public, anon, authenticated;
grant execute on function public.award_badges_daily() to service_role;

-- The streak badges. The daily run works out each member's weekly streak exactly as Home does and sends only
-- those at or past the first one: p_rows [{"member": uuid, "streak": int}]. Earned once; a later broken streak
-- doesn't take it away. Server only.
create or replace function public.record_streak_badges(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_member uuid;
  v_streak int;
  v_added int := 0;
  n int;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'invalid streak rows';
  end if;
  for e in select value from jsonb_array_elements(p_rows) loop
    v_streak := (e->>'streak')::int;
    if v_streak is null or v_streak < 0 then raise exception 'invalid streak row'; end if;
    select m.id into v_member from public.members m where m.id = (e->>'member')::uuid and m.status = 'active';
    if v_member is null then continue; end if;
    foreach n in array array[4, 8, 12, 26, 52] loop
      if v_streak >= n and public.badge_grant(v_member, 'streak-' || n::text) then v_added := v_added + 1; end if;
    end loop;
  end loop;
  return jsonb_build_object('result', 'recorded', 'added', v_added);
end $$;
revoke all on function public.record_streak_badges(jsonb) from public, anon, authenticated;
grant execute on function public.record_streak_badges(jsonb) to service_role;

-- ---- 6. What the member sees ----
-- All eleven badges in a fixed order: id, earned, the day it was earned (gym time), seen (an earned badge they
-- have not looked at yet is not seen; one not earned counts as seen), and progress for the ones still being worked
-- toward: {current, target, remaining, unit, also?}. The streak badges' progress is the member's weekly streak,
-- which the app adds from the same number Home shows (null here). `best` is the one badge that shows after their
-- name; `newest` is the newest earned badge they have not seen. Earns what is cheap and exact for the caller first.
create or replace function public.my_badges()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_ids text[] := array['streak-4', 'streak-8', 'streak-12', 'streak-26', 'streak-52', 'early-bird', 'monthly-challenge',
                        'core-mission', 'contributor', 'first-post', 'summer-survivor'];
  v_zone text := (select s.timezone from public.settings s limit 1);
  v_counts jsonb;
  v_id text;
  v_row public.member_badges;
  v_progress jsonb;
  v_cur int;
  v_target int;
  v_out jsonb := '[]'::jsonb;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  perform public.badges_refresh_member(v_member);
  v_counts := public.badge_counts(v_member);
  foreach v_id in array v_ids loop
    select * into v_row from public.member_badges b where b.member_id = v_member and b.badge = v_id;
    v_progress := null;
    if v_row.badge is null then
      v_cur := null;
      v_target := public.badge_target(v_id);
      if v_id = 'early-bird' then v_cur := (v_counts->>'earlyDays')::int; v_progress := jsonb_build_object('unit', 'visits');
      elsif v_id = 'core-mission' then v_cur := (v_counts->>'coreWeeks')::int; v_progress := jsonb_build_object('unit', 'weeks');
      elsif v_id in ('contributor', 'first-post') then v_cur := (v_counts->>'posts')::int; v_progress := jsonb_build_object('unit', 'posts');
      elsif v_id = 'summer-survivor' and v_counts->>'sessionsTarget' is not null then
        v_cur := (v_counts->>'sessions')::int; v_target := (v_counts->>'sessionsTarget')::int; v_progress := jsonb_build_object('unit', 'sessions',
          'also', jsonb_build_object('current', least((v_counts->>'points')::int, (v_counts->>'pointsTarget')::int), 'target', (v_counts->>'pointsTarget')::int,
                                     'remaining', greatest((v_counts->>'pointsTarget')::int - (v_counts->>'points')::int, 0), 'unit', 'points'));
      elsif v_id = 'monthly-challenge' and v_counts->>'goalTarget' is not null then
        v_cur := (v_counts->>'goalOwn')::int; v_target := (v_counts->>'goalMin')::int; v_progress := jsonb_build_object('unit', 'visits',
          'also', jsonb_build_object('current', least((v_counts->>'goalTotal')::int, (v_counts->>'goalTarget')::int), 'target', (v_counts->>'goalTarget')::int,
                                     'remaining', greatest((v_counts->>'goalTarget')::int - (v_counts->>'goalTotal')::int, 0), 'unit', 'visits'));
      end if;
      if v_progress is not null and v_cur is not null and v_target is not null then
        v_progress := v_progress || jsonb_build_object('current', least(v_cur, v_target), 'target', v_target, 'remaining', greatest(v_target - v_cur, 0));
      else
        v_progress := null;
      end if;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', v_id, 'earned', v_row.badge is not null,
      'earnedOn', case when v_row.badge is null then null else (v_row.earned_at at time zone v_zone)::date end,
      'seen', case when v_row.badge is null then true else v_row.seen_at is not null end,
      'progress', v_progress));
  end loop;
  return jsonb_build_object('result', 'ok', 'best', public.member_best_badge(v_member),
    'newest', (select b.badge from public.member_badges b where b.member_id = v_member and b.seen_at is null
               order by b.earned_at desc, public.badge_rank(b.badge) limit 1),
    'badges', v_out);
end $$;
revoke all on function public.my_badges() from public, anon;
grant execute on function public.my_badges() to authenticated;

-- The member has looked at a badge they earned (idempotent). seen | not_earned | invalid | not_linked.
create or replace function public.badge_mark_seen(p_badge text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if p_badge is null or public.badge_rank(p_badge) is null then return jsonb_build_object('result', 'invalid'); end if;
  update public.member_badges set seen_at = coalesce(seen_at, now()) where member_id = v_member and badge = p_badge;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'seen' else 'not_earned' end);
end $$;
revoke all on function public.badge_mark_seen(text) from public, anon;
grant execute on function public.badge_mark_seen(text) to authenticated;

-- ---- 7. The feed carries each author's one best badge (and each replier's) ----
-- Its columns change, so it is dropped and created; everything else is as in 20261206090000.
drop function public.community_feed(int);
create function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean, reply_count int, replies jsonb,
               photo_id uuid, photo_alt text, photo_state text, badge text)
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
                       'badge', public.member_best_badge(rm.id)) order by r.created_at)
                     from (select * from public.community_replies r0 where r0.post_id = p.id and r0.hidden_at is null
                           order by r0.created_at desc limit 20) r
                     join public.members rm on rm.id = r.member_id), '[]'::jsonb),
           ph.photo_id, ph.alt, ph.status,
           public.member_best_badge(p.member_id)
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

-- ---- 8. Unlink (as in 20261206090000) also clears the member's badges: they were earned from the
-- days and posts of a link that was wrong. Everything else is unchanged.
create or replace function public.unlink_member(p_member_id uuid, p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_number text;
  v_days int := 0;
  v_points bigint := 0;
  r record;
begin
  if p_member_id is null or p_request_id is null then
    raise exception 'invalid unlink arguments';
  end if;

  select clubfit_member_id into v_number from public.members where id = p_member_id for update;
  if not found then
    return jsonb_build_object('state', 'member_not_found');
  end if;

  for r in
    select split_part(split_part(source_id, ':', 2), '#', 1) as day, sum(amount) as total
    from public.points_ledger
    where member_id = p_member_id and source_type = 'attendance_day'
    group by 1
    having sum(amount) <> 0
  loop
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (p_member_id, -r.total, 'Membership unlinked', 'attendance_day',
            p_member_id::text || ':' || r.day || '#unlink-' || p_request_id::text)
    on conflict (source_type, source_id) do nothing;
    v_points := v_points + r.total;
  end loop;

  -- Workout points, per workout (source <member>:<workout>).
  for r in
    select split_part(source_id, '#', 1) as workout_source, sum(amount) as total
    from public.points_ledger
    where member_id = p_member_id and source_type = 'workout'
    group by 1
    having sum(amount) <> 0
  loop
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (p_member_id, -r.total, 'Membership unlinked', 'workout', r.workout_source || '#unlink-' || p_request_id::text)
    on conflict (source_type, source_id) do nothing;
    v_points := v_points + r.total;
  end loop;

  delete from public.workout_assignments where member_id = p_member_id;
  delete from public.community_photos where member_id = p_member_id;
  delete from public.member_badges where member_id = p_member_id;
  delete from public.attendance_days where member_id = p_member_id;
  get diagnostics v_days = row_count;

  update public.members set
    clubfit_member_id = null,
    status = 'pending_link',
    first_name = null,
    membership_type = null,
    entitlements = '{}'::jsonb,
    entitlements_updated_at = null,
    linked_at = null,
    backfilled_at = null,
    claim_token = null,
    claimed_at = null,
    link_issue = null,
    link_checked_at = now()
  where id = p_member_id;

  return jsonb_build_object('state', 'unlinked', 'previous_member_number', v_number,
                            'days_removed', v_days, 'points_reversed', v_points);
end
$$;
revoke all on function public.unlink_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.unlink_member(uuid, uuid) to service_role;
