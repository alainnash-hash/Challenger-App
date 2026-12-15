-- Bring a friend, and the comeback bonus (Nash, 15 Dec).
--
-- Referrals: "dont say what they win just ask evan or let evan know you reffered someone input the name in the app.
-- then they payout once the reffered person actual signs up. but the points still they get it. at least bringing
-- someone to the gym." Points: "+100 each, no limit".
--   * The member adds a friend's name in the app (nothing is sent to the friend; no email or phone is asked for).
--   * Staff tick "came in" when the friend trains: the member gets the referral points (+100), as often as they bring
--     someone. Public points (bringing someone to the gym is effort anyone can make).
--   * Staff record "joined" with the friend's new member number when they sign up: one referrer per new member.
--     The payout is handed over by staff and ticked "given"; the app never says what it is.
--   * Staff can dismiss a mistaken or duplicate name (its points come back off). No role deletes anything.
-- Comeback: "14+ days away, +30". The first visit after 14 or more days away pays +30, from 15 Dec. Days in a holiday
-- week don't count as away. Physio-only days are neither a visit nor a gap-breaker here (they stay private).

-- ---- Settings ----
alter table public.settings
  add column referral_points int not null default 100 check (referral_points between 0 and 1000),
  add column comeback_points int not null default 30 check (comeback_points between 0 and 500),
  add column comeback_days int not null default 14 check (comeback_days between 1 and 90);

-- ---- Referrals ----
create table public.referrals (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  friend_name text not null check (char_length(friend_name) between 1 and 60 and friend_name = btrim(friend_name)),
  created_at timestamptz not null default now(),
  came_in_at timestamptz,
  came_in_by text check (came_in_by is null or char_length(came_in_by) between 1 and 80),
  points int check (points is null or points between 0 and 1000),
  joined_member_number text check (joined_member_number is null or joined_member_number ~ '^[A-Z0-9-]{1,32}$'),
  joined_at timestamptz,
  joined_by text check (joined_by is null or char_length(joined_by) between 1 and 80),
  payout_given_at timestamptz,
  payout_given_by text check (payout_given_by is null or char_length(payout_given_by) between 1 and 80),
  dismissed_at timestamptz,
  dismissed_by text check (dismissed_by is null or char_length(dismissed_by) between 1 and 80),
  check ((joined_member_number is null) = (joined_at is null)),
  check (payout_given_at is null or joined_at is not null)
);
create index referrals_member on public.referrals (member_id, created_at desc);
-- One referrer per new member: a friend who joined pays out once, whoever else named them.
create unique index referrals_one_per_new_member on public.referrals (joined_member_number) where joined_member_number is not null;
alter table public.referrals enable row level security;
revoke all on public.referrals from public, anon, authenticated;
grant select on public.referrals to service_role;

-- The referral's points, worked out again after every staff step, so the ledger always holds exactly what it earns:
-- its points once it came in, nothing once dismissed. Append-only: a change is a new row for the difference.
create or replace function public.settle_referral(p_referral uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.referrals;
  v_earned int;
  v_current int;
  v_rows int;
begin
  select * into r from public.referrals where id = p_referral;
  if r.id is null then return; end if;
  v_earned := case when r.came_in_at is not null and r.dismissed_at is null then coalesce(r.points, 0) else 0 end;
  select coalesce(sum(amount), 0), count(*) into v_current, v_rows from public.points_ledger
    where member_id = r.member_id and source_type = 'referral' and source_id like r.id::text || '#%';
  if v_earned <> v_current then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (r.member_id, v_earned - v_current, case when v_earned > v_current then 'Brought a friend' else 'Friend visit removed' end,
              'referral', r.id::text || '#' || (v_rows + 1)::text);
  end if;
end $$;
revoke all on function public.settle_referral(uuid) from public, anon, authenticated;

-- The member names a friend. {result: referred | not_linked | invalid | limit}. At most 10 names waiting to come in.
create or replace function public.refer_friend(p_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if char_length(v_name) not between 1 and 60 or v_name !~ '^[[:alpha:]][[:alpha:] .''-]*$' then
    return jsonb_build_object('result', 'invalid');
  end if;
  perform 1 from public.members where id = v_member for update;
  if (select count(*) from public.referrals where member_id = v_member and came_in_at is null and dismissed_at is null) >= 10 then
    return jsonb_build_object('result', 'limit');
  end if;
  insert into public.referrals (member_id, friend_name) values (v_member, v_name);
  return jsonb_build_object('result', 'referred');
end $$;
revoke all on function public.refer_friend(text) from public, anon;
grant execute on function public.refer_friend(text) to authenticated;

-- The member's own list, newest first: the name, the day, and how far it got. Never the payout.
create or replace function public.my_referrals()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'name', r.friend_name,
    'addedOn', (r.created_at at time zone coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne'))::date,
    'state', case when r.joined_at is not null then 'joined' when r.came_in_at is not null then 'came_in' else 'named' end,
    'points', case when r.came_in_at is not null then coalesce(r.points, 0) else null end
  ) order by r.created_at desc), '[]'::jsonb)
  from (select * from public.referrals where member_id = public.current_member_id() and dismissed_at is null
        order by created_at desc limit 50) r
