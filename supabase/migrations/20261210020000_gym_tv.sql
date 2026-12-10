-- The gym wall TV (Nash, 10 Dec: "thats good build it should be live"; brief BRIEF-gym-wall-tv-2026-12-10.md).
-- /tv on a smart TV, no member login: the server reads everything through tv_snapshot() with its own key.
-- Names on the TV: only members who chose "Show me on the board" and compete (staff and non-competitors never).
-- Birthdays: every member, first name + last initial only, as the sync sends them (Nash: everyone).
--
-- 1. community_goal_progress.today: the gym's member-days on the count's as_of day (gym.month_total gains `today`,
--    Wanda 10 Dec). Optional: an event without it leaves today empty, as before.
-- 2. tv_days: the sync's daily tv.today event (birthdays, all-time visits of linked members). Newest event per day
--    wins; a week is kept. No grant for anyone: reached only through the functions below.
-- 3. tv_announcements: what staff put on the TV (the dashboard edits it through /api/admin/tv/announcements).
-- 4. tv_snapshot(today, now): one read of everything the TV shows. tv_photo_path(photo): a board face, only for a
--    member the TV may show. Server role only.

-- 1. Today's check-ins.
alter table public.community_goal_progress add column today int check (today is null or today >= 0);

create or replace function public.apply_gym_month_totals(p_events jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_month date;
  v_asof date;
  v_days int;
  v_today int;
  v_seq int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_rejected int := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 100 then
    raise exception 'invalid month totals';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    if e->>'event_id' is null or e->>'month' is null or e->>'as_of' is null or e->>'member_days' is null or e->>'seq' is null then
      raise exception 'invalid month total';
    end if;
    v_month := (e->>'month')::date;
    v_asof := (e->>'as_of')::date;
    v_days := (e->>'member_days')::int;
    v_today := (e->>'today')::int;
    v_seq := (e->>'seq')::int;

    -- A count that cannot be right is refused: not the first of a month, a day outside its month, a negative
    -- count, a day later than tomorrow (a bogus future date would pin the month forever), or more today than in
    -- the whole month so far.
    if extract(day from v_month) <> 1
       or extract(year from v_asof) <> extract(year from v_month) or extract(month from v_asof) <> extract(month from v_month)
       or v_days < 0 or v_seq < 1
       or v_today < 0 or v_today > v_days
       or v_asof > public.gym_today() + 1 then
      v_rejected := v_rejected + 1;
      continue;
    end if;

    insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;

    insert into public.community_goal_progress as p (month, member_days, as_of, event_seq, today)
      values (v_month, v_days, v_asof, v_seq, v_today)
      on conflict (month) do update
        set member_days = excluded.member_days, as_of = excluded.as_of, event_seq = excluded.event_seq,
            today = excluded.today, updated_at = now()
        where (excluded.as_of, excluded.event_seq) > (p.as_of, p.event_seq);
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
    else
      v_applied := v_applied + 1;
    end if;
  end loop;

  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale, 'rejected', v_rejected);
end $$;
revoke all on function public.apply_gym_month_totals(jsonb) from public, anon, authenticated;
grant execute on function public.apply_gym_month_totals(jsonb) to service_role;

-- 2. The sync's daily TV numbers. birthdays: [{first, lastInitial}]; all_time: [{memberNumber, visits}].
create table public.tv_days (
  day date primary key,
  birthdays jsonb not null check (jsonb_typeof(birthdays) = 'array' and jsonb_array_length(birthdays) <= 50),
  all_time jsonb not null check (jsonb_typeof(all_time) = 'array' and jsonb_array_length(all_time) <= 2000),
  event_seq int not null default 1 check (event_seq >= 1),
  updated_at timestamptz not null default now()
);
alter table public.tv_days enable row level security;
revoke all on public.tv_days from public, anon, authenticated, service_role;

