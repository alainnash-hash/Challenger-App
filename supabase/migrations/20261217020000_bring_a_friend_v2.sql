-- Bring a friend v2 (Nash, 17 Dec: "his friends scans their code on their phone. then we detect that. but that member
-- gets the points once his friends signs up. then we dont need to have this manual since we will know new joins").
-- Design: docs/superpowers/specs/2026-12-17-bring-a-friend-v2-design.md. Replaces the 15 Dec name-only referrals
-- (0 rows used).
--   * Each member has one code. A friend scans it and leaves first and last name, email and mobile, with their OK to
--     be contacted (Nash: "Short form, gym follows up"; "Yes, 60 days max").
--   * The sync pulls new invites, checks them against everyone who was ever a member, makes new friends a GHL lead,
--     and reports when they start a paid trial or a membership (Nash, 18 Dec: "session and 200 for both. as long as
--     the friend pays for the trial").
--   * Joined: +200 to the member ("+200"), public, that day, and the gym's free session is due (Nash, 18 Dec: "Same
--     day as the session"; "As soon as friend Y starts"). Staff tick the session given ("Dashboard list"), or take the
--     points back if the friend cancels and is refunded. The app never says what the gym's reward is.
--   * Invites close the day after their 60th day; last name, email and mobile are erased then, or as soon as the
--     friend joins. The first name stays for the member's list.
--   * Everything is behind settings.referral_card_on, off until the sync and the dashboard are ready.
-- No role deletes anything.

-- ---- Settings ----
alter table public.settings
  drop column referral_points,
  add column referral_join_points int not null default 200 check (referral_join_points between 0 and 1000),
  add column referral_card_on boolean not null default false;

-- ---- v1 goes ----
drop function public.refer_friend(text);
drop function public.my_referrals();
drop function public.admin_referrals(text, int);
drop function public.admin_referral_step(uuid, text, text, text);
drop function public.settle_referral(uuid);
-- 0 rows when this was written (18 Dec). Stop rather than lose a name added since.
do $$ begin
  if exists (select 1 from public.referrals) then
    raise exception 'public.referrals has rows: move them before dropping';
  end if;
end $$;
drop table public.referrals;

-- ---- Codes ----
create table public.referral_codes (
  member_id uuid primary key references public.members on delete cascade,
  code text not null unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  created_at timestamptz not null default now()
);
alter table public.referral_codes enable row level security;
revoke all on public.referral_codes from public, anon, authenticated;
grant select on public.referral_codes to service_role;

-- ---- Invites ----
create table public.referral_invites (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  -- Last name, email and mobile are erased (null) once the friend joins or the invite closes.
  last_name text check (last_name is null or char_length(last_name) between 1 and 40),
  email text check (email is null or (char_length(email) <= 254 and email = lower(email))),
  mobile text check (mobile is null or mobile ~ '^\+614\d{8}$'),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days',
  state text not null default 'new'
    check (state in ('new', 'not_new', 'lead_created', 'joined', 'cancelled', 'closed')),
  state_at timestamptz not null default now(),
  joined_member_number text check (joined_member_number is null or joined_member_number ~ '^[A-Z0-9-]{1,32}$'),
  joined_on date,
  points int check (points is null or points between 0 and 1000),
  payout_given_at timestamptz,
  payout_given_by text check (payout_given_by is null or char_length(payout_given_by) between 1 and 80),
  check ((joined_member_number is null) = (joined_on is null)),
  check (payout_given_at is null or state = 'joined')
);
create index referral_invites_member on public.referral_invites (member_id, created_at desc);
create index referral_invites_state on public.referral_invites (state, created_at, id);
-- The first open invite for an email or a mobile stands, whoever sent it.
create unique index referral_invites_open_email on public.referral_invites (email)
  where email is not null and state in ('new', 'not_new', 'lead_created');
create unique index referral_invites_open_mobile on public.referral_invites (mobile)
  where mobile is not null and state in ('new', 'not_new', 'lead_created');
-- One referrer per new member: the earliest invite to reach "joined" wins.
create unique index referral_invites_one_per_new_member on public.referral_invites (joined_member_number)
  where joined_member_number is not null;
alter table public.referral_invites enable row level security;
revoke all on public.referral_invites from public, anon, authenticated;
grant select on public.referral_invites to service_role;

-- ---- The member ----
-- The member's code, made the first time they open the card. {result: off | not_linked | ok, code}
create or replace function public.my_referral_code()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_code text;
  v_bytes bytea;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if not coalesce((select referral_card_on from public.settings limit 1), false) then
    return jsonb_build_object('result', 'off');
  end if;
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  select code into v_code from public.referral_codes where member_id = v_member;
  while v_code is null loop
    -- 8 characters from a random UUID's bytes (pgcrypto isn't needed); a collision just tries again.
    v_bytes := uuid_send(gen_random_uuid());
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, get_byte(v_bytes, i) % 31 + 1, 1);
    end loop;
    begin
      insert into public.referral_codes (member_id, code) values (v_member, v_code)
        on conflict (member_id) do nothing;
    exception when unique_violation then
      v_code := null;
      continue;
    end;
    select code into v_code from public.referral_codes where member_id = v_member;
  end loop;
  return jsonb_build_object('result', 'ok', 'code', v_code);
