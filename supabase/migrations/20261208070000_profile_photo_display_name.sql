-- Profile photo + display name (Jimmy's brief from Nash, 7 Dec; Nash: "do the photo and name first").
--
-- Display name = members.nickname (2 to 24 characters, already shown as "nickname, else first name"). Until now a
-- member could write that column directly (the column grant from init.sql), which would skip any check. This file
-- revokes that grant and makes set_display_name() the only way in: trimmed, spaces collapsed, 2 to 24 characters,
-- at least one letter or digit, no blocked word. Every change is kept (old, new, when, who). Staff can reset a name;
-- there is no last-name column, so a reset clears it and the member shows as their first name again.
--
-- Profile photo: the Community photo pipeline. The server re-encodes the upload (which strips its metadata) and puts
-- one 512 px JPEG in the private community-photos bucket at profiles/<photo id>.jpg (no member number or name in it).
-- One row per member; a new photo replaces the row and the old file is queued for deletion, like post photos. The
-- picture is served through the app after profile_photo_access() says the viewer is a linked member.
-- The feed and the boards gain one field per person: avatar (the photo id, or null).

-- ---- 1. The name rule ----
create or replace function public.tidy_display_name(p_name text)
returns text language sql immutable set search_path = ''
as $$
  select nullif(btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]​-‍﻿]', '', 'g'), '\s+', ' ', 'g')), '')
$$;

-- null when the name is fine, else too_short | too_long | no_letters | blocked.
-- "Blocked" looks through spaces, symbols and look-alike digits ("F U C K", "sh1t"). Words that hide inside real names
-- (Cassie, Dickson, Hancock, Nazira) are only blocked as whole words. Two blocked words sit inside real names and
-- words (Jimmy, 7 Dec): "shit" in Yamashita, Kinoshita, Matsushita; "rapist" in therapist. Those pass only when every
-- place the word appears is part of such a name ("Shitherapist" and "Yamashita shit" are still blocked), and "rapist"
-- is also a whole word, so "The Rapist" is blocked while "The Therapist" passes.
create or replace function public.display_name_problem(p_name text)
returns text language plpgsql immutable set search_path = ''
as $$
declare
  v text := public.tidy_display_name(p_name);
  v_flat text;
  v_letters text;
  v_safe text;
  v_words text[];
  v_anywhere constant text[] := array['fuck', 'shit', 'cunt', 'nigg', 'faggot', 'bitch', 'whore', 'slut', 'wanker', 'twat',
    'bastard', 'retard', 'pussy', 'dildo', 'hitler', 'asshole', 'arsehole', 'bollock', 'jizz', 'rapist', 'paedo', 'cocksuck', 'motherf'];
  v_whole constant text[] := array['ass', 'arse', 'dick', 'cock', 'fag', 'coon', 'spic', 'rape', 'tit', 'tits', 'cum', 'sex',
    'anal', 'nazi', 'porn', 'kike', 'penis', 'wank', 'piss', 'prick', 'knob', 'slag', 'hoe', 'boobs', 'rapist', 'rapists'];
  w text;
begin
  if v is null or char_length(v) < 2 then return 'too_short'; end if;
  if char_length(v) > 24 then return 'too_long'; end if;
  -- A letter (any script with upper and lower case, or Chinese, Japanese, Korean) or a digit.
  if not (v ~ '[0-9]' or lower(v) <> upper(v) or v ~ '[぀-ヿ一-鿿가-힯]') then return 'no_letters'; end if;

  v_flat := translate(lower(v), '0134578@$!|', 'oieastbasil');
  v_letters := regexp_replace(v_flat, '[^a-z]', '', 'g');
  foreach w in array v_anywhere loop
    if position(w in v_letters) > 0 then
      v_safe := case w when 'shit' then '[aeiou]shita' when 'rapist' then 'therapist' end;
      if v_safe is null
         or (select count(*) from regexp_matches(v_letters, w, 'g')) > (select count(*) from regexp_matches(v_letters, v_safe, 'g'))
      then return 'blocked'; end if;
    end if;
  end loop;
  v_words := regexp_split_to_array(btrim(regexp_replace(v_flat, '[^a-z]+', ' ', 'g')), ' ');
  if v_words && v_whole then return 'blocked'; end if;
  return null;
end $$;
revoke all on function public.tidy_display_name(text) from public, anon;
grant execute on function public.tidy_display_name(text) to authenticated, service_role;
revoke all on function public.display_name_problem(text) from public, anon;
grant execute on function public.display_name_problem(text) to authenticated, service_role;

