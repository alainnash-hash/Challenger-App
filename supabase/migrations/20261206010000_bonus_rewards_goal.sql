-- Bonus missions, streak rewards and the community goal (Nash, 4 Dec).
--   * 1:1 coaching: +100 once a week (Mon-Sun) when the member attends one.
--   * Check-up: +50 once a month when the member attends one. PRIVATE: the
--     ledger says only "Bonus mission" and the source key says "checkup"; no
--     member-facing, staff-facing or AI-facing text names the clinic (Jimmy).
--   * Recovery room: already paid per visit (points_recovery); nothing here.
--   * Streak rewards: 4 weeks a smoothie, 8 a free PT session, 12 a gym
--     hoodie. Earned once (recorded by the daily run), shown at reception,
--     marked given by staff.
--   * Community goal: December 2026, 1,000 check-ins together; everyone with
--     4+ visits that month gets a free recovery session (earned when the
--     month ends and the goal was hit; given at reception like the above).
-- Staff routes (list rewards, mark given, set the goal) are Steve's; the
-- functions they need are here.

-- ---- Bonus missions ----
alter table public.settings
  add column bonus_coaching_points int not null default 100 check (bonus_coaching_points between 0 and 1000),
  add column bonus_checkup_points int not null default 50 check (bonus_checkup_points between 0 and 1000);

-- Pays (or takes back) one bonus for one period, so the ledger always holds
-- exactly what the member's visits earn. The ledger is append-only: a change
-- is a new row for the difference, never an edit. Server only.
create or replace function public.reconcile_bonus(p_member uuid, p_key text, p_from date, p_to date, p_kind text, p_points int)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_start date := (select points_start_date from public.settings limit 1);
  v_prefix text := p_member::text || ':' || p_key || ':' || p_from::text;
  v_earned int;
  v_current int;
  v_rows int;
begin
  v_earned := case when exists (
    select 1 from public.attendance_days d
    where d.member_id = p_member and d.local_date between greatest(p_from, coalesce(v_start, p_from)) and p_to and p_kind = any (d.kinds)
  ) then p_points else 0 end;
  select coalesce(sum(amount), 0), count(*) into v_current, v_rows from public.points_ledger
    where member_id = p_member and source_type = 'bonus_mission' and source_id like v_prefix || '#%';
  if v_earned <> v_current then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (p_member, v_earned - v_current, case when v_earned > v_current then 'Bonus mission' else 'Bonus mission removed' end,
              'bonus_mission', v_prefix || '#' || (v_rows + 1)::text);
  end if;
end $$;
revoke all on function public.reconcile_bonus(uuid, text, date, date, text, int) from public, anon, authenticated;

