-- Manual recovery room logging, the Rewards side (Evan via Nash, 8 Dec: "Most people don't book in on clubfit and
-- don't scan door cause it stuffs up so we leave it open. Can we have place to manually add a sessions"; Nash, 8 Dec:
-- a QR poster in the room and an "I used the recovery room today" tap, counted like a Recovery Room door scan; the
-- contract with the sync agreed 10 Dec; Nash, 11 Dec: only plans with the Recovery Room, never Early Bird).
--
-- 1. recovery_logs: a member's own log (source 'qr' or 'app'), once a day, kept forever. A removal (the member's own
--    undo, or staff on the dashboard) stamps removed_at/removed_by and never deletes the row; a member may log again
--    after their OWN undo (a new row). seq is a change counter handed out under one row lock, so it follows commit
--    order; it is bumped on a log AND on its removal. The sync pulls the rows by seq (GET /api/admin/recovery-logs).
-- 2. What a day counts as: the sync's latest kinds for the day, plus 'recovery' while a live self-log exists.
--    attendance_days.recovery_from_log marks a 'recovery' that only the self-log put there, so taking the log away
--    takes exactly that back off. Everything that reads attendance_days (Home, streaks, boards, TV, badges) sees it.
-- 3. Points are the same rule as the webhook's (pointsForDay): 10 a day, +15 when 'recovery' is among the kinds. A log
--    on an empty day = 25, on a gym day +15, on a door-scanned recovery day nothing more. A removal takes the
--    difference back off. The sync's later echo of the same day as kind 'recovery' changes nothing. Ledger rows use
--    the day's own source ('attendance_day', <member>:<day>#...), so the webhook and unlink already account for them.
-- 4. Early Bird never comes from a self-log: the flag stays the sync's door-scan flag only.
-- 5. Who may log: a linked, active member whose plan includes the Recovery Room (entitlements.recovery_access, and a
--    current membership) and who competes (staff, directors, the owner and test accounts never log here).
-- 6. A member's link changing (unlink, wrong link) removes that account's live logs, as staff: they were logged
--    against a membership the account no longer holds.

-- ---- 1. The table ----
create table public.recovery_log_seq (
  id boolean primary key default true check (id),
  last bigint not null default 0 check (last >= 0)
);
insert into public.recovery_log_seq default values;

create table public.recovery_logs (
  id uuid primary key default gen_random_uuid(),
  -- The account that logged it (null only if that account is deleted later; the row stays).
  member_id uuid references public.members on delete set null,
  -- The ClubFit member number of the linked account when it was logged (what the sync matches on).
  member text not null check (member ~ '^[A-Z0-9-]{1,32}$'),
  day date not null,
  source text not null check (source in ('qr', 'app')),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by text check (removed_by in ('member', 'staff')),
  seq bigint not null unique check (seq > 0),
  check ((removed_at is null) = (removed_by is null)),
  check (removed_at is null or removed_at >= created_at),
  -- The contract: day is the Melbourne day of created_at (the sync holds any other).
  check (day = (created_at at time zone 'Australia/Melbourne')::date)
);
-- Once a day per member, across sources: at most one live log a member-day.
create unique index recovery_logs_one_live_per_day on public.recovery_logs (member, day) where removed_at is null;
create index recovery_logs_member_day on public.recovery_logs (member_id, day) where removed_at is null;

alter table public.recovery_log_seq enable row level security;
alter table public.recovery_logs enable row level security;
-- Nobody reads or writes these directly but the server, which only reads them: every write is a function below.
revoke all on public.recovery_log_seq from public, anon, authenticated, service_role;
revoke all on public.recovery_logs from public, anon, authenticated, service_role;
grant select on public.recovery_log_seq to service_role;
grant select on public.recovery_logs to service_role;

-- The next change number. The row lock is held to commit, so a later number is never visible before an earlier one.
create or replace function public.recovery_next_seq() returns bigint
language sql volatile security definer set search_path = ''
as $$ update public.recovery_log_seq set last = last + 1 where id returning last $$;
revoke all on function public.recovery_next_seq() from public, anon, authenticated, service_role;

