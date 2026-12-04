-- Staff tools for the dashboard's Rewards tab (shapes agreed with Jimmy, 4 Dec;
-- Nash: "we need to have the ability to post missions or add missions and
-- workouts in the dashboard too under rewards"):
--   1. hiding a Community post with a requestId, like linking;
--   2. the missions builder: create, edit and archive season missions, each
--      with its own points;
--   3. coach workouts assigned to members, done on the honour system.
-- Every staff write is a service_role-only function; members only read their
-- own assignments and complete them through complete_workout().

-- 1. admin_requests learns the new actions.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'mission_create', 'mission_update', 'mission_archive', 'workout_create', 'workout_archive'));

-- 2. Missions: per-mission points (falls back to the season's), archiving, and
-- one live mission per week (archived ones don't block a week).
alter table public.season_missions add column points int check (points between 1 and 200);
alter table public.season_missions add column archived_at timestamptz;
alter table public.season_missions drop constraint season_missions_season_id_week_key;
create unique index season_missions_live_week on public.season_missions (season_id, week) where archived_at is null;
-- Members never see archived missions (L2).
alter policy "members read season missions" on public.season_missions using (archived_at is null);

-- Points for a mission: its own, else the season's.
create or replace function public.mission_points(p_mission public.season_missions, p_season public.seasons) returns int
language sql immutable security definer set search_path = ''
as $$ select coalesce(p_mission.points, p_season.mission_points) $$;
revoke all on function public.mission_points(public.season_missions, public.seasons) from public, anon, authenticated;

-- The member functions that award mission points, as in 20261204180000, now
-- skipping archived missions and using mission_points(). Nothing else changes.
create or replace function public.survivor_mark_gym_mission(p_mission uuid)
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
  if v_mission.place <> 'gym' then return jsonb_build_object('result', 'not_gym'); end if;
  insert into public.mission_completions (member_id, mission_id, completed_on) values (v_member, v_mission.id, v_today)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, public.mission_points(v_mission, v_season), 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
  return jsonb_build_object('result', 'done');
end $$;

create or replace function public.community_post(p_body text, p_mission uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_body text := regexp_replace(coalesce(p_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_post uuid;
  v_season public.seasons;
  v_mission public.season_missions;
  v_rows int;
  v_mission_result text;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if char_length(v_body) not between 1 and 500 then return jsonb_build_object('result', 'invalid'); end if;
  if not public.take_rate_limit('community-post:' || v_member::text, 5, 60)
     or not public.take_rate_limit('community-post-day:' || v_member::text, 30, 86400) then
    return jsonb_build_object('result', 'limited');
  end if;

  if p_mission is not null then
    v_season := public.running_season(v_today);
    select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id and archived_at is null for share;
    if v_season.id is null or v_today < public.season_opens(v_season) or v_mission.id is null
       or v_mission.unlocks_on <> public.season_mission_week(v_season, v_today) or v_mission.place <> 'app' then
      v_mission_result := 'not_this_week';
    elsif not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
      v_mission_result := 'not_joined';
    elsif not public.member_current(v_member) then
      v_mission_result := 'not_current';
    end if;
  end if;

  insert into public.community_posts (member_id, mission_id, body)
    values (v_member, case when p_mission is not null and v_mission_result is null then v_mission.id end, v_body)
    returning id into v_post;

  if p_mission is not null and v_mission_result is null then
    insert into public.mission_completions (member_id, mission_id, completed_on, post_id)
      values (v_member, v_mission.id, v_today, v_post) on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_mission_result := 'already';
    else
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
        values (v_member, public.mission_points(v_mission, v_season), 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
      v_mission_result := 'done';
    end if;
  end if;

  return jsonb_build_object('result', 'posted', 'id', v_post) ||
    case when v_mission_result is null then '{}'::jsonb else jsonb_build_object('mission', v_mission_result) end;
end $$;

revoke all on function public.survivor_mark_gym_mission(uuid) from public, anon;
grant execute on function public.survivor_mark_gym_mission(uuid) to authenticated;
revoke all on function public.community_post(text, uuid) from public, anon;
grant execute on function public.community_post(text, uuid) to authenticated;

-- Staff: a mission for a season week. p_week_start must be one of the season's
-- Mondays (starts_on + 7n). 'week_taken' when that week already has a live mission.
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
     or (p_week_start - v_season.starts_on) / 7 >= (v_season.ends_on - v_season.starts_on) / 7 then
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
    place = p_place, points = p_points,
    alt_title = case when btrim(p_title) = v_existing.title and btrim(p_body) = v_existing.body then v_existing.alt_title end,
    alt_body = case when btrim(p_title) = v_existing.title and btrim(p_body) = v_existing.body then v_existing.alt_body end
  where id = p_id;
  return jsonb_build_object('result', 'updated', 'id', p_id);
exception when unique_violation then
  -- Another save took the week at the same moment (L6).
  return jsonb_build_object('result', 'week_taken');
end $$;

create or replace function public.admin_mission_archive(p_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  -- Lock the mission first, so a member completing it right now waits or wins (M2).
  perform 1 from public.season_missions where id = p_id and archived_at is null for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if exists (select 1 from public.mission_completions where mission_id = p_id) then
    return jsonb_build_object('result', 'has_completions');
  end if;
  update public.season_missions set archived_at = now() where id = p_id and archived_at is null;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'archived' else 'not_found' end);
end $$;

revoke all on function public.admin_mission_save(uuid, date, text, text, text, int) from public, anon, authenticated;
grant execute on function public.admin_mission_save(uuid, date, text, text, text, int) to service_role;
revoke all on function public.admin_mission_archive(uuid) from public, anon, authenticated;
grant execute on function public.admin_mission_archive(uuid) to service_role;

-- 3. Coach workouts. A coach's note can touch health, so it is readable only
-- by the members it is assigned to (RLS below), never in feeds or staff lists.
create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  coach_name text not null check (char_length(coach_name) between 1 and 80),
  note text check (note is null or char_length(note) <= 500),
  due_on date not null,
  points int not null check (points between 0 and 300),
  created_by text not null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.workout_exercises (
  workout_id uuid not null references public.workouts on delete cascade,
  position int not null check (position between 1 and 20),
  name text not null check (char_length(name) between 1 and 80),
  detail text check (detail is null or char_length(detail) <= 120),
  primary key (workout_id, position)
);

create table public.workout_assignments (
  workout_id uuid not null references public.workouts on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  completed_at timestamptz,
  primary key (workout_id, member_id)
);
create index workout_assignments_member on public.workout_assignments (member_id);

alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.workout_assignments enable row level security;
revoke all on public.workouts, public.workout_exercises, public.workout_assignments from public, anon, authenticated;

create policy "member reads own assignments" on public.workout_assignments
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads assigned workouts" on public.workouts
  for select to authenticated using (archived_at is null and exists (
    select 1 from public.workout_assignments a where a.workout_id = workouts.id and a.member_id = (select public.current_member_id())));
create policy "member reads assigned exercises" on public.workout_exercises
  for select to authenticated using (exists (
    select 1 from public.workout_assignments a join public.workouts w on w.id = a.workout_id
    where a.workout_id = workout_exercises.workout_id and w.archived_at is null and a.member_id = (select public.current_member_id())));

grant select on public.workout_assignments to authenticated;
-- Members get the note (their own workout) but not which staff member wrote it (L8).
grant select (id, title, coach_name, note, due_on, points, created_at, archived_at) on public.workouts to authenticated;
grant select on public.workout_exercises to authenticated;
grant select on public.workout_assignments to service_role;
-- The server never reads a coach's note (M3): it isn't in the staff grant.
grant select (id, title, coach_name, due_on, points, created_by, created_at, archived_at) on public.workouts to service_role;
grant select on public.workout_exercises to service_role;

-- Staff: create a workout with its exercises and assign it, all at once.
-- Either p_all (every linked, current member) or p_member_numbers, never both
-- (L3). A coach's note can touch health, so it is allowed only for a workout
-- assigned to exactly one named member (H1). Numbers not linked here come back
-- in not_found, linked-but-lapsed ones in not_current (L4).
create or replace function public.admin_workout_create(p_title text, p_coach text, p_note text, p_due date, p_points int,
                                                       p_exercises jsonb, p_member_numbers text[], p_all boolean, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_assigned int;
  v_missing text[];
  v_lapsed text[];
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  e jsonb;
  v_position int := 0;
begin
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80 or p_coach is null or char_length(btrim(p_coach)) not between 1 and 80
     or (v_note is not null and char_length(v_note) > 500) or p_due is null or p_points is null or p_points not between 0 and 300
     or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80
     or jsonb_typeof(p_exercises) is distinct from 'array' or jsonb_array_length(p_exercises) not between 1 and 20
     or coalesce(p_all, false) = (p_member_numbers is not null)
     or (p_member_numbers is not null and (cardinality(p_member_numbers) not between 1 and 1000 or array_position(p_member_numbers, null) is not null)) then
    return jsonb_build_object('result', 'invalid');
  end if;
  if v_note is not null and (coalesce(p_all, false) or (select count(distinct upper(btrim(n))) from unnest(p_member_numbers) n) <> 1) then
    return jsonb_build_object('result', 'note_needs_one_member');
  end if;
  insert into public.workouts (title, coach_name, note, due_on, points, created_by)
    values (btrim(p_title), btrim(p_coach), v_note, p_due, p_points, btrim(p_staff)) returning id into v_id;
  for e in select value from jsonb_array_elements(p_exercises) loop
    v_position := v_position + 1;
    if char_length(btrim(coalesce(e->>'name', ''))) not between 1 and 80 or char_length(coalesce(e->>'detail', '')) > 120 then
      raise exception 'invalid exercise';
    end if;
    insert into public.workout_exercises (workout_id, position, name, detail)
      values (v_id, v_position, btrim(e->>'name'), nullif(btrim(coalesce(e->>'detail', '')), ''));
  end loop;
  insert into public.workout_assignments (workout_id, member_id)
    select v_id, m.id from public.members m
    where m.status = 'active' and m.clubfit_member_id is not null and public.member_current(m.id)
      and (coalesce(p_all, false) or upper(btrim(m.clubfit_member_id)) = any (select upper(btrim(n)) from unnest(p_member_numbers) n))
    on conflict do nothing;
  get diagnostics v_assigned = row_count;
  if v_assigned > 2000 then raise exception 'too many assignments'; end if;
  if p_member_numbers is not null then
    select coalesce(array_agg(distinct upper(btrim(n))), '{}') into v_lapsed from unnest(p_member_numbers) n
      where exists (select 1 from public.members m where m.status = 'active' and upper(btrim(m.clubfit_member_id)) = upper(btrim(n))
                    and not public.member_current(m.id));
    select coalesce(array_agg(distinct upper(btrim(n))), '{}') into v_missing from unnest(p_member_numbers) n
      where not exists (select 1 from public.members m where m.status = 'active' and upper(btrim(m.clubfit_member_id)) = upper(btrim(n)));
  end if;
  -- The audit row never holds the note.
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (btrim(p_staff), 'workout.create', 'workout', v_id::text, jsonb_build_object('assigned', v_assigned, 'title', btrim(p_title)));
  return jsonb_build_object('result', 'created', 'id', v_id, 'assigned', v_assigned,
    'not_found', to_jsonb(coalesce(v_missing, '{}')), 'not_current', to_jsonb(coalesce(v_lapsed, '{}')));
end $$;

create or replace function public.admin_workout_archive(p_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  update public.workouts set archived_at = now() where id = p_id and archived_at is null;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'archived' else 'not_found' end);
end $$;

revoke all on function public.admin_workout_create(text, text, text, date, int, jsonb, text[], boolean, text) from public, anon, authenticated;
grant execute on function public.admin_workout_create(text, text, text, date, int, jsonb, text[], boolean, text) to service_role;
revoke all on function public.admin_workout_archive(uuid) from public, anon, authenticated;
grant execute on function public.admin_workout_archive(uuid) to service_role;

-- Members: mark an assigned workout done (honour system), once; points via the ledger.
create or replace function public.complete_workout(p_workout uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_workout public.workouts;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  select * into v_workout from public.workouts where id = p_workout and archived_at is null;
  if v_workout.id is null then return jsonb_build_object('result', 'not_found'); end if;
  update public.workout_assignments set completed_at = now()
    where workout_id = p_workout and member_id = v_member and completed_at is null;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('result', case when exists (select 1 from public.workout_assignments where workout_id = p_workout and member_id = v_member) then 'already' else 'not_found' end);
  end if;
  if v_workout.points > 0 then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (v_member, v_workout.points, 'Coach workout', 'workout', v_member::text || ':' || p_workout::text);
  end if;
  return jsonb_build_object('result', 'done');
end $$;

revoke all on function public.complete_workout(uuid) from public, anon;
grant execute on function public.complete_workout(uuid) to authenticated;

-- Unlinking (as in 20261203200000) now also removes the member's workout
-- assignments, so no coach's note stays with an account that is no longer
-- theirs, and takes back workout points the way visit points are taken back
-- (H2). It also clears linked_at. Everything else is unchanged.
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
