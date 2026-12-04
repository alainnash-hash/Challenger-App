-- Summer Survivor and a real Community feed (design: docs/superpowers/specs/
-- 2026-12-04-summer-survivor-design.md, approved by Nash 4 Dec; rules:
-- ahp-sync outputs/rewards-connect/SUMMER-SURVIVOR-RULES-2026-12-04.md).
--
-- Members read their own rows. Every write goes through one security definer
-- function per action, called with the member's own session: it finds the
-- member with current_member_id(), checks the season, the dates (in the gym's
-- time zone) and the caps, and writes the row and its points in one step.
-- Points go in the append-only ledger with a unique source, so nothing can be
-- awarded twice. Reviewed by Jimmy (C1, H1-H2, M1, L1-L8 of his 4 Dec review).

-- The gym is in Melbourne (same offsets as Sydney, but the right name; L3).
update public.settings set timezone = 'Australia/Melbourne' where timezone = 'Australia/Sydney';

-- New functions are not executable by anyone until granted (L8).
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

-- Seasons. Every number lives here, not in code.
create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  label text not null,
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on + 7),
  target_sessions int not null check (target_sessions > 0),
  -- Null until Nash decides it: the app says "Survivor reward: coming soon".
  reward_text text,
  away_per_week int not null check (away_per_week >= 0),
  holiday_weeks_max int not null check (holiday_weeks_max >= 0),
  -- The ledger has no zero rows (L2).
  mission_points int not null check (mission_points > 0),
  share_points int not null check (share_points > 0)
);

create table public.season_missions (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons on delete cascade,
  week int not null check (week > 0),
  title text not null,
  body text not null,
  place text not null check (place in ('app', 'gym')),
  -- Shown instead to members whose plan has no Recovery Room (week 4).
  alt_title text,
  alt_body text,
  -- The Monday the mission's season week starts.
  unlocks_on date not null,
  unique (season_id, week)
);

create table public.season_members (
  season_id uuid not null references public.seasons on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (season_id, member_id)
);

create table public.holiday_weeks (
  season_id uuid not null references public.seasons on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  week_start date not null,
  primary key (season_id, member_id, week_start)
);

create table public.away_workouts (
  member_id uuid not null references public.members on delete cascade,
  local_date date not null,
  workout text not null check (workout in ('run', 'walk', 'swim', 'ride', 'home', 'other')),
  created_at timestamptz not null default now(),
  primary key (member_id, local_date)
);

create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  mission_id uuid references public.season_missions on delete set null,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  -- Staff can hide a post (H2); hidden posts never reach the feed.
  hidden_at timestamptz,
  hidden_by text
);
create index community_posts_visible on public.community_posts (created_at desc) where hidden_at is null;
create index community_posts_member on public.community_posts (member_id, created_at desc);
create index community_posts_mission on public.community_posts (mission_id);

create table public.mission_completions (
  member_id uuid not null references public.members on delete cascade,
  mission_id uuid not null references public.season_missions on delete cascade,
  completed_on date not null,
  post_id uuid references public.community_posts on delete set null,
  created_at timestamptz not null default now(),
  primary key (member_id, mission_id)
);
create index mission_completions_mission on public.mission_completions (mission_id);

create table public.share_claims (
  member_id uuid not null references public.members on delete cascade,
  week_start date not null,
  created_at timestamptz not null default now(),
  primary key (member_id, week_start)
);

create table public.high_fives (
  post_id uuid not null references public.community_posts on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, member_id)
);
create index high_fives_member on public.high_fives (member_id);

-- Access: RLS on everywhere; members read their own rows (seasons and missions
-- are the same for everyone); nobody writes these tables directly.
alter table public.seasons enable row level security;
alter table public.season_missions enable row level security;
alter table public.season_members enable row level security;
alter table public.holiday_weeks enable row level security;
alter table public.away_workouts enable row level security;
alter table public.community_posts enable row level security;
alter table public.mission_completions enable row level security;
alter table public.share_claims enable row level security;
alter table public.high_fives enable row level security;

revoke all on public.seasons, public.season_missions, public.season_members, public.holiday_weeks,
  public.away_workouts, public.community_posts, public.mission_completions, public.share_claims,
  public.high_fives from public, anon, authenticated;

create policy "members read seasons" on public.seasons for select to authenticated using (true);
create policy "members read season missions" on public.season_missions for select to authenticated using (true);
create policy "member reads own season membership" on public.season_members
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own holiday weeks" on public.holiday_weeks
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own away workouts" on public.away_workouts
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own mission completions" on public.mission_completions
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own share claims" on public.share_claims
  for select to authenticated using (member_id = (select public.current_member_id()));
