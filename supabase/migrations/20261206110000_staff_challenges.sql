-- Staff-ticked challenges in Evan's season (Jimmy's brief, 4 Dec; the season itself is
-- challenger-app-0a's 20261206020000_evan_season.sql). Two of the six challenges are done
-- with staff, not in the app: week 5 "Bring the Fam" (proof 'staff') and week 6 "2027 Game
-- Plan" (proof 'goals'). This adds what staff need to tick them, the +150 sign-up bonus for
-- a guest who joins, the member's three goals, and the list of who is done or waiting.
-- Everything staff do here is a service_role-only function; members cannot call them.

-- 1. admin_requests learns the two new actions. The list keeps EVERY action there is (the
-- 15 of 20261206100000, then these two), so no earlier request can ever be refused.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus'));

-- 2. The member's 2027 Game Plan: three goals, private to the member and to coaches. Nothing
-- in any feed, list or leaderboard ever shows them (staff lists say only whether goals are
-- set). Members read their own row; they write it through survivor_set_game_plan below;
-- coaches read it through admin_game_plan. One row per member per season, editable.
create table public.game_plan_goals (
  member_id uuid not null references public.members on delete cascade,
  season_id uuid not null references public.seasons on delete cascade,
  goals text[] not null check (cardinality(goals) = 3 and array_position(goals, null) is null
    and char_length(goals[1]) between 1 and 140 and char_length(goals[2]) between 1 and 140 and char_length(goals[3]) between 1 and 140),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (member_id, season_id)
);
alter table public.game_plan_goals enable row level security;
revoke all on public.game_plan_goals from public, anon, authenticated;
create policy "member reads own game plan" on public.game_plan_goals
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select on public.game_plan_goals to authenticated;
grant select on public.game_plan_goals to service_role;