-- The receiver. p_events: [{event_id, date, seq, birthdays, all_time}], already checked by the route. Answers
-- {applied, duplicate, stale, rejected} as apply_gym_month_totals does.
create or replace function public.apply_tv_today(p_events jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  e jsonb;
  v_day date;
  v_seq int;
  v_rows int;
  v_applied int := 0;
  v_duplicate int := 0;
  v_stale int := 0;
  v_rejected int := 0;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 10 then
    raise exception 'invalid tv days';
  end if;

  for e in select value from jsonb_array_elements(p_events) loop
    if e->>'event_id' is null or e->>'date' is null or e->>'seq' is null
       or jsonb_typeof(e->'birthdays') is distinct from 'array' or jsonb_typeof(e->'all_time') is distinct from 'array' then
      raise exception 'invalid tv day';
    end if;
    v_day := (e->>'date')::date;
    v_seq := (e->>'seq')::int;
    if v_seq < 1 or v_day > public.gym_today() + 1 or v_day < public.gym_today() - 7
       or jsonb_array_length(e->'birthdays') > 50 or jsonb_array_length(e->'all_time') > 2000 then
      v_rejected := v_rejected + 1;
      continue;
    end if;

    insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_duplicate := v_duplicate + 1;
      continue;
    end if;

    insert into public.tv_days as d (day, birthdays, all_time, event_seq)
      values (v_day, e->'birthdays', e->'all_time', v_seq)
      on conflict (day) do update
        set birthdays = excluded.birthdays, all_time = excluded.all_time, event_seq = excluded.event_seq, updated_at = now()
        where excluded.event_seq > d.event_seq;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      v_stale := v_stale + 1;
    else
      v_applied := v_applied + 1;
    end if;
  end loop;

  -- Birthdays are only for their day: keep a week, no more.
  delete from public.tv_days where day < public.gym_today() - 7;
  return jsonb_build_object('applied', v_applied, 'duplicate', v_duplicate, 'stale', v_stale, 'rejected', v_rejected);
end $$;
revoke all on function public.apply_tv_today(jsonb) from public, anon, authenticated;
grant execute on function public.apply_tv_today(jsonb) to service_role;

-- 3. Announcements. image: a picture the app itself serves from /tv/ (a QR code, say) until uploads come.
create table public.tv_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 60),
  body text not null default '' check (char_length(body) <= 240),
  date_line text check (date_line is null or char_length(btrim(date_line)) between 1 and 40),
  image text check (image is null or image ~ '^/tv/[a-z0-9-]{1,60}\.(png|jpg|webp)$'),
  image_label text check (image_label is null or char_length(btrim(image_label)) between 1 and 40),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  sort_order int not null default 0 check (sort_order between 0 and 999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
alter table public.tv_announcements enable row level security;
revoke all on public.tv_announcements from public, anon, authenticated;
grant select, insert, update on public.tv_announcements to service_role;

-- No role deletes from a table directly (project rule): staff remove an announcement through this.
create or replace function public.tv_announcement_delete(p_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.tv_announcements where id = p_id;
  return found;
end $$;
revoke all on function public.tv_announcement_delete(uuid) from public, anon, authenticated;
grant execute on function public.tv_announcement_delete(uuid) to service_role;

alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set', 'challenge_complete', 'fam_bonus', 'display_name_reset', 'profile_photo_remove',
                    'competes_set', 'tv_announcement_save', 'tv_announcement_delete'));

-- 4. The TV's read. A member the TV may show: opted in to the board and competing (never staff or non-competitors).
create or replace function public.tv_shows(p_member uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select m.show_on_leaderboard from public.members m where m.id = p_member), false)
         and public.member_competes(p_member)
$$;
revoke all on function public.tv_shows(uuid) from public, anon, authenticated, service_role;

