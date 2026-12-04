-- Holiday mode, back to the gym (Nash, 4 Dec, testing on his phone: "there's no
-- way for me to go back to the gym or turn off the holiday mode ... when you're
-- in holiday mode gym workouts and gym missions and challenges shouldn't be
-- available").
--
-- 1. A member can always end holiday mode. With no away workout logged this
--    week it is undone as before (the week isn't used). With one logged, the
--    week stays used (ended_at is set): the away workouts keep counting, and
--    switching off and on can't give extra holiday weeks. Ending it can be
--    undone in the same week.
-- 2. While holiday mode is on: no gym mission and no coach workout (they
--    answer 'on_holiday'). App missions and sharing stay open.
-- 3. Away workouts only while it is on (ended weeks don't take more).

alter table public.holiday_weeks add column ended_at timestamptz;

-- Is the member on holiday today? (A week ended early is not.)
create or replace function public.holiday_on(p_member uuid, p_season public.seasons, p_today date) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_member is null or p_season.id is null or p_today < public.season_opens(p_season) or p_today > p_season.ends_on then
    return false;
  end if;
  return exists (select 1 from public.holiday_weeks where season_id = p_season.id and member_id = p_member
                 and week_start = public.season_week_start(p_season, p_today) and ended_at is null);
end $$;
revoke all on function public.holiday_on(uuid, public.seasons, date) from public, anon, authenticated;

create or replace function public.survivor_set_holiday(p_on boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_used int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_on is null then return jsonb_build_object('result', 'invalid'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < public.season_opens(v_season) then return jsonb_build_object('result', 'not_running'); end if;
  perform 1 from public.season_members where season_id = v_season.id and member_id = v_member for update;
  if not found then return jsonb_build_object('result', 'not_joined'); end if;
  v_week := public.season_week_start(v_season, v_today);
  if p_on then
    -- This week is already a holiday week (on, or ended early): switch it back on.
    update public.holiday_weeks set ended_at = null
      where season_id = v_season.id and member_id = v_member and week_start = v_week;
    if found then return jsonb_build_object('result', 'on'); end if;
    select count(*) into v_used from public.holiday_weeks where season_id = v_season.id and member_id = v_member;
    if v_used >= v_season.holiday_weeks_max then return jsonb_build_object('result', 'limit'); end if;
    insert into public.holiday_weeks (season_id, member_id, week_start) values (v_season.id, v_member, v_week) on conflict do nothing;
    return jsonb_build_object('result', 'on');
  end if;
  if exists (select 1 from public.away_workouts where member_id = v_member
             and local_date between v_week and public.season_week_end(v_season, v_today)) then
    update public.holiday_weeks set ended_at = coalesce(ended_at, now())
      where season_id = v_season.id and member_id = v_member and week_start = v_week;
  else
    delete from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week;
  end if;
  return jsonb_build_object('result', 'off');
end $$;

-- As in 20261204180000, but only while holiday mode is on (not ended).
create or replace function public.survivor_log_away(p_workout text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_count int;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_workout is null or p_workout not in ('run', 'walk', 'swim', 'ride', 'home', 'other') then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < public.season_opens(v_season) then return jsonb_build_object('result', 'not_running'); end if;
  perform 1 from public.season_members where season_id = v_season.id and member_id = v_member for update;
  if not found then return jsonb_build_object('result', 'not_joined'); end if;
  v_week := public.season_week_start(v_season, v_today);
  if not public.holiday_on(v_member, v_season, v_today) then
    return jsonb_build_object('result', 'holiday_off');
  end if;
  select count(*) into v_count from public.away_workouts
    where member_id = v_member and local_date between v_week and public.season_week_end(v_season, v_today);
  if v_count >= v_season.away_per_week then return jsonb_build_object('result', 'limit'); end if;
  insert into public.away_workouts (member_id, local_date, workout) values (v_member, v_today, p_workout) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'logged' else 'already' end);
end $$;

-- As in 20261204210000, refused while on holiday.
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
  if public.holiday_on(v_member, v_season, v_today) then return jsonb_build_object('result', 'on_holiday'); end if;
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

-- As in 20261204210000, refused while on holiday.
create or replace function public.complete_workout(p_workout uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_workout public.workouts;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if public.holiday_on(v_member, public.running_season(v_today), v_today) then return jsonb_build_object('result', 'on_holiday'); end if;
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

-- create or replace keeps grants, but say them again so this file stands alone.
revoke all on function public.survivor_set_holiday(boolean) from public, anon;
grant execute on function public.survivor_set_holiday(boolean) to authenticated;
revoke all on function public.survivor_log_away(text) from public, anon;
grant execute on function public.survivor_log_away(text) to authenticated;
revoke all on function public.survivor_mark_gym_mission(uuid) from public, anon;
grant execute on function public.survivor_mark_gym_mission(uuid) to authenticated;
revoke all on function public.complete_workout(uuid) from public, anon;
grant execute on function public.complete_workout(uuid) to authenticated;
