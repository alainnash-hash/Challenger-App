-- The gym goal counts EVERY member's check-ins (Nash, 8 Dec: "count every gym checkin once a day").
-- ahp-sync (Wanda) now sends an aggregate event gym.month_total {month, memberDays, asOf}: member-days so far
-- this month for ALL members, not only those linked to the app. This migration stores the latest count per month
-- and makes the gym goal use it, falling back to the old count of linked members' visits when no count has
-- arrived for that month.
--
-- 1. community_goal_progress: one row per month, the newest count. Aggregate only (no member in it). No grant for
--    anyone, the server role included, and no policy: it is reached only through the functions below.
-- 2. apply_gym_month_totals(p_events): the webhook's receiver (server only). Newest wins by (as_of, event_seq), an
--    older or equal one changes nothing; the count is stored, never added. event_seq is the :2, :3 suffix of a
--    re-send of the same day's event_id (1 when there is none).
-- 3. month_gym_total(month): the one place that says what "the gym's total" is: the stored count when a row exists
--    for that month, else the count of linked members' check-ins. community_goal() (members), admin_community_goal()
--    (staff) and award_community_goal() (the daily settle) all use it. A member's own "yours" is unchanged.

create table public.community_goal_progress (
  month date primary key check (extract(day from month) = 1),
  member_days int not null check (member_days >= 0),
  as_of date not null,
  event_seq int not null default 1 check (event_seq >= 1),
  updated_at timestamptz not null default now(),
  check (extract(year from as_of) = extract(year from month) and extract(month from as_of) = extract(month from month))
);
alter table public.community_goal_progress enable row level security;
revoke all on public.community_goal_progress from public, anon, authenticated, service_role;

-- The receiver. p_events: [{event_id, month, as_of, member_days, seq}], already checked by the route. Answers
-- {applied, duplicate, stale, rejected}: applied = stored as the newest; duplicate = this event_id was seen before;
-- stale = older or equal to what is stored; rejected = not a possible count (the route answers 400).
create or replace function public.apply_gym_month_totals(p_events jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_month date;
  v_asof date;
  v_days int;
  v_seq int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_rejected int := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 100 then
    raise exception 'invalid month totals';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    if e->>'event_id' is null or e->>'month' is null or e->>'as_of' is null or e->>'member_days' is null or e->>'seq' is null then
      raise exception 'invalid month total';
    end if;
    v_month := (e->>'month')::date;
    v_asof := (e->>'as_of')::date;
    v_days := (e->>'member_days')::int;
    v_seq := (e->>'seq')::int;

    -- A count that cannot be right is refused: not the first of a month, a day outside its month, a negative
    -- count, or a day later than tomorrow (a bogus future date would pin the month forever).
    if extract(day from v_month) <> 1
       or extract(year from v_asof) <> extract(year from v_month) or extract(month from v_asof) <> extract(month from v_month)
       or v_days < 0 or v_seq < 1
       or v_asof > public.gym_today() + 1 then
      v_rejected := v_rejected + 1;
      continue;
    end if;

    insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;

    insert into public.community_goal_progress as p (month, member_days, as_of, event_seq)
      values (v_month, v_days, v_asof, v_seq)
      on conflict (month) do update
        set member_days = excluded.member_days, as_of = excluded.as_of, event_seq = excluded.event_seq, updated_at = now()
        where (excluded.as_of, excluded.event_seq) > (p.as_of, p.event_seq);
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
    else
      v_applied := v_applied + 1;
    end if;
  end loop;

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale, 'rejected', v_rejected);
end $$;
revoke all on function public.apply_gym_month_totals(jsonb) from public, anon, authenticated;
grant execute on function public.apply_gym_month_totals(jsonb) to service_role;

-- What the gym's total is for a month. Not callable by anyone: the three goal functions below use it.
create or replace function public.month_gym_total(p_month date)
returns int language sql stable security definer set search_path = ''
as $$
  select coalesce((select g.member_days from public.community_goal_progress g where g.month = p_month),
                  public.month_checkins(p_month, null))
$$;
revoke all on function public.month_gym_total(date) from public, anon, authenticated, service_role;

-- This month's goal for the member's Home: the gym's total (every member) and their own part (unchanged).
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
    'current', public.month_gym_total(v_month), 'yours', public.month_checkins(v_month, v_member));
end $$;
revoke all on function public.community_goal() from public, anon;
grant execute on function public.community_goal() to authenticated;

-- Staff read of a month's goal and the gym's total so far (every member's check-ins when a count has arrived).
create or replace function public.admin_community_goal(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_month date := coalesce(p_month, date_trunc('month', public.gym_today())::date);
  v_goal public.community_goals;
begin
  if extract(day from v_month) <> 1 then return jsonb_build_object('result', 'invalid'); end if;
  select * into v_goal from public.community_goals where month = v_month;
  return jsonb_build_object('result', 'ok', 'month', v_month, 'target', v_goal.target, 'reward', v_goal.reward,
    'min_visits', v_goal.min_visits, 'current', public.month_gym_total(v_month), 'settled', v_goal.awarded_at is not null);
end $$;
revoke all on function public.admin_community_goal(date) from public, anon, authenticated;
grant execute on function public.admin_community_goal(date) to service_role;

-- The daily run: for each finished month not yet settled, if the goal was hit (by the same total), everyone with
-- min_visits or more gets the reward. Settled either way. Server only.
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