end $$;
revoke all on function public.my_referral_code() from public, anon;
grant execute on function public.my_referral_code() to authenticated;

-- The member's own list, newest first: the friend's first name and how far it got, never why.
--   invited  waiting (also a friend who turns out not to be new: the member is never told)
--   paid     the friend joined and the points landed
--   closed   didn't join within 60 days, or cancelled and the points were taken back
create or replace function public.my_referral_invites()
returns jsonb language sql stable security definer set search_path = ''
as $$
  with zone as (select coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne') as tz)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'firstName', i.first_name,
    'invitedOn', (i.created_at at time zone (select tz from zone))::date,
    'status', case when i.state in ('new', 'not_new', 'lead_created') then 'invited'
                   when i.state = 'joined' then 'paid'
                   else 'closed' end,
    'points', case when i.state = 'joined' then i.points end
  ) order by i.created_at desc), '[]'::jsonb)
  from (select * from public.referral_invites where member_id = public.current_member_id()
        order by created_at desc limit 50) i
$$;
revoke all on function public.my_referral_invites() from public, anon;
grant execute on function public.my_referral_invites() to authenticated;

-- ---- The friend's page (server key only) ----
-- Who sent the link: {firstName} (null if the gym has no first name for them), or null for an unknown code, a member
-- who isn't active, or while the card is off.
create or replace function public.referral_invite_target(p_code text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('firstName', m.first_name)
  from public.referral_codes c join public.members m on m.id = c.member_id
  where c.code = upper(btrim(coalesce(p_code, ''))) and m.status = 'active'
    and coalesce((select referral_card_on from public.settings limit 1), false)
$$;
revoke all on function public.referral_invite_target(text) from public, anon, authenticated;
grant execute on function public.referral_invite_target(text) to service_role;

-- The friend's details. {result: stored | duplicate | self | unknown | off | invalid}. The page thanks the friend the
-- same way whatever the result. The mobile arrives normalised (+614XXXXXXXX); the email is lower-cased here.
create or replace function public.submit_referral_invite(p_code text, p_first text, p_last text, p_email text, p_mobile text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
  v_first text := regexp_replace(btrim(coalesce(p_first, '')), '\s+', ' ', 'g');
  v_last text := regexp_replace(btrim(coalesce(p_last, '')), '\s+', ' ', 'g');
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_mobile text := btrim(coalesce(p_mobile, ''));
  v_self boolean;
begin
  if not coalesce((select referral_card_on from public.settings limit 1), false) then
    return jsonb_build_object('result', 'off');
  end if;
  if char_length(v_first) not between 1 and 40 or v_first !~ '^[[:alpha:]][[:alpha:] .''-]*$'
     or char_length(v_last) not between 1 and 40 or v_last !~ '^[[:alpha:]][[:alpha:] .''-]*$'
     or char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     or v_mobile !~ '^\+614\d{8}$' then
    return jsonb_build_object('result', 'invalid');
  end if;
  select c.member_id into v_member from public.referral_codes c join public.members m on m.id = c.member_id
    where c.code = upper(btrim(coalesce(p_code, ''))) and m.status = 'active';
  if v_member is null then return jsonb_build_object('result', 'unknown'); end if;
  -- Inviting yourself: kept, so the same email can't be invited again, but it never becomes a lead.
  v_self := exists (select 1 from public.members where id = v_member and lower(btrim(email)) = v_email);
  begin
    insert into public.referral_invites (member_id, first_name, last_name, email, mobile, consent_at, state)
      values (v_member, v_first, v_last, v_email, v_mobile, now(), case when v_self then 'not_new' else 'new' end);
  exception when unique_violation then
    return jsonb_build_object('result', 'duplicate');
  end;
  return jsonb_build_object('result', case when v_self then 'self' else 'stored' end);
end $$;
revoke all on function public.submit_referral_invite(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_referral_invite(text, text, text, text, text) to service_role;

-- ---- The sync (server key only) ----
-- Invites in one state, oldest first, at most 200 a page: new (to check and make a lead), lead_created (to watch for a
-- join). p_after: the last id of the previous page, or null for the first. Email and mobile are null once erased.
create or replace function public.admin_referral_invites(p_state text, p_limit int, p_after uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'referrerNumber', m.clubfit_member_id, 'firstName', i.first_name, 'lastName', i.last_name,
    'email', i.email, 'mobile', i.mobile, 'createdAt', i.created_at, 'expiresAt', i.expires_at, 'state', i.state,
    'joinedMemberNumber', i.joined_member_number, 'joinedOn', i.joined_on
  ) order by i.created_at, i.id), '[]'::jsonb)
  from (select * from public.referral_invites x
        where p_state in ('new', 'lead_created') and x.state = p_state
          and (p_after is null or (x.created_at, x.id) > (select a.created_at, a.id from public.referral_invites a where a.id = p_after))
        order by x.created_at, x.id limit least(greatest(coalesce(p_limit, 100), 1), 200)) i
  join public.members m on m.id = i.member_id
$$;
revoke all on function public.admin_referral_invites(text, int, uuid) from public, anon, authenticated;
grant execute on function public.admin_referral_invites(text, int, uuid) to service_role;

-- One step from the sync. {result: done | already | not_found | invalid | wrong_state | taken | expired}
--   not_new       new -> not_new: the friend was already, or once, a member. No lead, no points.
--   lead_created  new -> lead_created: the friend is new and is now a GHL lead.
--   joined        lead_created -> joined, with the new member number and the day their paid trial or membership
--                 started (from the scan's day to the invite's last day). Pays the member +200 that day; the gym's free
--                 session is due. Last name, email and mobile are erased.
create or replace function public.admin_referral_invite_step(p_id uuid, p_step text, p_member_number text, p_joined_on date, p_actor text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  i public.referral_invites;
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_zone text := coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne');
  v_points int := coalesce((select referral_join_points from public.settings limit 1), 200);
begin
  if p_step is null or p_step not in ('not_new', 'lead_created', 'joined')
     or char_length(btrim(coalesce(p_actor, ''))) not between 1 and 80
     or (p_step = 'joined' and (v_number !~ '^[A-Z0-9-]{1,32}$' or p_joined_on is null)) then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into i from public.referral_invites where id = p_id for update;
  if i.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if i.state = p_step then
    if p_step = 'joined' and i.joined_member_number <> v_number then return jsonb_build_object('result', 'wrong_state'); end if;
    return jsonb_build_object('result', 'already');
  end if;
  if i.state <> (case p_step when 'joined' then 'lead_created' else 'new' end) then
    return jsonb_build_object('result', 'wrong_state');
  end if;

  if p_step = 'joined' then
    if p_joined_on > (i.expires_at at time zone v_zone)::date then return jsonb_build_object('result', 'expired'); end if;
    -- Never pay for someone who joined before the friend scanned the code.
    if p_joined_on < (i.created_at at time zone v_zone)::date then return jsonb_build_object('result', 'invalid'); end if;
    if exists (select 1 from public.members m where m.id = i.member_id and upper(m.clubfit_member_id) = v_number) then
      return jsonb_build_object('result', 'invalid');
    end if;
    if exists (select 1 from public.referral_invites x where x.joined_member_number = v_number) then
      return jsonb_build_object('result', 'taken');
    end if;
    begin
      update public.referral_invites set state = 'joined', state_at = now(), joined_member_number = v_number,
        joined_on = p_joined_on, points = v_points, last_name = null, email = null, mobile = null where id = i.id;
    exception when unique_violation then
      return jsonb_build_object('result', 'taken');
    end;
    if v_points > 0 then
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
        values (i.member_id, v_points, 'Friend joined Asset', 'referral', i.id::text);
    end if;
  else
    update public.referral_invites set state = p_step, state_at = now() where id = i.id;
  end if;
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.admin_referral_invite_step(uuid, text, text, date, text) from public, anon, authenticated;
grant execute on function public.admin_referral_invite_step(uuid, text, text, date, text) to service_role;

-- Invites still waiting after their last day (60 days from the scan, in the gym's timezone) close, and the friend's
-- last name, email and mobile are erased. Run by the daily clean-up. Returns how many closed.
create or replace function public.close_expired_referral_invites()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_zone text := coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne');
  v_count int;
begin
  update public.referral_invites set state = 'closed', state_at = now(), last_name = null, email = null, mobile = null
    where state in ('new', 'not_new', 'lead_created')
      and (expires_at at time zone v_zone)::date < (now() at time zone v_zone)::date;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.close_expired_referral_invites() from public, anon, authenticated;
grant execute on function public.close_expired_referral_invites() to service_role;

-- ---- Staff (server key only) ----
-- ?state=due (the friend joined: the gym's free session not handed over yet) | all (every friend who joined, including
-- those whose points were taken back). Member numbers and the friend's first name, never an email or a mobile.
create or replace function public.admin_referral_rewards(p_state text, p_limit int)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'memberNumber', m.clubfit_member_id, 'friendFirstName', i.first_name, 'state', i.state,
    'createdAt', i.created_at, 'joinedOn', i.joined_on, 'points', i.points,
    'payoutGivenAt', i.payout_given_at, 'payoutGivenBy', i.payout_given_by
  ) order by i.joined_on desc, i.id), '[]'::jsonb)
  from (select * from public.referral_invites x
        where (p_state = 'due' and x.state = 'joined' and x.payout_given_at is null)
           or (p_state = 'all' and x.state = 'joined')
           or (p_state = 'all' and x.state = 'cancelled')
        order by x.joined_on desc, x.id limit least(greatest(coalesce(p_limit, 100), 1), 200)) i
  left join public.members m on m.id = i.member_id
