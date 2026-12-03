-- Rewards <-> ahp-sync connection.
-- Contract: ahp-sync outputs/rewards-connect/BRIEF-rewards-connect-build-2026-12-03.md
-- (with the amendments agreed with ahp-sync the same day).
--
-- ahp-sync sends one event per linked member-day carrying that day's full set of
-- kinds (gym, recovery, physio, coaching, logged); an empty set means the day no
-- longer counts. event_id is opaque and deduplicated; a member-day keeps the
-- highest seq it has seen. Backfill when a member links arrives with seq 0, so
-- any webhook event for the same day overrides it.

-- Points start on launch day (Nash, 2026-12-03: past visits count for streaks,
-- points from launch). Null = not launched yet, so no day earns points.
alter table public.settings add column points_start_date date;
-- Nash, 2026-12-03: points "from december".
update public.settings set points_start_date = date '2026-12-01';

-- Why a member could not link themselves, for the reception queue (phase 2).
alter table public.members add column link_issue text
  check (link_issue in ('several', 'none', 'inactive', 'unavailable'));
alter table public.members add column link_checked_at timestamptz;

-- The per-scan table from the initial migration never received data and is
-- replaced by attended days, which is what ahp-sync sends.
drop table public.checkins;
drop type public.checkin_zone;

-- Attended days. Physio and coaching days are visible to the member only
-- (Nash, 2026-12-03); nothing other members can read is built from this table.
create table public.attendance_days (
  member_id uuid not null references public.members(id) on delete cascade,
  local_date date not null,
  kinds text[] not null
    check (kinds <@ array['gym', 'recovery', 'physio', 'coaching', 'logged']::text[] and cardinality(kinds) <= 5),
  seq bigint not null check (seq >= 0),
  updated_at timestamptz not null default now(),
  primary key (member_id, local_date)
);
alter table public.attendance_days enable row level security;
create policy "member reads own days" on public.attendance_days
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select on public.attendance_days to authenticated;
-- The server reads days; it writes them only through apply_attendance_days().
grant select on public.attendance_days to service_role;

-- Webhook event ids already handled. Reachable only through the function below.
create table public.sync_events (
  event_id text primary key check (char_length(event_id) between 1 and 200),
  received_at timestamptz not null default now()
);
alter table public.sync_events enable row level security;
revoke all on public.sync_events from anon, authenticated, service_role;

-- Applies attended days in one transaction per call. Each element:
-- {event_id?, member, date, kinds, seq, points}. `points` is what the day is
-- worth now (worked out by the server from settings); the ledger gets the
-- difference, so a revoked day is taken back by an appended negative row and
-- the ledger is never changed. Ledger source_id is "<member id>:<date>#<seq>".
create or replace function public.apply_attendance_days(p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_member uuid;
  v_date date;
  v_kinds text[];
  v_seq bigint;
  v_points int;
  v_current int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_unknown int := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000 then
    raise exception 'invalid attendance events';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    if e->>'event_id' is not null then
      insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        v_duplicate := v_duplicate + 1;
        continue;
      end if;
    end if;

    v_member := null;
    select id into v_member from public.members
      where clubfit_member_id = e->>'member' and status = 'active';
    if v_member is null then
      v_unknown := v_unknown + 1;
      continue;
    end if;

    v_date := (e->>'date')::date;
    v_kinds := array(select jsonb_array_elements_text(e->'kinds'));
    v_seq := (e->>'seq')::bigint;
    v_points := (e->>'points')::int;
    if v_seq is null or v_seq < 0 or v_points is null or v_points < 0 then
      raise exception 'invalid attendance event';
    end if;

    insert into public.attendance_days as d (member_id, local_date, kinds, seq)
    values (v_member, v_date, v_kinds, v_seq)
    on conflict (member_id, local_date) do update
      set kinds = excluded.kinds, seq = excluded.seq, updated_at = now()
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

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale, 'unknown', v_unknown);
end
$$;

revoke all on function public.apply_attendance_days(jsonb) from public, anon, authenticated;
grant execute on function public.apply_attendance_days(jsonb) to service_role;

-- The signed-in member's points balance (a sum, never a stored column). Runs as
-- the definer so a long ledger is summed in the database, but only ever for the
-- caller's own linked member id.
create or replace function public.my_points_balance()
returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(amount), 0)::bigint from public.points_ledger
  where member_id = public.current_member_id()
$$;

revoke all on function public.my_points_balance() from public, anon;
grant execute on function public.my_points_balance() to authenticated;