-- Tombstones are kept forever, a removal stays removed, and a row never changes what it records.
create or replace function public.recovery_logs_guard() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'recovery logs are never deleted';
  end if;
  if new.id <> old.id or new.member <> old.member or new.day <> old.day or new.source <> old.source
     or new.created_at <> old.created_at or (new.member_id is distinct from old.member_id and new.member_id is not null) then
    raise exception 'a recovery log never changes what it records';
  end if;
  if old.removed_at is not null and (new.removed_at is distinct from old.removed_at or new.removed_by is distinct from old.removed_by) then
    raise exception 'a removed recovery log stays removed';
  end if;
  if new.seq < old.seq or (new.removed_at is distinct from old.removed_at and new.seq <= old.seq) then
    raise exception 'a removal moves the change counter on';
  end if;
  return new;
end $$;
revoke all on function public.recovery_logs_guard() from public, anon, authenticated, service_role;
create trigger recovery_logs_guard before update or delete on public.recovery_logs
  for each row execute function public.recovery_logs_guard();

-- ---- 2. What a day counts as ----
alter table public.attendance_days add column recovery_from_log boolean not null default false;

-- The webhook's pointsForDay, for the days a self-log changes (src/lib/domain/attendance-core.ts; a test keeps them equal).
create or replace function public.day_points(p_date date, p_kinds text[]) returns int
language sql stable security definer set search_path = ''
as $$
  select case when coalesce(cardinality(p_kinds), 0) = 0 or s.points_start_date is null or p_date < s.points_start_date then 0
              else s.points_checkin + case when 'recovery' = any (p_kinds) then s.points_recovery else 0 end end
  from public.settings s limit 1
$$;
revoke all on function public.day_points(date, text[]) from public, anon, authenticated, service_role;

-- Brings one member-day in line with its live self-log, and pays (or takes back) the difference. The caller holds the
-- member's row lock. p_key makes the ledger row unique (the log's change number). -> the points written (0 if none).
create or replace function public.recovery_settle_day(p_member uuid, p_date date, p_key bigint) returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_live boolean := exists (select 1 from public.recovery_logs l where l.member_id = p_member and l.day = p_date and l.removed_at is null);
  v_day public.attendance_days;
  v_sync text[];
  v_kinds text[];
  v_flag boolean;
  v_want int;
  v_current int;
begin
  select * into v_day from public.attendance_days where member_id = p_member and local_date = p_date for update;
  if not found then
    if not v_live then return 0; end if;
    insert into public.attendance_days (member_id, local_date, kinds, seq, recovery_from_log)
      values (p_member, p_date, array['recovery'], 0, true);
    v_kinds := array['recovery'];
  else
    -- The sync's own kinds: what is stored, less a 'recovery' only the self-log put there.
    v_sync := case when v_day.recovery_from_log then array_remove(v_day.kinds, 'recovery') else v_day.kinds end;
    v_flag := v_live and not ('recovery' = any (v_sync));
    v_kinds := case when v_flag then v_sync || 'recovery'::text else v_sync end;
    if v_kinds = v_day.kinds and v_flag = v_day.recovery_from_log then return 0; end if;
    update public.attendance_days set kinds = v_kinds, recovery_from_log = v_flag, updated_at = now()
      where member_id = p_member and local_date = p_date;
  end if;

  v_want := public.day_points(p_date, v_kinds);
  select coalesce(sum(amount), 0) into v_current from public.points_ledger
    where member_id = p_member and source_type = 'attendance_day' and source_id like p_member::text || ':' || p_date::text || '#%';
  if v_want = v_current then return 0; end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (p_member, v_want - v_current, case when v_want > v_current then 'Recovery room' else 'Recovery room removed' end,
            'attendance_day', p_member::text || ':' || p_date::text || '#rlog-' || p_key::text);
  return v_want - v_current;
end $$;
revoke all on function public.recovery_settle_day(uuid, date, bigint) from public, anon, authenticated, service_role;