-- Both bonuses for the week and month holding a day. One member at a time.
create or replace function public.reconcile_bonus_missions(p_member uuid, p_date date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_settings public.settings := (select s from public.settings s limit 1);
  v_week date := p_date - (extract(isodow from p_date)::int - 1);
  v_month date := date_trunc('month', p_date)::date;
begin
  if p_member is null or p_date is null then return; end if;
  -- A member being deleted (the delete cascades to their days): nothing to
  -- settle, and writing a ledger row for them would break the delete (Jimmy).
  perform 1 from public.members where id = p_member for update;
  if not found then return; end if;
  perform public.reconcile_bonus(p_member, 'coaching', v_week, v_week + 6, 'coaching', v_settings.bonus_coaching_points);
  perform public.reconcile_bonus(p_member, 'checkup', v_month, (v_month + interval '1 month')::date - 1, 'physio', v_settings.bonus_checkup_points);
end $$;
revoke all on function public.reconcile_bonus_missions(uuid, date) from public, anon, authenticated;

-- Every change to a visit day (sync, revoke, unlink) settles its bonuses.
create or replace function public.attendance_days_bonus() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.reconcile_bonus_missions(old.member_id, old.local_date);
    return old;
  end if;
  perform public.reconcile_bonus_missions(new.member_id, new.local_date);
  return new;
end $$;
revoke all on function public.attendance_days_bonus() from public, anon, authenticated;
create trigger attendance_days_bonus after insert or update of kinds or delete on public.attendance_days
  for each row execute function public.attendance_days_bonus();

-- Days already recorded: settle them once.
do $$
declare r record;
begin
  for r in select distinct member_id, local_date from public.attendance_days where kinds && array['coaching', 'physio'] loop
    perform public.reconcile_bonus_missions(r.member_id, r.local_date);
  end loop;
end $$;

-- ---- Rewards a member has earned (streak milestones, community goal) ----
create table public.streak_milestones (
  weeks int primary key check (weeks between 1 and 104),
  reward text not null check (char_length(reward) between 1 and 60)
);
alter table public.streak_milestones enable row level security;
revoke all on public.streak_milestones from public, anon, authenticated;
create policy "members read streak milestones" on public.streak_milestones for select to authenticated using (true);
grant select on public.streak_milestones to authenticated, service_role;
insert into public.streak_milestones (weeks, reward) values (4, 'Smoothie'), (8, 'Free PT session'), (12, 'Gym hoodie');

create table public.member_rewards (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  kind text not null check (kind in ('streak', 'goal')),
  -- 'streak': the milestone's weeks ("4"); 'goal': the month ("2026-12").
  ref text not null check (char_length(ref) between 1 and 10),
  reward text not null check (char_length(reward) between 1 and 80),
  earned_at timestamptz not null default now(),
  given_at timestamptz,
  given_by text check (given_by is null or char_length(given_by) between 1 and 80),
  unique (member_id, kind, ref)
);
alter table public.member_rewards enable row level security;
revoke all on public.member_rewards from public, anon, authenticated;
create policy "member reads own rewards" on public.member_rewards
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select on public.member_rewards to authenticated;
grant select on public.member_rewards to service_role;

-- The daily run records streak milestones reached (the streak is worked out
-- by the server, the same way as Home). Earned once; a later broken streak
-- doesn't take it away. p_rows: [{"member": uuid, "streak": int}]. Server only.
create or replace function public.record_streak_rewards(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_streak int;
  v_added int := 0;
  v_rows int;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20000 then
    raise exception 'invalid streak rows';
  end if;
  for e in select value from jsonb_array_elements(p_rows) loop
    v_streak := (e->>'streak')::int;
    if v_streak is null or v_streak < 0 then raise exception 'invalid streak row'; end if;
    insert into public.member_rewards (member_id, kind, ref, reward)
      select m.id, 'streak', s.weeks::text, s.reward from public.streak_milestones s
      join public.members m on m.id = (e->>'member')::uuid and m.status = 'active'
      where s.weeks <= v_streak
      on conflict (member_id, kind, ref) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end loop;
  return jsonb_build_object('result', 'recorded', 'added', v_added);
end $$;
revoke all on function public.record_streak_rewards(jsonb) from public, anon, authenticated;
grant execute on function public.record_streak_rewards(jsonb) to service_role;

-- Staff hand a reward over at reception. Once; a repeat says so. Server only.
create or replace function public.admin_reward_given(p_id uuid, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_row public.member_rewards;
begin
  if p_id is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into v_row from public.member_rewards where id = p_id for update;
  if v_row.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if v_row.given_at is not null then return jsonb_build_object('result', 'already', 'given_at', v_row.given_at); end if;
  update public.member_rewards set given_at = now(), given_by = btrim(p_staff) where id = p_id returning * into v_row;
  return jsonb_build_object('result', 'given', 'given_at', v_row.given_at);
end $$;
revoke all on function public.admin_reward_given(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reward_given(uuid, text) to service_role;

-- Staff list (server only): earned rewards with the gym member number; no names, never a clinic word.
create or replace function public.admin_member_rewards(p_state text, p_limit int)
returns table (id uuid, member_number text, kind text, ref text, reward text, earned_at timestamptz, given_at timestamptz, given_by text)
language sql stable security definer set search_path = ''
as $$
  select r.id, m.clubfit_member_id, r.kind, r.ref, r.reward, r.earned_at, r.given_at, r.given_by
  from public.member_rewards r join public.members m on m.id = r.member_id
  where p_state = 'all' or (p_state = 'waiting' and r.given_at is null)
  order by r.earned_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
revoke all on function public.admin_member_rewards(text, int) from public, anon, authenticated;
grant execute on function public.admin_member_rewards(text, int) to service_role;

-- ---- The community goal ----
create table public.community_goals (
  month date primary key check (extract(day from month) = 1),
  target int not null check (target between 1 and 1000000),
  reward text not null check (char_length(reward) between 1 and 80),
  min_visits int not null default 4 check (min_visits between 1 and 31),
  awarded_at timestamptz
);
alter table public.community_goals enable row level security;
revoke all on public.community_goals from public, anon, authenticated;
create policy "members read community goals" on public.community_goals for select to authenticated using (true);
grant select on public.community_goals to authenticated, service_role;
insert into public.community_goals (month, target, reward, min_visits) values (date '2026-12-01', 1000, 'a free recovery session', 4);

-- Check-ins that count: gym, recovery or logged visits (never clinic-only days).
create or replace function public.month_checkins(p_month date, p_member uuid)
returns int language sql stable security definer set search_path = ''
as $$
  select count(*)::int from public.attendance_days d join public.members m on m.id = d.member_id
  where d.local_date between p_month and (p_month + interval '1 month')::date - 1
    and d.kinds && array['gym', 'recovery', 'logged'] and m.status = 'active'
    and (p_member is null or d.member_id = p_member)
$$;
revoke all on function public.month_checkins(date, uuid) from public, anon, authenticated;

-- This month's goal for the member's Home: the gym's total and their own part.
create or replace function public.community_goal()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_month date := date_trunc('month', public.gym_today())::date;
  v_goal public.community_goals;
begin
  if v_member is null then return null; end if;
  select * into v_goal from public.community_goals where month = v_month;
  if v_goal.month is null then return null; end if;
  return jsonb_build_object('month', v_goal.month, 'target', v_goal.target, 'reward', v_goal.reward, 'min_visits', v_goal.min_visits,
    'current', public.month_checkins(v_month, null), 'yours', public.month_checkins(v_month, v_member));
end $$;
revoke all on function public.community_goal() from public, anon;
grant execute on function public.community_goal() to authenticated;

-- The daily run: for each finished month not yet settled, if the goal was hit,
-- everyone with min_visits or more gets the reward. Settled either way. Server only.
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
    if public.month_checkins(g.month, null) >= g.target then
      insert into public.member_rewards (member_id, kind, ref, reward)
        select m.id, 'goal', to_char(g.month, 'YYYY-MM'), g.reward from public.members m
        where m.status = 'active' and public.month_checkins(g.month, m.id) >= g.min_visits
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

-- Staff set a month's goal (server only). Months already settled are frozen.
create or replace function public.admin_set_community_goal(p_month date, p_target int, p_reward text, p_min_visits int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  if p_month is null or extract(day from p_month) <> 1 or p_target is null or p_target not between 1 and 1000000
     or p_reward is null or char_length(btrim(p_reward)) not between 1 and 80 or p_min_visits is null or p_min_visits not between 1 and 31 then
    return jsonb_build_object('result', 'invalid');
  end if;
  if exists (select 1 from public.community_goals where month = p_month and awarded_at is not null) then
    return jsonb_build_object('result', 'settled');
  end if;
  insert into public.community_goals (month, target, reward, min_visits) values (p_month, p_target, btrim(p_reward), p_min_visits)
    on conflict (month) do update set target = excluded.target, reward = excluded.reward, min_visits = excluded.min_visits;
  return jsonb_build_object('result', 'saved');
end $$;
revoke all on function public.admin_set_community_goal(date, int, text, int) from public, anon, authenticated;
grant execute on function public.admin_set_community_goal(date, int, text, int) to service_role;
