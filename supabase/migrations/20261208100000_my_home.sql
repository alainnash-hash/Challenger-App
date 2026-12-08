-- Home and Missions in one call (live load test, 8 Dec: 25 members opening the app at once queued for ~45-55 s on
-- Vercel while Supabase answered every request; Nash: "lets do 2 first", then the Home summary call, Jimmy, 8 Dec).
-- getMemberProgress made 16 reads per page (plus 2 for workouts); this returns the same rows in one answer.
--
-- security invoker: it runs as the signed-in member, so row level security limits every read to their own rows,
-- exactly as the separate reads did. The three helpers it calls (my_points_balance, my_season_points, i_compete)
-- are the same ones the app called before. Same columns, order and limits as the reads it replaces
-- (src/lib/member/progress.server.ts). No table, row or permission changes.
create or replace function public.my_home(p_season_from date, p_ledger_since timestamptz, p_ledger_sources text[])
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'member', (select to_jsonb(m) from (
        select id, first_name, nickname, status, link_issue, entitlements, clubfit_member_id, backfilled_at
        from public.members where auth_user_id = auth.uid()) m),
    'settings', (select to_jsonb(s) from public.settings s limit 1),
    'days', coalesce((select jsonb_agg(to_jsonb(d) order by d.local_date desc) from (
        select local_date, kinds from public.attendance_days order by local_date desc limit 1000) d), '[]'::jsonb),
    'balance', public.my_points_balance(),
    'season', (select to_jsonb(s) || jsonb_build_object('season_missions', coalesce((
          select jsonb_agg(to_jsonb(sm)) from (
            select id, week, title, body, place, alt_title, alt_body, unlocks_on, points, proof
            from public.season_missions where season_id = s.id) sm), '[]'::jsonb))
        from (select * from public.seasons where ends_on >= p_season_from order by starts_on limit 1) s),
    'joined', coalesce((select jsonb_agg(to_jsonb(j)) from (select season_id, singlet_size from public.season_members) j), '[]'::jsonb),
    'away', coalesce((select jsonb_agg(to_jsonb(a) order by a.local_date desc) from (
        select local_date from public.away_workouts order by local_date desc limit 400) a), '[]'::jsonb),
    'completions', coalesce((select jsonb_agg(to_jsonb(c)) from (
        select mission_id, completed_on, result_seconds from public.mission_completions) c), '[]'::jsonb),
    'holiday', coalesce((select jsonb_agg(to_jsonb(h)) from public.holiday_weeks h), '[]'::jsonb),
    'shares', coalesce((select jsonb_agg(to_jsonb(sc) order by sc.week_start desc) from (
        select week_start from public.share_claims order by week_start desc limit 100) sc), '[]'::jsonb),
    -- Archived workouts are hidden by row level security, then the first 50 (as the old inner-join read).
    'assigned', coalesce((select jsonb_agg(jsonb_build_object('completed_at', x.completed_at, 'workouts', x.workout)) from (
        select wa.completed_at, w.workout from public.workout_assignments wa
        join lateral (select jsonb_build_object('id', w.id, 'title', w.title, 'coach_name', w.coach_name, 'note', w.note,
            'due_on', w.due_on, 'points', w.points, 'workout_exercises', coalesce((select jsonb_agg(to_jsonb(e)) from (
              select position, name, detail from public.workout_exercises where workout_id = w.id) e), '[]'::jsonb)) as workout
          from public.workouts w where w.id = wa.workout_id) w on true
        limit 50) x), '[]'::jsonb),
    'everyone', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'coach_name', w.coach_name, 'note', w.note,
        'due_on', w.due_on, 'points', w.points, 'workout_exercises', coalesce((select jsonb_agg(to_jsonb(e)) from (
          select position, name, detail from public.workout_exercises where workout_id = w.id) e), '[]'::jsonb)))
        -- Members may read only these columns of workouts (column grants), so never select *.
        from (select id, title, coach_name, note, due_on, points from public.workouts where for_everyone limit 10) w), '[]'::jsonb),
    'ledger', coalesce((select jsonb_agg(to_jsonb(l)) from (
        select amount, source_type, created_at from public.points_ledger
        where source_type = any (p_ledger_sources) and created_at >= p_ledger_since limit 500) l), '[]'::jsonb),
    'workout_start', (select to_jsonb(ws) from (select workout, started_at from public.workout_starts limit 1) ws),
    'season_points', public.my_season_points(),
    'game_plan', coalesce((select jsonb_agg(to_jsonb(g)) from (select season_id, goals from public.game_plan_goals) g), '[]'::jsonb),
    'competes', public.i_compete()
  )
$$;
revoke all on function public.my_home(date, timestamptz, text[]) from public, anon;
grant execute on function public.my_home(date, timestamptz, text[]) to authenticated;