-- community_posts and high_fives: no policy; the feed is read through community_feed().

grant select on public.seasons to authenticated;
grant select on public.season_missions to authenticated;
grant select on public.season_members to authenticated;
grant select on public.holiday_weeks to authenticated;
grant select on public.away_workouts to authenticated;
grant select on public.mission_completions to authenticated;
grant select on public.share_claims to authenticated;
grant select on public.seasons to service_role;
grant select on public.season_missions to service_role;
grant select on public.season_members to service_role;
grant select on public.holiday_weeks to service_role;
grant select on public.away_workouts to service_role;
grant select on public.community_posts to service_role;
grant select on public.mission_completions to service_role;
grant select on public.share_claims to service_role;
grant select on public.high_fives to service_role;

-- Helpers (not callable by members directly).
create or replace function public.gym_today() returns date
language sql stable security definer set search_path = ''
as $$ select (now() at time zone (select s.timezone from public.settings s limit 1))::date $$;

create or replace function public.running_season(p_today date) returns public.seasons
language sql stable security definer set search_path = ''
as $$ select * from public.seasons where ends_on >= p_today order by starts_on limit 1 $$;

-- The Monday that starts the season week holding p_today. Worked out from the
-- season, never date_trunc (which follows the session time zone a client can
-- set); the season's final day belongs to its last week (M1).
create or replace function public.season_week_start(p_season public.seasons, p_today date) returns date
language sql immutable security definer set search_path = ''
as $$ select p_season.starts_on + 7 * least((p_today - p_season.starts_on) / 7, (p_season.ends_on - p_season.starts_on) / 7 - 1) $$;

-- A lapsed membership (membership.changed sent current = false) gets no
-- Survivor actions; snapshots from before that flag existed count as current (L7).
create or replace function public.member_current(p_member uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select not coalesce((select m.entitlements @> '{"current": false}'::jsonb from public.members m where m.id = p_member), false) $$;

revoke all on function public.gym_today() from public, anon, authenticated;
revoke all on function public.running_season(date) from public, anon, authenticated;
revoke all on function public.season_week_start(public.seasons, date) from public, anon, authenticated;
revoke all on function public.member_current(uuid) from public, anon, authenticated;

-- Join the season (allowed before it starts, not after it ends).
create or replace function public.survivor_join()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_season public.seasons;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(public.gym_today());
  if v_season.id is null then return jsonb_build_object('result', 'not_running'); end if;
  insert into public.season_members (season_id, member_id) values (v_season.id, v_member) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'joined' else 'already' end);
end $$;