-- ---- 2. The trail, and the only ways to change a name ----
create table public.display_name_changes (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.members on delete cascade,
  old_name text,
  new_name text,
  changed_at timestamptz not null default now(),
  changed_by text not null check (char_length(changed_by) between 1 and 100)
);
create index display_name_changes_member on public.display_name_changes (member_id, changed_at desc);
alter table public.display_name_changes enable row level security;
revoke all on public.display_name_changes from public, anon, authenticated;
grant select on public.display_name_changes to service_role;

revoke update (nickname) on public.members from authenticated;

-- The member's own name. An empty name clears it (they show as their first name).
--   {result: saved, name}  |  {result: invalid, reason}  |  {result: not_linked}
create or replace function public.set_display_name(p_name text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_new text := public.tidy_display_name(p_name);
  v_problem text;
  v_old text;
  v_first text;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if v_new is not null then
    v_problem := public.display_name_problem(v_new);
    if v_problem is not null then return jsonb_build_object('result', 'invalid', 'reason', v_problem); end if;
  end if;
  select nickname, first_name into v_old, v_first from public.members where id = v_member for update;
  if v_old is distinct from v_new then
    update public.members set nickname = v_new where id = v_member;
    insert into public.display_name_changes (member_id, old_name, new_name, changed_by) values (v_member, v_old, v_new, 'member');
  end if;
  return jsonb_build_object('result', 'saved', 'name', coalesce(v_new, nullif(btrim(v_first), ''), 'Member'));
end $$;
revoke all on function public.set_display_name(text) from public, anon;
grant execute on function public.set_display_name(text) to authenticated;

-- Staff: back to the first name.  {result: reset | not_found}
create or replace function public.admin_reset_display_name(p_member_number text, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
  v_old text;
begin
  if p_member_number is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    raise exception 'invalid reset arguments';
  end if;
  select id, nickname into v_member, v_old from public.members where clubfit_member_id = p_member_number for update;
  if v_member is null then return jsonb_build_object('result', 'not_found'); end if;
  if v_old is not null then
    update public.members set nickname = null where id = v_member;
    insert into public.display_name_changes (member_id, old_name, new_name, changed_by) values (v_member, v_old, null, 'staff: ' || btrim(p_staff));
  end if;
  return jsonb_build_object('result', 'reset');
end $$;
revoke all on function public.admin_reset_display_name(text, text) from public, anon, authenticated;
grant execute on function public.admin_reset_display_name(text, text) to service_role;

-- ---- 3. Profile photos ----
create table public.profile_photos (
  member_id uuid primary key references public.members on delete cascade,
  photo_id uuid not null unique,
  path text not null unique,
  bytes int not null check (bytes between 1 and 1048576),
  updated_at timestamptz not null default now()
);
alter table public.profile_photos enable row level security;
revoke all on public.profile_photos from public, anon, authenticated;
grant select on public.profile_photos to service_role;

-- The file a row stops pointing at is queued for deletion (a new photo, a removal, a deleted member).
create or replace function public.profile_photo_queue_purge() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' or new.path is distinct from old.path then
    insert into public.storage_purge_queue (path, reason) values (old.path, 'profile photo replaced or removed') on conflict (path) do nothing;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function public.profile_photo_queue_purge() from public, anon, authenticated;
create trigger profile_photos_queue_purge before update or delete on public.profile_photos
  for each row execute function public.profile_photo_queue_purge();

-- The member's own photo, after the server stored the file.  {result: saved, photo} | not_linked | invalid
create or replace function public.set_profile_photo(p_photo_id uuid, p_bytes int)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if p_photo_id is null or p_bytes is null or p_bytes not between 1 and 1048576 then return jsonb_build_object('result', 'invalid'); end if;
  insert into public.profile_photos (member_id, photo_id, path, bytes)
  values (v_member, p_photo_id, 'profiles/' || p_photo_id::text || '.jpg', p_bytes)
  on conflict (member_id) do update set photo_id = excluded.photo_id, path = excluded.path, bytes = excluded.bytes, updated_at = now();
  return jsonb_build_object('result', 'saved', 'photo', p_photo_id);
end $$;
revoke all on function public.set_profile_photo(uuid, int) from public, anon;
grant execute on function public.set_profile_photo(uuid, int) to authenticated;

-- {result: removed | none | not_linked}
create or replace function public.remove_profile_photo()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.profile_photos where member_id = v_member;
  return jsonb_build_object('result', case when found then 'removed' else 'none' end);
end $$;
revoke all on function public.remove_profile_photo() from public, anon;
grant execute on function public.remove_profile_photo() to authenticated;

-- Staff (the admin route audits it).  {result: removed | none | not_found}
create or replace function public.admin_remove_profile_photo(p_member_number text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid;
begin
  select id into v_member from public.members where clubfit_member_id = p_member_number;
  if v_member is null then return jsonb_build_object('result', 'not_found'); end if;
  delete from public.profile_photos where member_id = v_member;
  return jsonb_build_object('result', case when found then 'removed' else 'none' end);
end $$;
revoke all on function public.admin_remove_profile_photo(text) from public, anon, authenticated;
grant execute on function public.admin_remove_profile_photo(text) to service_role;

-- Any linked member may see any member's photo (it shows beside their name); nobody else.
create or replace function public.profile_photo_access(p_photo uuid)
returns table (path text) language sql stable security definer set search_path = ''
as $$
  select pp.path from public.profile_photos pp where pp.photo_id = p_photo and public.current_member_id() is not null
$$;
revoke all on function public.profile_photo_access(uuid) from public, anon;
grant execute on function public.profile_photo_access(uuid) to authenticated;

-- The member's own profile for the You page: {name (what others see), nickname, avatar}, or null when not linked.
create or replace function public.my_profile()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'name', coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
    'nickname', m.nickname,
    'avatar', (select pp.photo_id from public.profile_photos pp where pp.member_id = m.id))
  from public.members m where m.id = public.current_member_id()
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

-- The daily sweep deletes files no row points at: profile photos are rows too.
create or replace function public.photo_orphans(p_grace_minutes int default 60)
returns table (name text)
language sql stable security definer set search_path = ''
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'community-photos'
    and o.created_at < now() - make_interval(mins => greatest(coalesce(p_grace_minutes, 60), 1))
    and not exists (select 1 from public.community_photos ph where o.name in (ph.path, ph.thumb_path))
    and not exists (select 1 from public.profile_photos pp where pp.path = o.name)
    and not exists (select 1 from public.storage_purge_queue q where q.path = o.name and q.done_at is null)
$$;
revoke all on function public.photo_orphans(int) from public, anon, authenticated;
grant execute on function public.photo_orphans(int) to service_role;

-- Staff actions the admin routes claim a requestId for.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove'));

-- ---- 4. The feed: each author's and replier's avatar. As in 20261208060000, plus avatar. ----
drop function public.community_feed(int);
create function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean, reply_count int, replies jsonb,
               photo_id uuid, photo_alt text, photo_state text, badge text, avatar uuid)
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
                       'mine', r.member_id = v_member,
                       'badge', public.member_best_badge(rm.id),
                       'avatar', (select pp.photo_id from public.profile_photos pp where pp.member_id = rm.id)) order by r.created_at)
                     from (select * from public.community_replies r0 where r0.post_id = p.id and r0.hidden_at is null
                           order by r0.created_at desc limit 20) r
                     join public.members rm on rm.id = r.member_id), '[]'::jsonb),
           ph.photo_id, ph.alt, ph.status,
           public.member_best_badge(p.member_id),
           (select pp.photo_id from public.profile_photos pp where pp.member_id = p.member_id)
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