$$;
revoke all on function public.admin_referral_rewards(text, int) from public, anon, authenticated;
grant execute on function public.admin_referral_rewards(text, int) to service_role;

-- {result: done | already | not_found | invalid | not_joined}.
--   payout_given  staff handed the gym's free session over.   undo_payout  a mistake.
--   take_back     the friend cancelled and was refunded: the member's +200 comes off and the invite closes.
create or replace function public.admin_referral_reward_step(p_id uuid, p_step text, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  i public.referral_invites;
  v_staff text := btrim(coalesce(p_staff, ''));
begin
  if p_step is null or p_step not in ('payout_given', 'undo_payout', 'take_back') or char_length(v_staff) not between 1 and 80 then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into i from public.referral_invites where id = p_id for update;
  if i.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if p_step = 'take_back' and i.state = 'cancelled' then return jsonb_build_object('result', 'already'); end if;
  if i.state <> 'joined' then return jsonb_build_object('result', 'not_joined'); end if;
  if p_step = 'take_back' then
    if coalesce(i.points, 0) > 0 then
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
        values (i.member_id, -i.points, 'Friend joined Asset (taken back)', 'referral_undo', i.id::text);
    end if;
    update public.referral_invites set state = 'cancelled', state_at = now(), payout_given_at = null,
      payout_given_by = null where id = i.id;
  elsif (p_step = 'payout_given') = (i.payout_given_at is not null) then
    return jsonb_build_object('result', 'already');
  elsif p_step = 'payout_given' then
    update public.referral_invites set payout_given_at = now(), payout_given_by = v_staff where id = i.id;
  else
    update public.referral_invites set payout_given_at = null, payout_given_by = null where id = i.id;
  end if;
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.admin_referral_reward_step(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_referral_reward_step(uuid, text, text) to service_role;

alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove',
                    'competes_set', 'tv_announcement_save', 'tv_announcement_delete', 'recovery_log_remove', 'referral_step',
                    'referral_invite_step'));
