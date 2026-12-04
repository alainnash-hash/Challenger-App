-- Summer Survivor pre-season (Nash, 4 Dec: "dont wait for monday should be all
-- ready today", choosing "Pre-season from today"). The season opens on
-- opens_on (Fri 4 Dec); Fri 4 to Sun 6 Dec is a short week 0 that uses the
-- week-1 mission; week 1 still starts Mon 7 Dec and the 7 weeks run Mon-Sun
-- to 25 Jan as before. Visits count from opens_on.

alter table public.seasons add column opens_on date;
alter table public.seasons add constraint seasons_opens_before_start check (opens_on is null or opens_on <= starts_on);
update public.seasons set opens_on = '2026-12-04' where slug = 'summer-survivor-2026';

-- The first day anything counts.
create or replace function public.season_opens(p_season public.seasons) returns date
language sql immutable security definer set search_path = ''
as $$ select coalesce(p_season.opens_on, p_season.starts_on) $$;

-- The start of the week holding p_today: the pre-season days are their own
-- short week (it starts on opens_on); otherwise as before.
create or replace function public.season_week_start(p_season public.seasons, p_today date) returns date
language sql immutable security definer set search_path = ''
as $$ select case when p_today < p_season.starts_on then public.season_opens(p_season)
  else p_season.starts_on + 7 * least((p_today - p_season.starts_on) / 7, (p_season.ends_on - p_season.starts_on) / 7 - 1) end $$;

-- The last day of that week: the pre-season ends the day before week 1, and the
-- season's final day belongs to the last week.
create or replace function public.season_week_end(p_season public.seasons, p_today date) returns date
language sql immutable security definer set search_path = ''
as $$ select case when p_today < p_season.starts_on then p_season.starts_on - 1
  when public.season_week_start(p_season, p_today) + 7 >= p_season.ends_on then p_season.ends_on
  else public.season_week_start(p_season, p_today) + 6 end $$;

-- Which mission is this week's: week 1's during the pre-season.
create or replace function public.season_mission_week(p_season public.seasons, p_today date) returns date
language sql immutable security definer set search_path = ''
as $$ select case when p_today < p_season.starts_on then p_season.starts_on else public.season_week_start(p_season, p_today) end $$;

revoke all on function public.season_opens(public.seasons) from public, anon, authenticated;
revoke all on function public.season_week_start(public.seasons, date) from public, anon, authenticated;
revoke all on function public.season_week_end(public.seasons, date) from public, anon, authenticated;
revoke all on function public.season_mission_week(public.seasons, date) from public, anon, authenticated;

-- The member functions, as in 20261204150000, now open from opens_on and
-- using the helpers above. Nothing else changes.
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
  select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id;
  if v_mission.id is null or v_mission.unlocks_on <> public.season_mission_week(v_season, v_today) then
    return jsonb_build_object('result', 'not_this_week');
  end if;
  if v_mission.place <> 'gym' then return jsonb_build_object('result', 'not_gym'); end if;
  insert into public.mission_completions (member_id, mission_id, completed_on) values (v_member, v_mission.id, v_today)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, v_season.mission_points, 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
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
    select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id;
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
        values (v_member, v_season.mission_points, 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
      v_mission_result := 'done';
    end if;
  end if;

  return jsonb_build_object('result', 'posted', 'id', v_post) ||
    case when v_mission_result is null then '{}'::jsonb else jsonb_build_object('mission', v_mission_result) end;
end $$;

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
    if exists (select 1 from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week) then
      return jsonb_build_object('result', 'on');
    end if;
    select count(*) into v_used from public.holiday_weeks where season_id = v_season.id and member_id = v_member;
    if v_used >= v_season.holiday_weeks_max then return jsonb_build_object('result', 'limit'); end if;
    insert into public.holiday_weeks (season_id, member_id, week_start) values (v_season.id, v_member, v_week) on conflict do nothing;
    return jsonb_build_object('result', 'on');
  end if;
  if exists (select 1 from public.away_workouts where member_id = v_member
             and local_date between v_week and public.season_week_end(v_season, v_today)) then
    return jsonb_build_object('result', 'in_use');
  end if;
  delete from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week;
  return jsonb_build_object('result', 'off');
end $$;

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
  if not exists (select 1 from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week) then
    return jsonb_build_object('result', 'holiday_off');
  end if;
  select count(*) into v_count from public.away_workouts
    where member_id = v_member and local_date between v_week and public.season_week_end(v_season, v_today);
  if v_count >= v_season.away_per_week then return jsonb_build_object('result', 'limit'); end if;
  insert into public.away_workouts (member_id, local_date, workout) values (v_member, v_today, p_workout) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'logged' else 'already' end);
end $$;

create or replace function public.survivor_claim_share()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < public.season_opens(v_season) then return jsonb_build_object('result', 'not_running'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  v_week := public.season_week_start(v_season, v_today);
  insert into public.share_claims (member_id, week_start) values (v_member, v_week) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, v_season.share_points, 'Shared to your story', 'story_share', v_member::text || ':' || v_week::text);
  return jsonb_build_object('result', 'claimed');
end $$;

-- create or replace keeps each function's grants; restated so this file stands alone.
revoke all on function public.survivor_mark_gym_mission(uuid) from public, anon;
grant execute on function public.survivor_mark_gym_mission(uuid) to authenticated;
revoke all on function public.community_post(text, uuid) from public, anon;
grant execute on function public.community_post(text, uuid) to authenticated;
revoke all on function public.survivor_set_holiday(boolean) from public, anon;
grant execute on function public.survivor_set_holiday(boolean) to authenticated;
revoke all on function public.survivor_log_away(text) from public, anon;
grant execute on function public.survivor_log_away(text) to authenticated;
revoke all on function public.survivor_claim_share() from public, anon;
grant execute on function public.survivor_claim_share() to authenticated;
