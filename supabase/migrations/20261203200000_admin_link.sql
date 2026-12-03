-- Reception linking from the staff dashboard (phase 2). Contract agreed with
-- ahp-sync (Jimmy, approving for Nash, 2026-12-03): admin link, admin unlink
-- and the link queue, each request idempotent by requestId.

-- One row per admin request id: the first answer is kept and a repeat returns
-- it without doing the work again. Server only (RLS on, no member policies).
create table public.admin_requests (
  request_id uuid primary key,
  action text not null check (action in ('link', 'unlink')),
  member_id uuid,
  response jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_requests enable row level security;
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
    link_issue = null,
    link_checked_at = now()
  where id = p_member_id;

  return jsonb_build_object('state', 'unlinked', 'previous_member_number', v_number,
                            'days_removed', v_days, 'points_reversed', v_points);
end
$$;

revoke all on function public.unlink_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.unlink_member(uuid, uuid) to service_role;
