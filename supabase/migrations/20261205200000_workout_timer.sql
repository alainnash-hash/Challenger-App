-- Timed away workouts (Nash, 4 Dec: "for home workouts, theres no way to know
-- if they really did. how about like a start workout and timer. it wont count
-- if its just seconds"; minimum chosen: 20 minutes). Design reviewed with Jimmy.
--
-- The server holds the start time, so the phone's clock or closing the app
-- changes nothing. One open start per member; a start older than 4 hours has
-- expired. Finishing at 20 minutes or more logs the away workout for the
-- Melbourne day it finishes on, with the same rules as before (holiday mode on,
-- 3 a week, one a day). Still the honour system: no location, nothing tracked.
-- Crossing midnight: a start at 11:50pm finished at 12:15am counts on the
-- finish day, and every rule is checked again at finish against that day and
-- its week (a new week without holiday mode on answers holiday_off and the
-- start is removed).

create table public.workout_starts (
  member_id uuid primary key references public.members on delete cascade,
  workout text not null check (workout in ('run', 'walk', 'swim', 'ride', 'home', 'other')),
  started_at timestamptz not null default now()
);
alter table public.workout_starts enable row level security;
revoke all on public.workout_starts from public, anon, authenticated;
create policy "member reads own workout start" on public.workout_starts
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select on public.workout_starts to authenticated;
grant select on public.workout_starts to service_role;

-- The away-workout rules, shared by start and finish (server only). Returns
-- null when a workout may be logged today, else the reason.
create or replace function public.away_refusal(p_member uuid, p_season public.seasons, p_today date) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare v_week date;
begin
  if p_season.id is null or p_today < public.season_opens(p_season) then return 'not_running'; end if;
  if not exists (select 1 from public.season_members where season_id = p_season.id and member_id = p_member) then return 'not_joined'; end if;
  if not public.holiday_on(p_member, p_season, p_today) then return 'holiday_off'; end if;
  v_week := public.season_week_start(p_season, p_today);
  if exists (select 1 from public.away_workouts where member_id = p_member and local_date = p_today) then return 'already'; end if;
  if (select count(*) from public.away_workouts
      where member_id = p_member and local_date between v_week and public.season_week_end(p_season, p_today)) >= p_season.away_per_week then
    return 'limit';
  end if;
  return null;
end $$;
revoke all on function public.away_refusal(uuid, public.seasons, date) from public, anon, authenticated;

create or replace function public.survivor_start_workout(p_workout text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_refusal text;
  v_start public.workout_starts;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_workout is null or p_workout not in ('run', 'walk', 'swim', 'ride', 'home', 'other') then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_season := public.running_season(v_today);
  -- One member at a time through here (start, finish, cancel).
  perform 1 from public.members where id = v_member for update;
  v_refusal := public.away_refusal(v_member, v_season, v_today);
  if v_refusal is not null then return jsonb_build_object('result', v_refusal); end if;
  select * into v_start from public.workout_starts where member_id = v_member;
  if v_start.member_id is not null and v_start.started_at > now() - interval '4 hours' then
    return jsonb_build_object('result', 'already_started', 'started_at', v_start.started_at, 'workout', v_start.workout);
  end if;
  insert into public.workout_starts (member_id, workout, started_at) values (v_member, p_workout, now())
    on conflict (member_id) do update set workout = excluded.workout, started_at = excluded.started_at
    returning * into v_start;
  return jsonb_build_object('result', 'started', 'started_at', v_start.started_at, 'workout', v_start.workout);
end $$;

create or replace function public.survivor_finish_workout()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_refusal text;
  v_start public.workout_starts;
  v_minutes int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  perform 1 from public.members where id = v_member for update;
  select * into v_start from public.workout_starts where member_id = v_member;
  if v_start.member_id is null then return jsonb_build_object('result', 'not_started'); end if;
  if v_start.started_at <= now() - interval '4 hours' then
    delete from public.workout_starts where member_id = v_member;
    return jsonb_build_object('result', 'expired');
  end if;
  v_minutes := floor(extract(epoch from (now() - v_start.started_at)) / 60)::int;
  if v_minutes < 20 then
    return jsonb_build_object('result', 'too_short', 'minutes_left', 20 - v_minutes, 'started_at', v_start.started_at);
  end if;
  -- The rules again at finish, for the Melbourne day it finishes on.
  v_season := public.running_season(v_today);
  v_refusal := public.away_refusal(v_member, v_season, v_today);
  delete from public.workout_starts where member_id = v_member;
  if v_refusal is not null then return jsonb_build_object('result', v_refusal); end if;
  insert into public.away_workouts (member_id, local_date, workout) values (v_member, v_today, v_start.workout);
  return jsonb_build_object('result', 'logged', 'minutes', v_minutes);
end $$;

create or replace function public.survivor_cancel_workout()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_member uuid := public.current_member_id();
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.workout_starts where member_id = v_member;
  return jsonb_build_object('result', case when found then 'cancelled' else 'not_started' end);
end $$;

revoke all on function public.survivor_start_workout(text) from public, anon;
grant execute on function public.survivor_start_workout(text) to authenticated;
revoke all on function public.survivor_finish_workout() from public, anon;
grant execute on function public.survivor_finish_workout() to authenticated;
revoke all on function public.survivor_cancel_workout() from public, anon;
grant execute on function public.survivor_cancel_workout() to authenticated;

-- survivor_log_away stays open for now, so the live app keeps working until the
-- timer app is deployed; a follow-up migration then closes it to members
-- (Jimmy's deploy order, 4 Dec).