-- A board for the TV: the top 10 by points (the app's own ranking), opted-in competing members only.
create or replace function public.tv_board(p_season public.seasons, p_week_start date)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with standing as (
    select * from public.week_standings(p_season, p_week_start) where p_week_start is not null
    union all
    select * from public.season_standings(p_season) where p_week_start is null
  ),
  shown as (
    select s.*, rank() over (order by s.points desc, s.sessions desc, s.reached asc nulls last)::int as place
    from standing s where s.opted_in and s.points > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'place', x.place,
           'name', coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           'sessions', x.sessions, 'points', x.points,
           'photo', (select pp.photo_id from public.profile_photos pp where pp.member_id = x.member_id))
         order by x.place, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member')), '[]'::jsonb)
  from shown x join public.members m on m.id = x.member_id
  where x.place <= 10
$$;
revoke all on function public.tv_board(public.seasons, date) from public, anon, authenticated, service_role;

create or replace function public.tv_snapshot(p_today date, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_season public.seasons := public.running_season(p_today);
  v_month date := date_trunc('month', p_today)::date;
  v_goal public.community_goals;
  v_progress public.community_goal_progress;
  v_birthdays jsonb;
  v_all_time jsonb;
begin
  select * into v_goal from public.community_goals where month = v_month;
  select * into v_progress from public.community_goal_progress where month = v_month;
  select d.birthdays into v_birthdays from public.tv_days d where d.day = p_today;
  -- All-time visits change slowly: the newest of the last three days will do while today's is on its way.
  select d.all_time into v_all_time from public.tv_days d where d.day between p_today - 2 and p_today order by d.day desc limit 1;

  return jsonb_build_object(
    'today', p_today,
    'goal', case when v_goal.month is null then null else
      jsonb_build_object('month', v_goal.month, 'target', v_goal.target, 'current', public.month_gym_total(v_month)) end,
    'checkins_today', case when v_progress.as_of = p_today then v_progress.today end,
    'season', case when v_season.id is null then null else
      jsonb_build_object('name', v_season.name, 'ends_on', v_season.ends_on, 'target_sessions', v_season.target_sessions,
                         'target_points', v_season.target_points) end,
    'week', case when v_season.id is null then '[]'::jsonb else
      public.tv_board(v_season, public.season_week_start(v_season, p_today)) end,
    'standings', case when v_season.id is null then '[]'::jsonb else public.tv_board(v_season, null) end,
    'all_time', coalesce((
      select jsonb_agg(jsonb_build_object('place', t.place, 'name', t.name, 'visits', t.visits, 'photo', t.photo) order by t.place, t.name)
      from (
        select rank() over (order by a.visits desc)::int as place, a.visits,
               coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member') as name,
               (select pp.photo_id from public.profile_photos pp where pp.member_id = m.id) as photo
        from jsonb_to_recordset(coalesce(v_all_time, '[]'::jsonb)) as a("memberNumber" text, visits int)
        join public.members m on upper(m.clubfit_member_id) = upper(a."memberNumber")
        where a.visits >= 1 and public.tv_shows(m.id)
      ) t where t.place <= 10), '[]'::jsonb),
    'wins', coalesce((
      select jsonb_agg(jsonb_build_object('name', w.name, 'badge', w.badge, 'photo', w.photo) order by w.earned_at desc)
      from (
        select coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member') as name, b.badge, b.earned_at,
               (select pp.photo_id from public.profile_photos pp where pp.member_id = m.id) as photo
        from public.member_badges b join public.members m on m.id = b.member_id
        where b.earned_at > p_now - interval '7 days' and b.earned_at <= p_now and public.tv_shows(m.id)
        order by b.earned_at desc limit 6
      ) w), '[]'::jsonb),
    'birthdays', coalesce(v_birthdays, '[]'::jsonb),
    'challenge', (
      select jsonb_build_object('week', sm.week, 'title', sm.title, 'body', sm.body, 'points', sm.points,
                                'ends_on', least(sm.unlocks_on + 6, v_season.ends_on))
      from public.season_missions sm
      where sm.season_id = v_season.id and sm.archived_at is null and sm.place = 'challenge'
        and sm.unlocks_on <= p_today and sm.unlocks_on + 6 >= p_today
      order by sm.unlocks_on desc limit 1),
    'announcements', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'date_line', a.date_line,
                                          'image', a.image, 'image_label', a.image_label) order by a.sort_order, a.starts_at)
      from (select * from public.tv_announcements x where x.starts_at <= p_now and x.ends_at > p_now
            order by x.sort_order, x.starts_at limit 5) a), '[]'::jsonb)
  );
end $$;
revoke all on function public.tv_snapshot(date, timestamptz) from public, anon, authenticated;
grant execute on function public.tv_snapshot(date, timestamptz) to service_role;

-- A face on the TV: the stored file's path, only when the TV may show that member.
create or replace function public.tv_photo_path(p_photo uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select pp.path from public.profile_photos pp where pp.photo_id = p_photo and public.tv_shows(pp.member_id)
$$;
revoke all on function public.tv_photo_path(uuid) from public, anon, authenticated;
grant execute on function public.tv_photo_path(uuid) to service_role;