-- ---- 5. The boards. As in 20261206020000, plus avatar. ----
drop function public.leaderboard_season();
drop function public.leaderboard_week(date);
create function public.leaderboard_week(p_week_start date)
returns table (rank int, name text, initial text, sessions int, points int, me boolean, avatar uuid)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons := public.running_season(public.gym_today());
begin
  if v_member is null or v_season.id is null then return; end if;
  return query
    with standing as (
      select * from public.week_standings(v_season, p_week_start) where p_week_start is not null
      union all
      select * from public.season_standings(v_season) where p_week_start is null
    ),
    shown as (
      select s.*, rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last)::int as place
      from standing s where s.opted_in and s.points > 0
    ),
    mine as (
      select s.member_id, s.sessions, s.points,
             case when s.points <= 0 then null else
             (1 + (select count(*) from shown o where o.member_id <> s.member_id and
                    (o.points, o.sessions, -coalesce(o.reached - date '2000-01-01', 0))
                    > (s.points, s.sessions, -coalesce(s.reached - date '2000-01-01', 0))))::int end as place
      from standing s where s.member_id = v_member
    )
    select x.place, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           x.sessions, x.points, x.member_id = v_member,
           (select pp.photo_id from public.profile_photos pp where pp.member_id = x.member_id)
    from (
      select member_id, sessions, points, place from shown where place <= 10
      union
      select member_id, sessions, points, place from mine
    ) x join public.members m on m.id = x.member_id
    order by x.place nulls last, x.member_id = v_member desc;
end $$;
revoke all on function public.leaderboard_week(date) from public, anon;
grant execute on function public.leaderboard_week(date) to authenticated;

create function public.leaderboard_season()
returns table (rank int, name text, initial text, sessions int, points int, me boolean, avatar uuid)
language sql stable security definer set search_path = ''
as $$ select * from public.leaderboard_week(null) $$;
revoke all on function public.leaderboard_season() from public, anon;
grant execute on function public.leaderboard_season() to authenticated;
