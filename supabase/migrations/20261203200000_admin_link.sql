-- Reception linking from the staff dashboard (phase 2). Contract agreed with
-- ahp-sync (Jimmy, approving for Nash, 2026-12-03): admin link, admin unlink
-- and the link queue, each request idempotent by requestId.

-- One row per admin request id: the first answer is kept and a repeat returns
-- it without doing the work again. Server only (RLS on, no member policies).
create table public.admin_requests (
  request_id uuid primary key,
  action text not null check (action in ('link', 'unlink')),
  member_id uuid,
  -- Hash of what was asked, so a reused id with a different request is refused.
  body_hash text,
  response jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_requests enable row level security;
-- Explicitly closed to members and visitors, not left to RLS alone.
revoke all on public.admin_requests from anon, authenticated;
grant select, insert, update on public.admin_requests to service_role;

-- Undoes a link. A wrong link shows another person's visits (physio and
-- coaching days included) to the wrong member, so this removes every
-- attended day, appends a negative ledger row for each day that still holds
-- points (the ledger is never changed, and each day's total returns to zero,
-- so a later correct link rebuilds it cleanly), and clears what came from
-- ClubFit. Runs in one transaction. Already unlinked: changes nothing.
create or replace function public.unlink_member(p_member_id uuid, p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_number text;
  v_days int := 0;
  v_points bigint := 0;
  r record;
begin
  if p_member_id is null or p_request_id is null then
    raise exception 'invalid unlink arguments';
  end if;

  select clubfit_member_id into v_number from public.members where id = p_member_id for update;
  if not found then
    return jsonb_build_object('state', 'member_not_found');
  end if;

  for r in
    select split_part(split_part(source_id, ':', 2), '#', 1) as day, sum(amount) as total
    from public.points_ledger
    where member_id = p_member_id and source_type = 'attendance_day'
    group by 1
    having sum(amount) <> 0
  loop
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (p_member_id, -r.total, 'Membership unlinked', 'attendance_day',
            p_member_id::text || ':' || r.day || '#unlink-' || p_request_id::text)
    on conflict (source_type, source_id) do nothing;
    v_points := v_points + r.total;
  end loop;

  delete from public.attendance_days where member_id = p_member_id;
  get diagnostics v_days = row_count;

  update public.members set
    clubfit_member_id = null,
    status = 'pending_link',
    first_name = null,
    membership_type = null,
    entitlements = '{}'::jsonb,
    entitlements_updated_at = null,
    backfilled_at = null,
    claim_token = null,
    claimed_at = null,
    link_issue = null,
    link_checked_at = now()
  where id = p_member_id;

  return jsonb_build_object('state', 'unlinked', 'previous_member_number', v_number,
                            'days_removed', v_days, 'points_reversed', v_points);
end
$$;

revoke all on function public.unlink_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.unlink_member(uuid, uuid) to service_role;

-- When a linked member's past visits were last loaded. Null means the load
-- hasn't succeeded yet, so the app tries again (security review #4).
alter table public.members add column backfilled_at timestamptz;
-- Anyone already linked had their past visits loaded when they linked.
update public.members set backfilled_at = now() where status = 'active' and clubfit_member_id is not null;

-- Security review #3: an event for a member Rewards doesn't know yet was
-- recorded as handled and then skipped, so it was lost for good. Now the
-- member is looked up first; an unknown member's event is not recorded, and
-- the result lists it so ahp-sync keeps it and sends it again.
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
  v_unknown jsonb := '[]'::jsonb;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000 then
    raise exception 'invalid attendance events';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    v_member := null;
    select id into v_member from public.members
      where clubfit_member_id = e->>'member' and status = 'active';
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

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale,
                            'unknown', jsonb_array_length(v_unknown), 'unknown_ids', v_unknown);
end
$$;

revoke all on function public.apply_attendance_days(jsonb) from public, anon, authenticated;
grant execute on function public.apply_attendance_days(jsonb) to service_role;

-- Claiming a member number for one linking attempt (review N1-N3). Every
-- attempt carries its own token; release, completion and any undo at the gym
-- only act while that token still holds the claim, so two attempts on the same
-- member can never undo each other's work. A pending claim older than five
-- minutes is treated as abandoned and can be taken over (N2).
alter table public.members add column claim_token uuid;
alter table public.members add column claimed_at timestamptz;

create or replace function public.claim_member_number(p_member_id uuid, p_number text, p_token uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me record;
  v_holder record;
begin
  if p_member_id is null or p_number is null or p_token is null then
    raise exception 'invalid claim arguments';
  end if;

  -- Lock both rows in id order, so two crossing claims can't deadlock.
  perform 1 from public.members
    where id = p_member_id or clubfit_member_id = p_number
    order by id for update;

  select id, status, clubfit_member_id, claim_token, claimed_at into v_me
    from public.members where id = p_member_id for update;
  if not found then
    return jsonb_build_object('result', 'member_not_found');
  end if;
  -- Already linked (or became linked meanwhile): nothing to claim (N3).
  if v_me.status = 'active' then
    return jsonb_build_object('result', 'not_claimable');
  end if;
  -- Another attempt on this member is still running.
  if v_me.claim_token is not null and v_me.claimed_at > now() - interval '5 minutes' then
    return jsonb_build_object('result', 'in_progress');
  end if;

  select id, status, claim_token, claimed_at into v_holder
    from public.members where clubfit_member_id = p_number and id <> p_member_id for update;
  if found then
    -- Only an attempt's claim that has sat for five minutes counts as
    -- abandoned; a holder with no claim token keeps its number.
    if v_holder.status = 'active' or v_holder.claim_token is null
       or v_holder.claimed_at is null or v_holder.claimed_at > now() - interval '5 minutes' then
      return jsonb_build_object('result', 'taken', 'holder', v_holder.id);
    end if;
    -- An abandoned pending claim: free the number.
    update public.members set clubfit_member_id = null, claim_token = null, claimed_at = null
      where id = v_holder.id and status <> 'active';
  end if;

  update public.members
    set clubfit_member_id = p_number, claim_token = p_token, claimed_at = now()
    where id = p_member_id;
  return jsonb_build_object('result', 'claimed');
exception when unique_violation then
  return jsonb_build_object('result', 'taken');
end
$$;

revoke all on function public.claim_member_number(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.claim_member_number(uuid, text, uuid) to service_role;
