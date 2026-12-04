-- Membership changes from ahp-sync (membership.changed webhook events,
-- contract agreed with Jimmy, 2026-12-04). ahp-sync sends one event when a
-- linked member's status, plan kind or what the plan includes changes, and a
-- snapshot of every linked member when the feature first runs.

-- The highest membership event seq applied per member, so an older event that
-- arrives late never overwrites a newer one. Separate from attended-day seqs
-- (same outbox numbering on ahp-sync's side).
alter table public.members add column membership_seq bigint not null default 0;

-- When the member was linked (the admin lookup used entitlements_updated_at,
-- which membership changes now move). Existing links: their link time is the
-- snapshot time, since nothing else has changed it yet.
alter table public.members add column linked_at timestamptz;
update public.members set linked_at = entitlements_updated_at
  where status = 'active' and clubfit_member_id is not null;

-- Applies membership events. Each event carries the snapshot Rewards builds
-- (entitlementsFrom, the same as linking) and the plan kind. Order of checks,
-- as for attended days: the member must be linked here (otherwise the event is
-- listed so ahp-sync keeps it and resends it), a repeated event_id is a
-- duplicate, and an event no newer than the last applied one is stale.
create or replace function public.apply_membership_changes(p_events jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_member uuid;
  v_seq bigint;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_unknown jsonb := '[]'::jsonb;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 1000 then
    raise exception 'invalid membership events';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    v_seq := (e->>'seq')::bigint;
    if e->>'event_id' is null or v_seq is null or v_seq < 1
       or jsonb_typeof(e->'entitlements') is distinct from 'object'
       or e->>'membership_type' is null then
      raise exception 'invalid membership event';
    end if;

    v_member := null;
    select id into v_member from public.members
      where clubfit_member_id = e->>'member' and status = 'active';
    if v_member is null then
      v_unknown := v_unknown || to_jsonb(e->>'event_id');
      continue;
    end if;

    insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;

    update public.members
      set entitlements = e->'entitlements',
          membership_type = e->>'membership_type',
          entitlements_updated_at = now(),
          membership_seq = v_seq
      where id = v_member and membership_seq < v_seq;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
      continue;
    end if;
    v_applied := v_applied + 1;
  end loop;

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale,
                            'unknown', jsonb_array_length(v_unknown), 'unknown_ids', v_unknown);
end
$$;

revoke all on function public.apply_membership_changes(jsonb) from public, anon, authenticated;
grant execute on function public.apply_membership_changes(jsonb) to service_role;