$$;
revoke all on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

-- Staff list (server key): ?state=open (not dismissed, payout not given) | all. Member numbers, never emails.
create or replace function public.admin_referrals(p_state text, p_limit int)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'memberNumber', m.clubfit_member_id, 'friendName', r.friend_name, 'createdAt', r.created_at,
    'cameInAt', r.came_in_at, 'cameInBy', r.came_in_by, 'points', r.points,
    'joinedMemberNumber', r.joined_member_number, 'joinedAt', r.joined_at, 'joinedBy', r.joined_by,
    'payoutGivenAt', r.payout_given_at, 'payoutGivenBy', r.payout_given_by,
    'dismissedAt', r.dismissed_at, 'dismissedBy', r.dismissed_by
  ) order by r.created_at desc), '[]'::jsonb)
  from (select * from public.referrals x
        where p_state = 'all' or (x.dismissed_at is null and x.payout_given_at is null)
        order by x.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)) r
  join public.members m on m.id = r.member_id
$$;
revoke all on function public.admin_referrals(text, int) from public, anon, authenticated;
grant execute on function public.admin_referrals(text, int) to service_role;

-- One staff step (server key). {result: done | already | not_found | invalid | taken | not_joined | dismissed}
--   came_in        the friend trained: pays the member the referral points (once per referral).
--   undo_came_in   a mistake: takes them back (not once the friend has joined).
--   joined         the friend signed up, with their new member number (also counts as came in). taken: that number
--                  is already credited to another referral.
--   payout_given   staff handed the payout over (only after joined).
--   dismiss        a mistaken or duplicate name (not once joined): hidden from the member, its points come back off.
create or replace function public.admin_referral_step(p_referral uuid, p_step text, p_member_number text, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  r public.referrals;
  v_staff text := btrim(coalesce(p_staff, ''));
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_points int := (select referral_points from public.settings limit 1);
begin
  if p_step is null or p_step not in ('came_in', 'undo_came_in', 'joined', 'payout_given', 'dismiss')
     or char_length(v_staff) not between 1 and 80 then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into r from public.referrals where id = p_referral for update;
  if r.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if r.dismissed_at is not null then return jsonb_build_object('result', 'dismissed'); end if;
  if p_step = 'came_in' then
    if r.came_in_at is not null then return jsonb_build_object('result', 'already'); end if;
    update public.referrals set came_in_at = now(), came_in_by = v_staff, points = coalesce(v_points, 0) where id = r.id;
  elsif p_step = 'undo_came_in' then
    if r.joined_at is not null then return jsonb_build_object('result', 'invalid'); end if;
    if r.came_in_at is null then return jsonb_build_object('result', 'already'); end if;
    update public.referrals set came_in_at = null, came_in_by = null, points = null where id = r.id;
  elsif p_step = 'joined' then
    if v_number !~ '^[A-Z0-9-]{1,32}$' then return jsonb_build_object('result', 'invalid'); end if;
    if r.joined_at is not null then
      return jsonb_build_object('result', case when r.joined_member_number = v_number then 'already' else 'invalid' end);
    end if;
    -- Not the member themself.
    if exists (select 1 from public.members m where m.id = r.member_id and upper(m.clubfit_member_id) = v_number) then
      return jsonb_build_object('result', 'invalid');
    end if;
    if exists (select 1 from public.referrals x where x.joined_member_number = v_number) then
      return jsonb_build_object('result', 'taken');
    end if;
    update public.referrals set joined_member_number = v_number, joined_at = now(), joined_by = v_staff,
      came_in_at = coalesce(came_in_at, now()), came_in_by = coalesce(came_in_by, v_staff),
      points = coalesce(points, coalesce(v_points, 0)) where id = r.id;
  elsif p_step = 'payout_given' then
    if r.joined_at is null then return jsonb_build_object('result', 'not_joined'); end if;
    if r.payout_given_at is not null then return jsonb_build_object('result', 'already'); end if;
    update public.referrals set payout_given_at = now(), payout_given_by = v_staff where id = r.id;
  else
    if r.joined_at is not null then return jsonb_build_object('result', 'invalid'); end if;
    update public.referrals set dismissed_at = now(), dismissed_by = v_staff where id = r.id;
  end if;
  perform public.settle_referral(r.id);
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.admin_referral_step(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_referral_step(uuid, text, text, text) to service_role;

alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove',
                    'competes_set', 'tv_announcement_save', 'tv_announcement_delete', 'recovery_log_remove', 'referral_step'));