-- Marks this week's gym mission done today (honour system for launch).
create or replace function public.survivor_mark_gym_mission(p_mission uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_mission public.season_missions;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < v_season.starts_on then return jsonb_build_object('result', 'not_running'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id;
  if v_mission.id is null or v_mission.unlocks_on <> public.season_week_start(v_season, v_today) then
    return jsonb_build_object('result', 'not_this_week');
  end if;
  if v_mission.place <> 'gym' then return jsonb_build_object('result', 'not_gym'); end if;
  insert into public.mission_completions (member_id, mission_id, completed_on) values (v_member, v_mission.id, v_today)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, v_season.mission_points, 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
  return jsonb_build_object('result', 'done');
end $$;

-- A Community post; with a mission, it also completes this week's app mission.
-- Rate limited here too, since members can call it directly (H1).
create or replace function public.community_post(p_body text, p_mission uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  -- Trims every kind of space, so a post of only spaces or line breaks is refused (L4).
  v_body text := regexp_replace(coalesce(p_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  v_post uuid;
  v_season public.seasons;
  v_mission public.season_missions;
  v_rows int;
  v_mission_result text;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if char_length(v_body) not between 1 and 500 then return jsonb_build_object('result', 'invalid'); end if;
  if not public.take_rate_limit('community-post:' || v_member::text, 5, 60)
     or not public.take_rate_limit('community-post-day:' || v_member::text, 30, 86400) then
    return jsonb_build_object('result', 'limited');
  end if;

  if p_mission is not null then
    v_season := public.running_season(v_today);
    select * into v_mission from public.season_missions where id = p_mission and season_id = v_season.id;
    if v_season.id is null or v_today < v_season.starts_on or v_mission.id is null
       or v_mission.unlocks_on <> public.season_week_start(v_season, v_today) or v_mission.place <> 'app' then
      v_mission_result := 'not_this_week';
    elsif not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
      v_mission_result := 'not_joined';
    elsif not public.member_current(v_member) then
      v_mission_result := 'not_current';
    end if;
  end if;

  insert into public.community_posts (member_id, mission_id, body)
    values (v_member, case when p_mission is not null and v_mission_result is null then v_mission.id end, v_body)
    returning id into v_post;

  if p_mission is not null and v_mission_result is null then
    insert into public.mission_completions (member_id, mission_id, completed_on, post_id)
      values (v_member, v_mission.id, v_today, v_post) on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_mission_result := 'already';
    else
      insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
        values (v_member, v_season.mission_points, 'Survivor mission', 'season_mission', v_member::text || ':' || v_mission.id::text);
      v_mission_result := 'done';
    end if;
  end if;

  return jsonb_build_object('result', 'posted', 'id', v_post) ||
    case when v_mission_result is null then '{}'::jsonb else jsonb_build_object('mission', v_mission_result) end;
end $$;

create or replace function public.community_high_five(p_post uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.take_rate_limit('community-high-five:' || v_member::text, 60, 60) then
    return jsonb_build_object('result', 'limited');
  end if;
  if not exists (select 1 from public.community_posts where id = p_post and hidden_at is null) then
    return jsonb_build_object('result', 'not_found');
  end if;
  delete from public.high_fives where post_id = p_post and member_id = v_member;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then return jsonb_build_object('result', 'off'); end if;
  insert into public.high_fives (post_id, member_id) values (p_post, v_member) on conflict do nothing;
  return jsonb_build_object('result', 'on');
end $$;

-- Deletes the member's own post. Mission points already earned stay.
create or replace function public.community_delete_post(p_post uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.community_posts where id = p_post and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'deleted' else 'not_found' end);
end $$;

-- Staff hide a post from the dashboard, through an admin endpoint (H2).
create or replace function public.community_hide_post(p_post uuid, p_staff text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_rows int;
begin
  if p_post is null or p_staff is null or char_length(btrim(p_staff)) not between 1 and 80 then
    raise exception 'invalid hide arguments';
  end if;
  update public.community_posts set hidden_at = now(), hidden_by = btrim(p_staff) where id = p_post and hidden_at is null;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'not_found'); end if;
  insert into public.admin_audit (staff_name, action, target_type, target_id, details)
    values (btrim(p_staff), 'community.hide_post', 'community_post', p_post::text, '{}'::jsonb);
  return jsonb_build_object('result', 'hidden');
end $$;

-- Holiday mode for this week. At most holiday_weeks_max weeks a season; it
-- can be switched off only while no away workout is logged this week.
create or replace function public.survivor_set_holiday(p_on boolean)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_used int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_on is null then return jsonb_build_object('result', 'invalid'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < v_season.starts_on then return jsonb_build_object('result', 'not_running'); end if;
  -- One change at a time per member, so the caps hold (L1).
  perform 1 from public.season_members where season_id = v_season.id and member_id = v_member for update;
  if not found then return jsonb_build_object('result', 'not_joined'); end if;
  v_week := public.season_week_start(v_season, v_today);
  if p_on then
    if exists (select 1 from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week) then
      return jsonb_build_object('result', 'on');
    end if;
    select count(*) into v_used from public.holiday_weeks where season_id = v_season.id and member_id = v_member;
    if v_used >= v_season.holiday_weeks_max then return jsonb_build_object('result', 'limit'); end if;
    insert into public.holiday_weeks (season_id, member_id, week_start) values (v_season.id, v_member, v_week) on conflict do nothing;
    return jsonb_build_object('result', 'on');
  end if;
  if exists (select 1 from public.away_workouts where member_id = v_member and local_date between v_week and v_week + 6) then
    return jsonb_build_object('result', 'in_use');
  end if;
  delete from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week;
  return jsonb_build_object('result', 'off');
end $$;

-- An away workout today, while holiday mode is on this week (honour system).
create or replace function public.survivor_log_away(p_workout text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_count int;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if p_workout is null or p_workout not in ('run', 'walk', 'swim', 'ride', 'home', 'other') then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < v_season.starts_on then return jsonb_build_object('result', 'not_running'); end if;
  perform 1 from public.season_members where season_id = v_season.id and member_id = v_member for update;
  if not found then return jsonb_build_object('result', 'not_joined'); end if;
  v_week := public.season_week_start(v_season, v_today);
  if not exists (select 1 from public.holiday_weeks where season_id = v_season.id and member_id = v_member and week_start = v_week) then
    return jsonb_build_object('result', 'holiday_off');
  end if;
  -- The final day belongs to week 7, so its week runs eight days.
  select count(*) into v_count from public.away_workouts
    where member_id = v_member and local_date >= v_week and local_date <= least(v_season.ends_on, v_week + 6 + case when v_week + 7 = v_season.ends_on then 1 else 0 end);
  if v_count >= v_season.away_per_week then return jsonb_build_object('result', 'limit'); end if;
  insert into public.away_workouts (member_id, local_date, workout) values (v_member, v_today, p_workout) on conflict do nothing;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'logged' else 'already' end);
end $$;

-- "Share to your story": points when the member says they shared, once a week.
create or replace function public.survivor_claim_share()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons;
  v_week date;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  v_season := public.running_season(v_today);
  if v_season.id is null or v_today < v_season.starts_on then return jsonb_build_object('result', 'not_running'); end if;
  if not exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member) then
    return jsonb_build_object('result', 'not_joined');
  end if;
  v_week := public.season_week_start(v_season, v_today);
  insert into public.share_claims (member_id, week_start) values (v_member, v_week) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already'); end if;
  insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
    values (v_member, v_season.share_points, 'Shared to your story', 'story_share', v_member::text || ':' || v_week::text);
  return jsonb_build_object('result', 'claimed');
end $$;

-- The Community feed for a linked member. Other members appear only by their
-- nickname, else their first name; nothing else about them is returned.
create or replace function public.community_feed(p_limit int default 50)
returns table (id uuid, name text, initial text, posted_at timestamptz, body text, mission_title text,
               high_fives int, mine boolean, high_fived boolean)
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
           exists (select 1 from public.high_fives h where h.post_id = p.id and h.member_id = v_member)
    from public.community_posts p
    join public.members m on m.id = p.member_id
    left join public.season_missions sm on sm.id = p.mission_id
    where p.hidden_at is null
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 100);
end $$;

-- Members call these with their own session.
revoke all on function public.survivor_join() from public, anon;
grant execute on function public.survivor_join() to authenticated;
revoke all on function public.survivor_mark_gym_mission(uuid) from public, anon;
grant execute on function public.survivor_mark_gym_mission(uuid) to authenticated;
revoke all on function public.community_post(text, uuid) from public, anon;
grant execute on function public.community_post(text, uuid) to authenticated;
revoke all on function public.community_high_five(uuid) from public, anon;
grant execute on function public.community_high_five(uuid) to authenticated;
revoke all on function public.community_delete_post(uuid) from public, anon;
grant execute on function public.community_delete_post(uuid) to authenticated;
revoke all on function public.survivor_set_holiday(boolean) from public, anon;
grant execute on function public.survivor_set_holiday(boolean) to authenticated;
revoke all on function public.survivor_log_away(text) from public, anon;
grant execute on function public.survivor_log_away(text) to authenticated;
revoke all on function public.survivor_claim_share() from public, anon;
grant execute on function public.survivor_claim_share() to authenticated;
revoke all on function public.community_feed(int) from public, anon;
grant execute on function public.community_feed(int) to authenticated;
-- Staff only, through the server.
revoke all on function public.community_hide_post(uuid, text) from public, anon, authenticated;
grant execute on function public.community_hide_post(uuid, text) to service_role;

-- The season and its missions (rules v1; Nash may tweak mission text later).
insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, reward_text,
                            away_per_week, holiday_weeks_max, mission_points, share_points)
values ('summer-survivor-2026', 'Summer Survivor', 'Summer season', '2026-12-07', '2027-01-25', 12, null, 3, 2, 40, 10);

insert into public.season_missions (season_id, week, title, body, place, alt_title, alt_body, unlocks_on)
select s.id, m.week, m.title, m.body, m.place, m.alt_title, m.alt_body, m.unlocks_on::date
from public.seasons s, (values
  (1, 'Your summer training song', 'Post your go-to training song in Community for the AHP summer playlist.', 'app', null, null, '2026-12-07'),
  (2, 'A summer recipe', 'Share a summer recipe in Community for the gym recipe book. It goes out to everyone at the end.', 'app', null, null, '2026-12-14'),
  (3, 'The gobble squat', 'Christmas week: do the gobble squat challenge in the gym.', 'gym', null, null, '2026-12-21'),
  (4, 'Recover like a pro', 'Do one Recovery Room session this week.', 'gym', 'Do a 10-minute mobility routine', 'Do a 10-minute mobility routine in the gym this week.', '2026-12-28'),
  (5, 'Bring a friend', 'Train with a friend at the gym this week (guest pass).', 'gym', null, null, '2027-01-04'),
  (6, 'PB week', 'Attempt a personal best in the gym this week.', 'gym', null, null, '2027-01-11'),
  (7, 'What Survivor meant to me', 'Post a short story in Community about your Summer Survivor.', 'app', null, null, '2027-01-18')
) as m(week, title, body, place, alt_title, alt_body, unlocks_on)
where s.slug = 'summer-survivor-2026';