-- The webhook's receiver (as in 20261208060000), now also keeping a live self-log's 'recovery' on the day, paying
-- for it, and taking the member's row lock first so a self-log on the same day waits for it (and the other way round).
create or replace function public.apply_attendance_days(p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_member uuid;
  v_date date;
  v_kinds text[];
  v_store text[];
  v_flag boolean;
  v_seq bigint;
  v_points int;
  v_early boolean;
  v_current int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_unknown jsonb := '[]'::jsonb;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000 then
    raise exception 'invalid attendance events';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    v_member := null;
    select id into v_member from public.members
      where clubfit_member_id = e->>'member' and status = 'active'
      for update;
    if v_member is null then
      v_unknown := v_unknown || to_jsonb(coalesce(e->>'event_id', e->>'member'));
      continue;
    end if;

    if e->>'event_id' is not null then
      insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        v_duplicate := v_duplicate + 1;
        continue;
      end if;
    end if;

    v_date := (e->>'date')::date;
    v_kinds := array(select jsonb_array_elements_text(e->'kinds'));
    v_seq := (e->>'seq')::bigint;
    v_points := (e->>'points')::int;
    if v_seq is null or v_seq < 0 or v_points is null or v_points < 0 then
      raise exception 'invalid attendance event';
    end if;
    -- Early bird only on a day with a gym or recovery visit from the sync itself; never from physio, coaching, a
    -- logged visit or a self-log.
    v_early := coalesce((e->>'early_bird')::boolean, false) and v_kinds && array['gym', 'recovery']::text[];
    -- A live self-log keeps 'recovery' on the day; the day is then worth what the same rule gives with it.
    v_flag := not ('recovery' = any (v_kinds)) and exists (
      select 1 from public.recovery_logs l where l.member_id = v_member and l.day = v_date and l.removed_at is null);
    v_store := case when v_flag then v_kinds || 'recovery'::text else v_kinds end;
    if v_flag then v_points := public.day_points(v_date, v_store); end if;

    insert into public.attendance_days as d (member_id, local_date, kinds, seq, early_bird, recovery_from_log)
    values (v_member, v_date, v_store, v_seq, v_early, v_flag)
    on conflict (member_id, local_date) do update
      set kinds = excluded.kinds, seq = excluded.seq, early_bird = excluded.early_bird,
          recovery_from_log = excluded.recovery_from_log, updated_at = now()
      where d.seq < excluded.seq;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
      continue;
    end if;

    select coalesce(sum(amount), 0) into v_current from public.points_ledger
      where member_id = v_member and source_type = 'attendance_day'
        and source_id like v_member::text || ':' || v_date::text || '#%';
    if v_points <> v_current then
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (v_member, v_points - v_current,
              case when v_points > v_current then 'Gym visit' else 'Visit removed' end,
              'attendance_day', v_member::text || ':' || v_date::text || '#' || v_seq::text);
    end if;
    v_applied := v_applied + 1;
  end loop;

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale,
                            'unknown', jsonb_array_length(v_unknown), 'unknown_ids', v_unknown);
end
$$;
revoke all on function public.apply_attendance_days(jsonb) from public, anon, authenticated;
grant execute on function public.apply_attendance_days(jsonb) to service_role;

