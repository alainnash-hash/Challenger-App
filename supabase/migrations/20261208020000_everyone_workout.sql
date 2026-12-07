-- A workout for everyone (Nash, 7 Dec: "add a default workout"), so Missions
-- never shows an empty workouts area. Jimmy's design: a for_everyone flag;
-- every linked member sees the active everyone-workouts, and their assignment
-- row is made when they first complete one, so members who link later get it
-- too. Same rules as any coach workout: once per member, refused on holiday,
-- refused when the membership isn't current. An everyone-workout has no coach
-- note (a note can touch health and is for one member only).
alter table public.workouts add column for_everyone boolean not null default false;
alter table public.workouts add constraint workouts_everyone_no_note check (not for_everyone or note is null);

grant select (for_everyone) on public.workouts to authenticated;
grant select (for_everyone) on public.workouts to service_role;

-- Members read a workout assigned to them, or an active one for everyone.
drop policy "member reads assigned workouts" on public.workouts;
create policy "member reads assigned workouts" on public.workouts
  for select to authenticated using (archived_at is null and (
    (for_everyone and (select public.current_member_id()) is not null)
    or exists (select 1 from public.workout_assignments a where a.workout_id = workouts.id and a.member_id = (select public.current_member_id()))));
drop policy "member reads assigned exercises" on public.workout_exercises;
create policy "member reads assigned exercises" on public.workout_exercises
  for select to authenticated using (exists (
    select 1 from public.workouts w
    where w.id = workout_exercises.workout_id and w.archived_at is null and (
      (w.for_everyone and (select public.current_member_id()) is not null)
      or exists (select 1 from public.workout_assignments a where a.workout_id = w.id and a.member_id = (select public.current_member_id())))));

-- As in 20261205150000, plus: an everyone-workout makes the member's assignment
-- row on their first complete, then counts once like any other.
create or replace function public.complete_workout(p_workout uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_workout public.workouts;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if public.holiday_on(v_member, public.running_season(v_today), v_today) then return jsonb_build_object('result', 'on_holiday'); end if;
  select * into v_workout from public.workouts where id = p_workout and archived_at is null;
  if v_workout.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if v_workout.for_everyone then
    insert into public.workout_assignments (workout_id, member_id) values (p_workout, v_member) on conflict do nothing;
  end if;
  update public.workout_assignments set completed_at = now()
    where workout_id = p_workout and member_id = v_member and completed_at is null;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return jsonb_build_object('result', case when exists (select 1 from public.workout_assignments where workout_id = p_workout and member_id = v_member) then 'already' else 'not_found' end);
  end if;
  if v_workout.points > 0 then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (v_member, v_workout.points, 'Coach workout', 'workout', v_member::text || ':' || p_workout::text);
  end if;
  return jsonb_build_object('result', 'done');
end $$;
revoke all on function public.complete_workout(uuid) from public, anon;
grant execute on function public.complete_workout(uuid) to authenticated;

-- The default: the dashboard builder's "Full-body conditioning" template (Jimmy,
-- 7 Dec), 50 points (Nash, 7 Dec: "maybe add like 50 points per workout"), due on
-- the season's last day. Seeded once: a second run finds it and adds nothing.
do $$
declare
  v_id uuid;
  v_due date := coalesce((select ends_on from public.seasons where slug = 'summer-survivor-2026'), date '2027-01-17');
begin
  if exists (select 1 from public.workouts where for_everyone and title = 'Full-body conditioning') then return; end if;
  insert into public.workouts (title, coach_name, note, due_on, points, created_by, for_everyone)
    values ('Full-body conditioning', 'AHP coaches', null, v_due, 50, 'system: default workout', true)
    returning id into v_id;
  insert into public.workout_exercises (workout_id, position, name, detail) values
    (v_id, 1, 'Row', '500 m'),
    (v_id, 2, 'Kettlebell swings', '20'),
    (v_id, 3, 'Push-ups', '15'),
    (v_id, 4, 'Goblet squats', '10'),
    (v_id, 5, 'Run', '200 m'),
    (v_id, 6, 'Repeat', '3 rounds, rest 90 s between');
end $$;