-- ---- Comeback bonus ----
-- Settles one day: +comeback_points when it is a visit (gym, recovery room, a logged workout or PT) from 15 Dec and
-- the member's previous visit was at least comeback_days days before, not counting days in their holiday weeks.
-- Worked out again whenever a day changes, so a day that arrives late (filling the gap) takes the bonus back.
create or replace function public.settle_comeback(p_member uuid, p_day date)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_settings public.settings := (select s from public.settings s limit 1);
  v_prefix text := p_member::text || ':' || p_day::text;
  v_prev date;
  v_away int;
  v_earned int := 0;
  v_current int;
  v_rows int;
begin
  if p_member is null or p_day is null then return; end if;
  if v_settings.points_start_date is not null and p_day >= greatest(v_settings.points_start_date, date '2026-12-15')
     and exists (select 1 from public.attendance_days d where d.member_id = p_member and d.local_date = p_day
                 and d.kinds && array['gym', 'recovery', 'logged', 'coaching']) then
    select max(d.local_date) into v_prev from public.attendance_days d
      where d.member_id = p_member and d.local_date < p_day and d.kinds && array['gym', 'recovery', 'logged', 'coaching'];
    if v_prev is not null then
      select count(*) into v_away from generate_series(v_prev + 1, p_day - 1, interval '1 day') g(day)
        where not exists (select 1 from public.holiday_weeks h
                          where h.member_id = p_member and g.day::date between h.week_start and h.week_start + 6);
      if v_away >= v_settings.comeback_days then v_earned := v_settings.comeback_points; end if;
    end if;
  end if;
  select coalesce(sum(amount), 0), count(*) into v_current, v_rows from public.points_ledger
    where member_id = p_member and source_type = 'comeback' and source_id like v_prefix || '#%';
  if v_earned <> v_current then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (p_member, v_earned - v_current, case when v_earned > v_current then 'Welcome back' else 'Welcome back removed' end,
              'comeback', v_prefix || '#' || (v_rows + 1)::text);
  end if;
end $$;
revoke all on function public.settle_comeback(uuid, date) from public, anon, authenticated;

-- A day that changes settles itself and the member's next visit after it (whose gap it may have changed).
create or replace function public.attendance_days_comeback()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := coalesce(new.member_id, old.member_id);
  v_day date := coalesce(new.local_date, old.local_date);
  v_next date;