-- ---- 3. Who may log ----
-- 'open' | 'not_eligible' (the plan has no Recovery Room, or the membership isn't current) | 'staff' (never competes).
create or replace function public.recovery_eligibility(p_member uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select case when not public.member_competes(m.id) then 'staff'
              when coalesce((m.entitlements->>'recovery_access')::boolean, false)
                   and coalesce((m.entitlements->>'current')::boolean, true) then 'open'
              else 'not_eligible' end
  from public.members m where m.id = p_member
$$;
revoke all on function public.recovery_eligibility(uuid) from public, anon, authenticated, service_role;

-- ---- 4. The member's own log, undo and state (with their session) ----
-- {result: logged, day, points} | {result: already, day} | {result: not_linked | not_eligible | staff}
create or replace function public.recovery_log_today(p_source text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_number text;
  v_state text;
  v_day date;
  v_seq bigint;
  v_points int;
begin
  if p_source is null or p_source not in ('qr', 'app') then raise exception 'invalid recovery source'; end if;
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  select upper(clubfit_member_id) into v_number from public.members where id = v_member for update;
  if v_number is null or v_number !~ '^[A-Z0-9-]{1,32}$' then return jsonb_build_object('result', 'not_linked'); end if;
  v_state := public.recovery_eligibility(v_member);
  if v_state <> 'open' then return jsonb_build_object('result', v_state); end if;
  v_day := public.gym_today();
  if exists (select 1 from public.recovery_logs where member = v_number and day = v_day and removed_at is null) then
    return jsonb_build_object('result', 'already', 'day', v_day);
  end if;
  v_seq := public.recovery_next_seq();
  insert into public.recovery_logs (member_id, member, day, source, seq) values (v_member, v_number, v_day, p_source, v_seq);
  v_points := public.recovery_settle_day(v_member, v_day, v_seq);
  return jsonb_build_object('result', 'logged', 'day', v_day, 'points', v_points);
end $$;
revoke all on function public.recovery_log_today(text) from public, anon;
grant execute on function public.recovery_log_today(text) to authenticated;

-- The member's own undo, today's log only. {result: removed, points} | {result: none} | {result: not_linked}
create or replace function public.recovery_undo_today()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_id uuid;
  v_seq bigint;
  v_points int;
  v_day date := public.gym_today();
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  perform 1 from public.members where id = v_member for update;
  select id into v_id from public.recovery_logs where member_id = v_member and day = v_day and removed_at is null for update;
  if v_id is null then return jsonb_build_object('result', 'none'); end if;
  v_seq := public.recovery_next_seq();
  update public.recovery_logs set removed_at = now(), removed_by = 'member', seq = v_seq where id = v_id;
  v_points := public.recovery_settle_day(v_member, v_day, v_seq);
  return jsonb_build_object('result', 'removed', 'points', v_points);
end $$;
revoke all on function public.recovery_undo_today() from public, anon;
grant execute on function public.recovery_undo_today() to authenticated;

-- What Home and the QR page show. {state: not_linked | not_eligible | staff | open | logged, day?}
create or replace function public.my_recovery_today()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_day date := public.gym_today();
begin
  if v_member is null then return jsonb_build_object('state', 'not_linked'); end if;
  if exists (select 1 from public.recovery_logs where member_id = v_member and day = v_day and removed_at is null) then
    return jsonb_build_object('state', 'logged', 'day', v_day);
  end if;
  return jsonb_build_object('state', public.recovery_eligibility(v_member), 'day', v_day);
end $$;
revoke all on function public.my_recovery_today() from public, anon;
grant execute on function public.my_recovery_today() to authenticated;

-- ---- 5. Staff undo, from the dashboard (server key) ----
-- {result: removed | none | not_found}. not_found: neither a Rewards account nor any log has that member number.
create or replace function public.admin_recovery_remove(p_member_number text, p_day date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_number text := upper(btrim(p_member_number));
  v_member uuid;
  v_log public.recovery_logs;
  v_seq bigint;
begin
  if v_number is null or v_number !~ '^[A-Z0-9-]{1,32}$' or p_day is null then raise exception 'invalid recovery remove arguments'; end if;
  select id into v_member from public.members where upper(clubfit_member_id) = v_number and status = 'active' order by id limit 1 for update;
  select * into v_log from public.recovery_logs where member = v_number and day = p_day and removed_at is null for update;
  if v_log.id is null then
    if v_member is null and not exists (select 1 from public.recovery_logs where member = v_number)
       and not exists (select 1 from public.members where upper(clubfit_member_id) = v_number) then
      return jsonb_build_object('result', 'not_found');
    end if;
    return jsonb_build_object('result', 'none');
  end if;
  v_seq := public.recovery_next_seq();
  update public.recovery_logs set removed_at = now(), removed_by = 'staff', seq = v_seq where id = v_log.id;
  -- The points move only while the account that logged it still holds that number (an unlink already took them back).
  if v_member is not null and v_member = v_log.member_id then
    perform public.recovery_settle_day(v_member, p_day, v_seq);
  end if;
  return jsonb_build_object('result', 'removed');
end $$;
revoke all on function public.admin_recovery_remove(text, date) from public, anon, authenticated;
grant execute on function public.admin_recovery_remove(text, date) to service_role;

-- ---- 6. A link that changes takes the account's live logs with it ----
create or replace function public.recovery_logs_on_relink() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  r record;
begin
  if old.clubfit_member_id is not null and new.clubfit_member_id is distinct from old.clubfit_member_id then
    for r in update public.recovery_logs set removed_at = now(), removed_by = 'staff', seq = public.recovery_next_seq()
               where member_id = new.id and removed_at is null returning day, seq loop
      -- Unlink has already taken the days and their points away (nothing left to settle); any other change of number
      -- takes the log's 'recovery' and its points back off here.
      perform public.recovery_settle_day(new.id, r.day, r.seq);
    end loop;
  end if;
  return null;
end $$;
revoke all on function public.recovery_logs_on_relink() from public, anon, authenticated, service_role;
create trigger members_recovery_logs_relink after update of clubfit_member_id on public.members
  for each row execute function public.recovery_logs_on_relink();

-- ---- 7. The staff undo is idempotent by requestId like every other admin write ----
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove',
                    'competes_set', 'tv_announcement_save', 'tv_announcement_delete', 'recovery_log_remove'));
