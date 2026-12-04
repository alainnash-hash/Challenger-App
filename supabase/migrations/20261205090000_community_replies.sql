-- Comments on Community posts (Nash, 4 Dec: "if theres a comment it should
-- just show there in the feed"). Same pattern as posts: no table access for
-- members; a member writes through community_reply() and reads through
-- community_feed(), which shows people only by nickname or first name.

create table public.community_replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now(),
  -- Staff can hide a comment, like a post.
  hidden_at timestamptz,
  hidden_by text
);
create index community_replies_post on public.community_replies (post_id, created_at) where hidden_at is null;
create index community_replies_member on public.community_replies (member_id);

alter table public.community_replies enable row level security;
revoke all on public.community_replies from public, anon, authenticated;
-- No member policy: comments are read only through community_feed().
grant select on public.community_replies to service_role;

-- A comment on a visible post. Rate limited here, since members can call it directly.
create or replace function public.community_reply(p_post uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_body text := regexp_replace(coalesce(p_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_id uuid;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if char_length(v_body) not between 1 and 300 then return jsonb_build_object('result', 'invalid'); end if;
  if not exists (select 1 from public.community_posts where id = p_post and hidden_at is null) then
    return jsonb_build_object('result', 'not_found');
  end if;
  if not public.take_rate_limit('community-reply:' || v_member::text, 10, 60)
     or not public.take_rate_limit('community-reply-day:' || v_member::text, 60, 86400) then
    return jsonb_build_object('result', 'limited');
  end if;
  insert into public.community_replies (post_id, member_id, body) values (p_post, v_member, v_body) returning id into v_id;
  return jsonb_build_object('result', 'replied', 'id', v_id);
end $$;

-- Deletes the member's own comment.
create or replace function public.community_delete_reply(p_reply uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.community_replies where id = p_reply and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'deleted' else 'not_found' end);
end $$;

-- Staff hiding a comment from the dashboard gets a requestId, like hiding a post.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive', 'workout_create', 'workout_archive'));

-- Staff hide a comment (server only).
create or replace function public.community_hide_reply(p_reply uuid, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_rows int;
begin
  if p_reply is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    raise exception 'invalid hide arguments';
  end if;
  update public.community_replies set hidden_at = now(), hidden_by = btrim(p_staff) where id = p_reply and hidden_at is null;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'not_found'); end if;
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (btrim(p_staff), 'community.hide_reply', 'community_reply', p_reply::text, '{}'::jsonb);
  return jsonb_build_object('result', 'hidden');
end $$;

-- The feed now carries each post's visible comments (oldest first, up to 20)
-- and how many there are. Its columns change, so it is dropped and created.
drop function public.community_feed(int);
create function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean, reply_count int, replies jsonb)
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
                     join public.members rm on rm.id = r.member_id), '[]'::jsonb)
    from public.community_posts p
    join public.members m on m.id = p.member_id
    left join public.season_missions sm on sm.id = p.mission_id
    where p.hidden_at is null
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

revoke all on function public.community_reply(uuid, text) from public, anon;
grant execute on function public.community_reply(uuid, text) to authenticated;
revoke all on function public.community_delete_reply(uuid) from public, anon;
grant execute on function public.community_delete_reply(uuid) to authenticated;
revoke all on function public.community_feed(int) from public, anon;
grant execute on function public.community_feed(int) to authenticated;
revoke all on function public.community_hide_reply(uuid, text) from public, anon, authenticated;
grant execute on function public.community_hide_reply(uuid, text) to service_role;