begin
  -- A member being deleted: nothing to settle (a ledger row would break the delete).
  perform 1 from public.members where id = v_member for update;
  if not found then return null; end if;
  perform public.settle_comeback(v_member, v_day);
  select min(d.local_date) into v_next from public.attendance_days d
    where d.member_id = v_member and d.local_date > v_day and d.kinds && array['gym', 'recovery', 'logged', 'coaching'];
  if v_next is not null then perform public.settle_comeback(v_member, v_next); end if;
  return null;
end $$;
revoke all on function public.attendance_days_comeback() from public, anon, authenticated, service_role;
create trigger attendance_days_comeback after insert or update of kinds or delete on public.attendance_days
  for each row execute function public.attendance_days_comeback();

-- ---- Where these points count ----
-- The comeback counts on the day of the visit (its key holds the day, like a visit). Referral points count on the day
-- staff tick "came in". Both are public: they show on the board.
create or replace function public.ledger_points(p_from date, p_to date, p_public boolean, p_weekly boolean, p_member uuid default null)
returns table (member_id uuid, points int)
language sql stable security definer set search_path = ''
as $$
  with tz as (select coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne') as zone),
  rows as (
    select l.member_id, l.amount, l.source_type,
      substring(l.source_id from ':(coaching|checkup):\d{4}-\d{2}-\d{2}#') as bonus_kind,
      case
        when l.source_type in ('attendance_day', 'comeback') then split_part(split_part(l.source_id, ':', 2), '#', 1)::date
        when l.source_type = 'week_bonus' then split_part(l.source_id, ':', 2)::date
        when l.source_type = 'bonus_mission' and l.created_at >= timestamptz '2026-12-15 00:00:00+11'
             and l.source_id ~ ':(coaching|checkup):\d{4}-\d{2}-\d{2}#' then least(
          (l.created_at at time zone (select zone from tz))::date,
          case when l.source_id like '%:coaching:%'
            then substring(l.source_id from ':coaching:(\d{4}-\d{2}-\d{2})#')::date + 6
            else (date_trunc('month', substring(l.source_id from ':checkup:(\d{4}-\d{2}-\d{2})#')::date) + interval '1 month - 1 day')::date end)
        when l.source_type = 'share_reversed' then coalesce(
          (select (o.created_at at time zone (select zone from tz))::date
             from public.share_claims c
             join public.points_ledger o on o.source_type = 'story_share' and o.source_id = c.member_id::text || ':' || c.week_start::text
            where c.id::text = l.source_id limit 1),
          (l.created_at at time zone (select zone from tz))::date)
        when l.source_type = 'recipe_share_reversed' then coalesce(
          (select (o.created_at at time zone (select zone from tz))::date
             from public.recipe_shares rs
             join public.points_ledger o on o.source_type = 'recipe_share' and o.source_id = rs.member_id::text || ':' || rs.recipe_slug
            where rs.id::text = l.source_id limit 1),
          (l.created_at at time zone (select zone from tz))::date)
        else (l.created_at at time zone (select zone from tz))::date end as day,
      case when l.source_type = 'attendance_day' then split_part(split_part(l.source_id, ':', 2), '#', 1)::date end as visit_day
    from public.points_ledger l
    where (p_member is null or l.member_id = p_member)
      and l.created_at >= (p_from::timestamp at time zone (select zone from tz))
  )
  select r.member_id, sum(r.amount)::int
  from rows r
  where r.day between p_from and p_to
    -- Public: the 1:1 coaching bonus counts; the check-up (and any other bonus) never does. Coach workouts count.
    and (not p_public or r.source_type <> 'bonus_mission' or r.bonus_kind = 'coaching')
    -- Public: a day counts unless its only visit was physio.
    and (not p_public or r.source_type <> 'attendance_day' or exists (
      select 1 from public.attendance_days d where d.member_id = r.member_id and d.local_date = r.visit_day
        and d.kinds && array['gym', 'recovery', 'logged', 'coaching']))
    -- A week's race leaves out the weekly bonuses themselves.
    and (not p_weekly or r.source_type <> 'week_bonus')
  group by r.member_id
$$;
revoke all on function public.ledger_points(date, date, boolean, boolean, uuid) from public, anon, authenticated;
grant execute on function public.ledger_points(date, date, boolean, boolean, uuid) to service_role;
