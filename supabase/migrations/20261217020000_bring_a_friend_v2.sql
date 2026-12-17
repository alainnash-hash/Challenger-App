-- Bring a friend v2 (Nash, 17 Dec: "his friends scans their code on their phone. then we detect that. but that member
-- gets the points once his friends signs up. then we dont need to have this manual since we will know new joins").
-- Design: docs/superpowers/specs/2026-12-17-bring-a-friend-v2-design.md. Replaces the 15 Dec name-only referrals
-- (0 rows used).
--   * Each member has one code. A friend scans it and leaves first and last name, email and mobile, with their OK to
--     be contacted (Nash: "Short form, gym follows up"; "Yes, 60 days max").
--   * The sync pulls new invites, checks them against everyone who was ever a member, makes new friends a GHL lead,
--     and reports when they join on a full membership and when they are still a member 14 days later
--     ("Full memberships only", "Pay after 14 days").
--   * Confirmed: +200 to the member ("+200"), public, on the day it is paid. Staff then hand over the gym's own
--     reward and tick it given ("Dashboard list"). The app never says what that reward is.
--   * Invites close 60 days after the scan; email and mobile are erased then, or as soon as the friend joins.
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
  last_name text not null check (char_length(last_name) between 1 and 40),
  -- Erased (null) once the friend joins or the invite closes.
  email text check (email is null or (char_length(email) <= 254 and email = lower(email))),
  mobile text check (mobile is null or mobile ~ '^\+614\d{8}$'),
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days',
  state text not null default 'new'
    check (state in ('new', 'not_new', 'lead_created', 'joined', 'confirmed', 'cancelled', 'closed')),
  state_at timestamptz not null default now(),
  joined_member_number text check (joined_member_number is null or joined_member_number ~ '^[A-Z0-9-]{1,32}$'),
  joined_on date,
  confirmed_at timestamptz,
  points int check (points is null or points between 0 and 1000),
  payout_given_at timestamptz,
  payout_given_by text check (payout_given_by is null or char_length(payout_given_by) between 1 and 80),
  check ((joined_member_number is null) = (joined_on is null)),
  check (payout_given_at is null or state = 'confirmed')
);
create index referral_invites_member on public.referral_invites (member_id, created_at desc);
create index referral_invites_state on public.referral_invites (state, created_at desc);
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
--   joined   joined; +points on payOn, 14 days after they joined
--   paid     the points landed
--   closed   didn't join within 60 days, or cancelled
create or replace function public.my_referral_invites()
returns jsonb language sql stable security definer set search_path = ''
as $$
  with zone as (select coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne') as tz)
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'firstName', i.first_name,
    'invitedOn', (i.created_at at time zone (select tz from zone))::date,
    'status', case when i.state in ('new', 'not_new', 'lead_created') then 'invited'
                   when i.state = 'joined' then 'joined'
                   when i.state = 'confirmed' then 'paid'
                   else 'closed' end,
    'payOn', case when i.state = 'joined' then i.joined_on + 14 end,
    'points', case when i.state = 'confirmed' then i.points end
  ) order by i.created_at desc), '[]'::jsonb)
  from (select * from public.referral_invites where member_id = public.current_member_id()
        order by created_at desc limit 50) i
$$;
revoke all on function public.my_referral_invites() from public, anon;
grant execute on function public.my_referral_invites() to authenticated;

-- ---- The friend's page (server key only) ----
-- Who sent the link: the member's first name, or null for an unknown code or while the card is off.
create or replace function public.referral_invite_target(p_code text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('firstName', m.first_name)
  from public.referral_codes c join public.members m on m.id = c.member_id
  where c.code = upper(btrim(coalesce(p_code, '')))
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
  select member_id into v_member from public.referral_codes where code = upper(btrim(coalesce(p_code, '')));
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
-- Invites in one state, newest first, at most 200: new (to check and make a lead), lead_created (to watch for a
-- join), joined (to confirm after 14 days). Email and mobile are null once erased.
create or replace function public.admin_referral_invites(p_state text, p_limit int)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'referrerNumber', m.clubfit_member_id, 'firstName', i.first_name, 'lastName', i.last_name,
    'email', i.email, 'mobile', i.mobile, 'createdAt', i.created_at, 'expiresAt', i.expires_at, 'state', i.state,
    'joinedMemberNumber', i.joined_member_number, 'joinedOn', i.joined_on
  ) order by i.created_at desc), '[]'::jsonb)
  from (select * from public.referral_invites x
        where p_state in ('new', 'lead_created', 'joined') and x.state = p_state
        order by x.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)) i
  join public.members m on m.id = i.member_id
$$;
revoke all on function public.admin_referral_invites(text, int) from public, anon, authenticated;
grant execute on function public.admin_referral_invites(text, int) to service_role;

