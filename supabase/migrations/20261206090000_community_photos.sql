-- Photo posts in the Community tab (Nash, 4 Dec: "for the community tab we should also
-- be able to post photos"). Design: ahp-sync outputs/rewards-connect/DESIGN-community-photos.md.
-- Nash's answers: photos go live straight away (with a switch for approval-first later),
-- a hidden photo is kept 7 days and then purged, the posting screen has a required consent
-- tick, and sharp does the server-side re-encode.
--
-- How it works: the server re-encodes every photo (that strips location and camera data),
-- keeps only the re-encoded copies in a PRIVATE bucket, and serves them through the app's
-- own route after checking the viewer and the post. Members never touch Storage: this file
-- gives the bucket NO policy for members or visitors at all. Original files are never kept.

-- 1. The bucket: private, 1 MB, only the JPEGs the server makes. (On a hosted project the
-- storage schema exists; this only inserts the bucket row and leaves storage.objects alone.)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-photos', 'community-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = array['image/jpeg'];

-- 2. The switch (Nash can change it with one update, no deploy): 'off' = photos live at once,
-- 'first' = a member's first photo waits for staff, 'all' = every photo waits.
alter table public.settings add column photo_approval text not null default 'off'
  check (photo_approval in ('off', 'first', 'all'));

-- 3. One photo per post. status 'held' = waiting for staff (only the poster sees it).
-- paths are '<member id>/<photo id>.jpg' and '...-t.jpg' (a thumbnail); they are built here,
-- never taken from the client. confirmed_at keeps the consent tick as evidence.
create table public.community_photos (
  post_id uuid primary key references public.community_posts on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  photo_id uuid not null unique,
  path text not null,
  thumb_path text not null,
  width int not null check (width between 1 and 4000),
  height int not null check (height between 1 and 4000),
  bytes int not null check (bytes between 1 and 1048576),
  alt text not null check (char_length(alt) between 1 and 160),
  confirmed_at timestamptz not null,
  status text not null default 'live' check (status in ('live', 'held')),
  approved_at timestamptz,
  approved_by text check (approved_by is null or char_length(approved_by) <= 80),
  created_at timestamptz not null default now()
);
create index community_photos_member on public.community_photos (member_id);
create index community_photos_held on public.community_photos (created_at) where status = 'held';
alter table public.community_photos enable row level security;
revoke all on public.community_photos from public, anon, authenticated;
-- No member policy: the feed shows a photo through community_feed(), and the picture itself
-- through the app route that calls community_photo_access().
grant select on public.community_photos to service_role;

-- 4. Files to delete. A file is queued by the trigger below whenever its photo row goes
-- (post deleted, member deleted, unlink, staff, purge); the server drains the queue.
create table public.storage_purge_queue (
  path text primary key,
  reason text not null default 'photo deleted',
  queued_at timestamptz not null default now(),
  done_at timestamptz,
  attempts int not null default 0,
  last_error text
);
alter table public.storage_purge_queue enable row level security;
revoke all on public.storage_purge_queue from public, anon, authenticated;
-- Server only, and only through the functions below (nothing here grants UPDATE or DELETE).

create or replace function public.community_photo_queue_purge() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.storage_purge_queue (path) values (old.path), (old.thumb_path) on conflict (path) do nothing;
  return old;
end $$;
revoke all on function public.community_photo_queue_purge() from public, anon, authenticated;
create trigger community_photos_queue_purge before delete on public.community_photos
  for each row execute function public.community_photo_queue_purge();

-- 5. admin_requests learns the two photo actions (the list is main's, plus these).
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve'));

-- 6. The member's post with a photo. The server has already re-encoded the photo and put the
-- two files in the bucket; this checks them and creates the post and its photo row together.
-- Linked and current members only; the consent tick must be true; at most 3 photo posts an
-- hour and 10 a day, 100 photos live per member. The post itself goes through community_post()
-- (its own limits and mission rules). Returns that function's answer plus
-- photo: {id, state}; or consent_required, limited, photo_limit, no_file, invalid.
create or replace function public.community_post_photo(p_body text, p_mission uuid, p_photo_id uuid, p_alt text,
                                                       p_width int, p_height int, p_bytes int, p_confirmed boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_alt text := btrim(coalesce(p_alt, ''));
  v_path text;
  v_thumb text;
  v_mode text;
  v_status text := 'live';
  v_result jsonb;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_confirmed is not true then return jsonb_build_object('result', 'consent_required'); end if;
  if p_photo_id is null or char_length(v_alt) not between 1 and 160
     or p_width is null or p_width not between 1 and 4000 or p_height is null or p_height not between 1 and 4000
     or p_bytes is null or p_bytes not between 1 and 1048576 then
    return jsonb_build_object('result', 'invalid');
  end if;
  if exists (select 1 from public.community_photos where photo_id = p_photo_id) then
    return jsonb_build_object('result', 'invalid');
  end if;
  if not public.take_rate_limit('community-photo:' || v_member::text, 3, 3600)
     or not public.take_rate_limit('community-photo-day:' || v_member::text, 10, 86400) then
    return jsonb_build_object('result', 'limited');
  end if;
  if (select count(*) from public.community_photos where member_id = v_member) >= 100 then
    return jsonb_build_object('result', 'photo_limit');
  end if;

  -- The files must be there, in this member's own folder (the names are built here).
  v_path := v_member::text || '/' || p_photo_id::text || '.jpg';
  v_thumb := v_member::text || '/' || p_photo_id::text || '-t.jpg';
  if (select count(*) from storage.objects where bucket_id = 'community-photos' and name in (v_path, v_thumb)) <> 2 then
    return jsonb_build_object('result', 'no_file');
  end if;

  v_mode := coalesce((select s.photo_approval from public.settings s limit 1), 'off');
  if v_mode = 'all' or (v_mode = 'first'
     and not exists (select 1 from public.community_photos where member_id = v_member and status = 'live')) then
    v_status := 'held';
  end if;

  v_result := public.community_post(p_body, p_mission);
  if v_result->>'result' is distinct from 'posted' then return v_result; end if;

  insert into public.community_photos (post_id, member_id, photo_id, path, thumb_path, width, height, bytes, alt, confirmed_at, status)
    values ((v_result->>'id')::uuid, v_member, p_photo_id, v_path, v_thumb, p_width, p_height, p_bytes, v_alt, now(), v_status);
  return v_result || jsonb_build_object('photo', jsonb_build_object('id', p_photo_id, 'state', v_status));
end $$;
revoke all on function public.community_post_photo(text, uuid, uuid, text, int, int, int, boolean) from public, anon;
grant execute on function public.community_post_photo(text, uuid, uuid, text, int, int, int, boolean) to authenticated;

-- 7. May this member look at this photo? A linked member, a post that is not hidden, and a
-- photo that is live (or the member's own while it waits). The server asks this with the
-- member's own session, then fetches the file; nobody else is ever told which files exist.
create or replace function public.community_photo_access(p_photo uuid)
returns table (path text, thumb_path text)
language sql stable security definer set search_path = ''
as $$
  select ph.path, ph.thumb_path
  from public.community_photos ph
  join public.community_posts p on p.id = ph.post_id
  where ph.photo_id = p_photo
    and public.current_member_id() is not null
    and p.hidden_at is null
    and (ph.status = 'live' or ph.member_id = public.current_member_id())
$$;
revoke all on function public.community_photo_access(uuid) from public, anon;
grant execute on function public.community_photo_access(uuid) to authenticated;

-- A member takes the photo off their own post (the post's words stay). The file is queued.
create or replace function public.community_remove_photo(p_photo uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.community_photos where photo_id = p_photo and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'removed' else 'not_found' end);
end $$;
revoke all on function public.community_remove_photo(uuid) from public, anon;
grant execute on function public.community_remove_photo(uuid) to authenticated;

-- 8. The feed carries each post's photo: photo_id and alt, and photo_state ('live', or 'held'
-- for the poster only). Others see a held photo's post without the photo. Its columns change,
-- so it is dropped and created; everything else is as in 20261205090000.
drop function public.community_feed(int);
create function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean, reply_count int, replies jsonb,
               photo_id uuid, photo_alt text, photo_state text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then return; end if;
  return query
    select p.id,
           coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           p.created_at, p.body, sm.title,
           (select count(*)::int from public.high_fives h where h.post_id = p.id),
           p.member_id = v_member,
           exists (select 1 from public.high_fives h where h.post_id = p.id and h.member_id = v_member),
           (select count(*)::int from public.community_replies r where r.post_id = p.id and r.hidden_at is null),
           coalesce((select jsonb_agg(jsonb_build_object(
                       'id', r.id,
                       'name', coalesce(nullif(btrim(rm.nickname), ''), nullif(btrim(rm.first_name), ''), 'Member'),
                       'initial', upper(left(coalesce(nullif(btrim(rm.nickname), ''), nullif(btrim(rm.first_name), ''), 'M'), 1)),
                       'posted_at', r.created_at,
                       'body', r.body,
                       'mine', r.member_id = v_member) order by r.created_at)
                     from (select * from public.community_replies r0 where r0.post_id = p.id and r0.hidden_at is null
                           order by r0.created_at desc limit 20) r
                     join public.members rm on rm.id = r.member_id), '[]'::jsonb),
           ph.photo_id, ph.alt, ph.status
    from public.community_posts p
    join public.members m on m.id = p.member_id
    left join public.season_missions sm on sm.id = p.mission_id
    left join public.community_photos ph on ph.post_id = p.id and (ph.status = 'live' or ph.member_id = v_member)
    where p.hidden_at is null
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;
revoke all on function public.community_feed(int) from public, anon;
grant execute on function public.community_feed(int) to authenticated;

-- 9. Unlink (as in 20261204210000) also removes the member's photos, so a wrongly linked
-- account shows none (the files are queued by the trigger). Everything else is unchanged.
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

  -- Workout points, per workout (source <member>:<workout>).
  for r in
    select split_part(source_id, '#', 1) as workout_source, sum(amount) as total
    from public.points_ledger
    where member_id = p_member_id and source_type = 'workout'
    group by 1
    having sum(amount) <> 0
  loop
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (p_member_id, -r.total, 'Membership unlinked', 'workout', r.workout_source || '#unlink-' || p_request_id::text)
    on conflict (source_type, source_id) do nothing;
    v_points := v_points + r.total;
  end loop;

  delete from public.workout_assignments where member_id = p_member_id;
  delete from public.community_photos where member_id = p_member_id;
  delete from public.attendance_days where member_id = p_member_id;
  get diagnostics v_days = row_count;

  update public.members set
    clubfit_member_id = null,
    status = 'pending_link',
    first_name = null,
    membership_type = null,
    entitlements = '{}'::jsonb,
    entitlements_updated_at = null,
    linked_at = null,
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

-- 10. Staff (service_role only, through the admin routes).
-- Delete a photo now (the post's words stay); audited; the file is queued.
create or replace function public.admin_photo_delete(p_photo uuid, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  if p_photo is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    raise exception 'invalid photo delete arguments';
  end if;
  delete from public.community_photos where photo_id = p_photo;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'not_found'); end if;
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (btrim(p_staff), 'community.delete_photo', 'community_photo', p_photo::text, '{}'::jsonb);
  return jsonb_build_object('result', 'deleted');
end $$;

-- Let a held photo go live (approval-first mode).
create or replace function public.admin_photo_approve(p_photo uuid, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_state text;
begin
  if p_photo is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    raise exception 'invalid photo approve arguments';
  end if;
  select status into v_state from public.community_photos where photo_id = p_photo for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if v_state = 'live' then return jsonb_build_object('result', 'already'); end if;
  update public.community_photos set status = 'live', approved_at = now(), approved_by = btrim(p_staff) where photo_id = p_photo;
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (btrim(p_staff), 'community.approve_photo', 'community_photo', p_photo::text, '{}'::jsonb);
  return jsonb_build_object('result', 'approved');
end $$;

-- Where the full-size file is, so staff can look at any photo (hidden or waiting included).
create or replace function public.admin_photo_path(p_photo uuid)
returns table (path text)
language sql stable security definer set search_path = ''
as $$ select ph.path from public.community_photos ph where ph.photo_id = p_photo $$;

-- Purge: the photo files of posts hidden for p_days or more (7 by Nash's answer). The rows
-- are deleted here, so the trigger queues their files. Returns how many.
create or replace function public.photo_purge_hidden(p_days int default 7)
returns int language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  if p_days is null or p_days not between 1 and 365 then raise exception 'invalid purge days'; end if;
  delete from public.community_photos ph using public.community_posts p
    where p.id = ph.post_id and p.hidden_at is not null and p.hidden_at < now() - make_interval(days => p_days);
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- The queue: what is waiting to be deleted from the bucket, marking one batch done or failed
-- (10 failed attempts and it stops being offered), and forgetting old finished rows.
create or replace function public.photo_purge_pending(p_limit int default 100)
returns table (path text)
language sql stable security definer set search_path = ''
as $$
  select q.path from public.storage_purge_queue q where q.done_at is null and q.attempts < 10
  order by q.queued_at limit least(greatest(coalesce(p_limit, 100), 1), 500)
$$;

create or replace function public.photo_purge_mark(p_paths text[], p_ok boolean, p_error text default null)
returns int language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  if p_paths is null then return 0; end if;
  if p_ok then
    update public.storage_purge_queue set done_at = now() where path = any (p_paths) and done_at is null;
  else
    update public.storage_purge_queue set attempts = attempts + 1, last_error = left(coalesce(p_error, 'failed'), 200)
      where path = any (p_paths) and done_at is null;
  end if;
  get diagnostics v_rows = row_count;
  delete from public.storage_purge_queue where done_at < now() - interval '30 days';
  return v_rows;
end $$;

-- Files in the bucket that no photo row points at (a failed post, say), older than p_grace
-- minutes so a photo being posted right now is never touched; files already queued are left
-- to the queue. The server deletes what this lists.
create or replace function public.photo_orphans(p_grace_minutes int default 60)
returns table (name text)
language sql stable security definer set search_path = ''
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'community-photos'
    and o.created_at < now() - make_interval(mins => greatest(coalesce(p_grace_minutes, 60), 1))
    and not exists (select 1 from public.community_photos ph where o.name in (ph.path, ph.thumb_path))
    and not exists (select 1 from public.storage_purge_queue q where q.path = o.name and q.done_at is null)
$$;

revoke all on function public.admin_photo_delete(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_photo_delete(uuid, text) to service_role;
revoke all on function public.admin_photo_approve(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_photo_approve(uuid, text) to service_role;
revoke all on function public.admin_photo_path(uuid) from public, anon, authenticated;
grant execute on function public.admin_photo_path(uuid) to service_role;
revoke all on function public.photo_purge_hidden(int) from public, anon, authenticated;
grant execute on function public.photo_purge_hidden(int) to service_role;
revoke all on function public.photo_purge_pending(int) from public, anon, authenticated;
grant execute on function public.photo_purge_pending(int) to service_role;
revoke all on function public.photo_purge_mark(text[], boolean, text) from public, anon, authenticated;
grant execute on function public.photo_purge_mark(text[], boolean, text) to service_role;
revoke all on function public.photo_orphans(int) from public, anon, authenticated;
grant execute on function public.photo_orphans(int) to service_role;