-- The member saves their three goals (the running season, a joined and current member, like
-- every Survivor action). Each goal is trimmed and 1 to 140 characters. Saving again replaces them.
create or replace function public.survivor_set_game_plan(p_goals text[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_goals text[];
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < public.season_opens(v_season) then return jsonb_build_object('result', 'not_running'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  if p_goals is null or cardinality(p_goals) <> 3 or array_position(p_goals, null) is not null then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_goals := array(select btrim(g) from unnest(p_goals) with ordinality as t(g, n) order by n);
  if exists (select 1 from unnest(v_goals) g where char_length(g) not between 1 and 140) then
    return jsonb_build_object('result', 'invalid');
  end if;
  insert into public.game_plan_goals (member_id, season_id, goals) values (v_member, v_season.id, v_goals)
    on conflict (member_id, season_id) do update set goals = excluded.goals, updated_at = now();
  return jsonb_build_object('result', 'saved');
end $$;
revoke all on function public.survivor_set_game_plan(text[]) from public, anon;
grant execute on function public.survivor_set_game_plan(text[]) to authenticated;

-- 3. Staff tick a challenge for a member: only a 'staff' or 'goals' challenge of the running
-- season, for an active, current member who has joined it, once the challenge's week has
-- opened (a late tick for an earlier week is fine). It writes the completion and the +points
-- with the SAME ledger key survivor_complete_challenge uses ('season_mission', member:mission),
-- so a member can never be paid twice, however it was done. The tick day is the day the points
-- land (the standings count a ledger row on the day it was written). The audit row keeps the
-- note staff typed. Answers: done | already | not_found | not_challenge | invalid, and
-- not_joined | not_current | not_open.
create or replace function public.admin_challenge_complete(p_mission uuid, p_member_number text, p_staff text, p_note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_staff text := btrim(coalesce(p_staff, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_today date := public.gym_today();
  v_season public.seasons;
  v_mission public.season_missions;
  v_member uuid;
  v_rows int;
begin
  if p_mission is null or char_length(v_number) not between 1 and 32 or char_length(v_staff) not between 1 and 80
     or (v_note is not null and char_length(v_note) > 200) then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into v_mission from public.season_missions where id = p_mission and archived_at is null;
  v_season := public.running_season(v_today);
  if v_mission.id is null or v_season.id is null or v_mission.season_id <> v_season.id then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_mission.place <> 'challenge' or coalesce(v_mission.proof, '') not in ('staff', 'goals') then
    return jsonb_build_object('result', 'not_challenge');
  end if;
  select m.id into v_member from public.members m where m.status = 'active' and upper(btrim(m.clubfit_member_id)) = v_number;
  if v_member is null then return jsonb_build_object('result', 'not_found'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  if v_mission.unlocks_on > v_today then return jsonb_build_object('result', 'not_open'); end if;

  insert into public.mission_completions (member_id, mission_id, completed_on) values (v_member, v_mission.id, v_today)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, public.mission_points(v_mission, v_season), 'Survivor challenge', 'season_mission', v_member::text || ':' || v_mission.id::text);
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (v_staff, 'challenge.complete', 'season_mission', v_mission.id::text,
            jsonb_build_object('memberNumber', v_number, 'week', v_mission.week, 'proof', v_mission.proof, 'note', v_note));
  return jsonb_build_object('result', 'done');
end $$;

-- 4. Bring the Fam's +150: when a guest the member brought has joined the gym, staff record
-- it here (staff confirm the guest's ClubFit join date in the dashboard; this only records it).
-- +150 once per NEW member: the ledger key is ('fam_signup', the guest's member number), so
-- the same guest can never pay out twice, whoever brought them. A guest cannot be the member
-- themself. Recording is open from the week the staff challenge opens (4 Jan) to the season's
-- last day, because points count on the day they are written. Counts as public points (it is
-- not a clinic or bonus-mission source). Answers: done | already | not_found | invalid |
-- closed, and not_joined | not_current for the member who brought the guest.
create or replace function public.admin_fam_signup_bonus(p_member_number text, p_guest_member_number text, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_staff text := btrim(coalesce(p_staff, ''));
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_guest text := upper(btrim(coalesce(p_guest_member_number, '')));
  v_today date := public.gym_today();
  v_season public.seasons;
  v_opens date;
  v_member uuid;
  v_rows int;
begin
  if v_number !~ '^[A-Z0-9-]{1,32}$' or v_guest !~ '^[A-Z0-9-]{1,32}$' or v_number = v_guest or char_length(v_staff) not between 1 and 80 then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_season := public.running_season(v_today);
  select min(m.unlocks_on) into v_opens from public.season_missions m
    where m.season_id = v_season.id and m.place = 'challenge' and m.proof = 'staff' and m.archived_at is null;
  if v_season.id is null or v_opens is null or v_today < v_opens or v_today > v_season.ends_on then
    return jsonb_build_object('result', 'closed');
  end if;
  select m.id into v_member from public.members m where m.status = 'active' and upper(btrim(m.clubfit_member_id)) = v_number;
  if v_member is null then return jsonb_build_object('result', 'not_found'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;

  -- 150: Evan's plan, "+150 more if they join by Sun 17 Jan".
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, 150, 'Bring the Fam sign-up bonus', 'fam_signup', v_guest)
    on conflict (source_type, source_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (v_staff, 'challenge.fam_bonus', 'member', v_member::text, jsonb_build_object('memberNumber', v_number, 'guestMemberNumber', v_guest));
  return jsonb_build_object('result', 'done');
end $$;

-- 5. Coaches read a member's three goals (the one place they can be read besides the member).
-- Answers: ok (with the goals and when they were last saved) | none | not_found.
create or replace function public.admin_game_plan(p_member_number text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_member uuid;
  v_season public.seasons := public.running_season(public.gym_today());
  v_row public.game_plan_goals;
begin
  if char_length(v_number) not between 1 and 32 then return jsonb_build_object('result', 'not_found'); end if;
  select m.id into v_member from public.members m where m.status = 'active' and upper(btrim(m.clubfit_member_id)) = v_number;
  if v_member is null then return jsonb_build_object('result', 'not_found'); end if;
  select * into v_row from public.game_plan_goals where member_id = v_member and season_id = v_season.id;
  if v_row.member_id is null then return jsonb_build_object('result', 'none'); end if;
  return jsonb_build_object('result', 'ok', 'goals', to_jsonb(v_row.goals), 'updated_at', v_row.updated_at);
end $$;

-- 6. Who is done and who is waiting for one challenge week (1 to 6; the current week when
-- p_week is null). Members who joined the season, by gym member number only. For a 'goals'
-- challenge each row also says whether the member has entered their goals (never what they
-- are). p_state: waiting | done | all; at most 200 rows (default 100).
create or replace function public.admin_challenge_week(p_week int, p_state text default 'all', p_limit int default 100)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := public.gym_today();
  v_season public.seasons := public.running_season(public.gym_today());
  v_week int;
  v_mission public.season_missions;
  v_rows jsonb;
  v_joined int;
  v_done int;
begin
  if p_state is null or p_state not in ('waiting', 'done', 'all') then return jsonb_build_object('result', 'invalid'); end if;
  if v_season.id is null then return jsonb_build_object('result', 'not_found'); end if;
  v_week := coalesce(p_week, greatest(1, least(6, (v_today - v_season.starts_on) / 7 + 1)));
  select * into v_mission from public.season_missions
    where season_id = v_season.id and week = v_week and place = 'challenge' and archived_at is null;
  if v_mission.id is null then return jsonb_build_object('result', 'not_found'); end if;

  select count(*)::int, count(c.member_id)::int into v_joined, v_done
    from public.season_members sm join public.members m on m.id = sm.member_id and m.status = 'active' and m.clubfit_member_id is not null
    left join public.mission_completions c on c.member_id = sm.member_id and c.mission_id = v_mission.id
    where sm.season_id = v_season.id;
  select coalesce(jsonb_agg(jsonb_build_object('member_number', x.member_number, 'done', x.done, 'completed_on', x.completed_on, 'goals_set', x.goals_set)
                            order by x.done desc, x.completed_on desc nulls last, x.member_number), '[]'::jsonb) into v_rows
  from (
    select m.clubfit_member_id as member_number, c.member_id is not null as done, c.completed_on,
           case when v_mission.proof = 'goals' then exists (select 1 from public.game_plan_goals g where g.member_id = sm.member_id and g.season_id = v_season.id) end as goals_set
    from public.season_members sm
    join public.members m on m.id = sm.member_id and m.status = 'active' and m.clubfit_member_id is not null
    left join public.mission_completions c on c.member_id = sm.member_id and c.mission_id = v_mission.id
    where sm.season_id = v_season.id
      and (p_state = 'all' or (p_state = 'done' and c.member_id is not null) or (p_state = 'waiting' and c.member_id is null))
    order by (c.member_id is not null) desc, c.completed_on desc nulls last, m.clubfit_member_id
    limit least(greatest(coalesce(p_limit, 100), 1), 200)
  ) x;
  return jsonb_build_object('result', 'ok',
    'mission', jsonb_build_object('id', v_mission.id, 'week', v_mission.week, 'title', v_mission.title, 'proof', v_mission.proof,
                                  'points', public.mission_points(v_mission, v_season), 'unlocks_on', v_mission.unlocks_on),
    'counts', jsonb_build_object('joined', v_joined, 'done', v_done, 'waiting', v_joined - v_done),
    'rows', v_rows);
end $$;

revoke all on function public.admin_challenge_complete(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_challenge_complete(uuid, text, text, text) to service_role;
revoke all on function public.admin_fam_signup_bonus(text, text, text) from public, anon, authenticated;
grant execute on function public.admin_fam_signup_bonus(text, text, text) to service_role;
revoke all on function public.admin_game_plan(text) from public, anon, authenticated;
grant execute on function public.admin_game_plan(text) to service_role;
revoke all on function public.admin_challenge_week(int, text, int) from public, anon, authenticated;
grant execute on function public.admin_challenge_week(int, text, int) to service_role;