-- One step from the sync. {result: done | already | not_found | invalid | wrong_state | taken | expired | too_soon}
--   not_new       new -> not_new: the friend was already, or once, a member. No lead, no points.
--   lead_created  new -> lead_created: the friend is new and is now a GHL lead.
--   joined        lead_created -> joined, with the new member number and the day their plan started (not after the
--                 invite's last day). Email and mobile are erased.
--   confirmed     joined -> confirmed, 14 or more days after they joined and still a member: pays the member.
--   cancelled     joined -> cancelled: they left within the 14 days. No points.
create or replace function public.admin_referral_invite_step(p_id uuid, p_step text, p_member_number text, p_joined_on date, p_actor text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  i public.referral_invites;
  v_number text := upper(btrim(coalesce(p_member_number, '')));
  v_zone text := coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne');
  v_today date := (now() at time zone coalesce((select timezone from public.settings limit 1), 'Australia/Melbourne'))::date;
  v_points int := coalesce((select referral_join_points from public.settings limit 1), 200);
  v_from text;
  v_to text;
begin
  if p_step is null or p_step not in ('not_new', 'lead_created', 'joined', 'confirmed', 'cancelled')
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
  v_from := case p_step when 'not_new' then 'new' when 'lead_created' then 'new' when 'joined' then 'lead_created'
                        else 'joined' end;
  if i.state <> v_from then return jsonb_build_object('result', 'wrong_state'); end if;

  if p_step = 'joined' then
    if p_joined_on > (i.expires_at at time zone v_zone)::date then return jsonb_build_object('result', 'expired'); end if;
    if exists (select 1 from public.members m where m.id = i.member_id and upper(m.clubfit_member_id) = v_number) then
      return jsonb_build_object('result', 'invalid');
    end if;
    if exists (select 1 from public.referral_invites x where x.joined_member_number = v_number) then
      return jsonb_build_object('result', 'taken');
    end if;
    update public.referral_invites set state = 'joined', state_at = now(), joined_member_number = v_number,
      joined_on = p_joined_on, email = null, mobile = null where id = i.id;
  elsif p_step = 'confirmed' then
    if v_today < i.joined_on + 14 then return jsonb_build_object('result', 'too_soon'); end if;
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (i.member_id, v_points, 'Friend joined Asset', 'referral', i.id::text);
    update public.referral_invites set state = 'confirmed', state_at = now(), confirmed_at = now(), points = v_points
      where id = i.id;
  else
    update public.referral_invites set state = p_step, state_at = now() where id = i.id;
  end if;
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.admin_referral_invite_step(uuid, text, text, date, text) from public, anon, authenticated;
grant execute on function public.admin_referral_invite_step(uuid, text, text, date, text) to service_role;

-- Invites still waiting 60 days after the scan close, and their email and mobile are erased. Run by the daily
-- clean-up. Returns how many closed.
create or replace function public.close_expired_referral_invites()
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  update public.referral_invites set state = 'closed', state_at = now(), email = null, mobile = null
    where state in ('new', 'not_new', 'lead_created') and expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.close_expired_referral_invites() from public, anon, authenticated;
grant execute on function public.close_expired_referral_invites() to service_role;

-- ---- Staff (server key only) ----
-- ?state=due (paid, gym reward not handed over yet) | all (every friend who joined). Member numbers and the friend's
-- first name, never an email or a mobile.
create or replace function public.admin_referral_rewards(p_state text, p_limit int)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'memberNumber', m.clubfit_member_id, 'friendFirstName', i.first_name, 'state', i.state,
    'createdAt', i.created_at, 'joinedOn', i.joined_on, 'confirmedAt', i.confirmed_at,
    'payoutGivenAt', i.payout_given_at, 'payoutGivenBy', i.payout_given_by
  ) order by i.created_at desc), '[]'::jsonb)
  from (select * from public.referral_invites x
        where (p_state = 'due' and x.state = 'confirmed' and x.payout_given_at is null)
           or (p_state = 'all' and x.state in ('joined', 'confirmed', 'cancelled'))
        order by x.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 200)) i
  join public.members m on m.id = i.member_id
$$;
revoke all on function public.admin_referral_rewards(text, int) from public, anon, authenticated;
grant execute on function public.admin_referral_rewards(text, int) to service_role;

-- {result: done | already | not_found | invalid | not_confirmed}. payout_given: staff handed the gym's reward over.
-- undo_payout: a mistake.
create or replace function public.admin_referral_reward_step(p_id uuid, p_step text, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  i public.referral_invites;
  v_staff text := btrim(coalesce(p_staff, ''));
begin
  if p_step is null or p_step not in ('payout_given', 'undo_payout') or char_length(v_staff) not between 1 and 80 then
    return jsonb_build_object('result', 'invalid');
  end if;
  select * into i from public.referral_invites where id = p_id for update;
  if i.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if i.state <> 'confirmed' then return jsonb_build_object('result', 'not_confirmed'); end if;
  if (p_step = 'payout_given') = (i.payout_given_at is not null) then return jsonb_build_object('result', 'already'); end if;
  if p_step = 'payout_given' then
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
