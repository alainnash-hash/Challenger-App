-- The gym TV's "This week's wins" (Jimmy relaying Nash's live screenshot, 10 Dec): one card a person, not one a badge.
-- A badge backfill had put six of one member's badges on the screen. tv_snapshot is the same as 20261210020000
-- except for the wins: the newest six people, each with their newest badge and a count of the rest ('more').
-- Still only members the TV may show (show_on_leaderboard and competing).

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
      select jsonb_agg(jsonb_build_object('name', w.name, 'badge', w.badge, 'more', w.more, 'photo', w.photo) order by w.earned_at desc, w.name)
      from (
        select p.* from (
          -- One card a person: their newest badge this week (the best of a batch that landed together, the order
          -- my_badges uses for "newest"), and how many more they earned this week.
          select distinct on (m.id)
                 coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member') as name, b.badge, b.earned_at,
                 (count(*) over (partition by m.id) - 1)::int as more,
                 (select pp.photo_id from public.profile_photos pp where pp.member_id = m.id) as photo
          from public.member_badges b join public.members m on m.id = b.member_id
          where b.earned_at > p_now - interval '7 days' and b.earned_at <= p_now and public.tv_shows(m.id)
          order by m.id, b.earned_at desc, public.badge_rank(b.badge) nulls last
        ) p
        order by p.earned_at desc, p.name limit 6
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
