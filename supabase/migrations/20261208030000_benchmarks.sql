-- Member Benchmarks (Nash, 7 Dec: "lets make it a legit benchmark that they can see in missions.
-- like they input their benchmarks for certain workouts, make it default most common for now
-- like squats, benchpress etc. they can add. and set. then it shows date and when they set then
-- they can go back and input again after the summer"). His picks: seven default exercises, and
-- "Shareable": private by default, an optional share to Community when they beat a number.
--
-- PRIVACY: benchmarks are the member's own. They are read and written ONLY through the
-- functions below, as the signed-in member. No member policy, no table access for members,
-- visitors OR the server role (the staff dashboard and the leaderboards never see them), and
-- nothing here is a security signal. The only way a number ever becomes public is the member
-- tapping Share on one of their own personal bests (benchmark_share).

-- 1. The exercises: the seven defaults (member_id null) and each member's own (up to 20).
create table public.benchmark_exercises (
  id uuid primary key default gen_random_uuid(),
  slug text,
  name text not null check (char_length(name) between 1 and 40),
  unit text not null check (unit in ('kg', 'reps', 'seconds')),
  better text not null check (better in ('higher', 'lower')),
  sort int not null default 100,
  member_id uuid references public.members on delete cascade,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  -- A default has a slug and no owner; a custom exercise has an owner and no slug.
  check ((member_id is null) = (slug is not null))
);
create unique index benchmark_exercises_slug on public.benchmark_exercises (slug) where slug is not null;
create unique index benchmark_exercises_member_name on public.benchmark_exercises (member_id, lower(name)) where member_id is not null and archived_at is null;
create index benchmark_exercises_member on public.benchmark_exercises (member_id);

insert into public.benchmark_exercises (slug, name, unit, better, sort) values
  ('back-squat', 'Back squat', 'kg', 'higher', 10),
  ('bench-press', 'Bench press', 'kg', 'higher', 20),
  ('deadlift', 'Deadlift', 'kg', 'higher', 30),
  ('max-pull-ups', 'Max pull-ups', 'reps', 'higher', 40),
  ('max-push-ups', 'Max push-ups', 'reps', 'higher', 50),
  ('run-5km', '5 km run', 'seconds', 'lower', 60),
  ('row-1000m', '1,000 m row', 'seconds', 'lower', 70);

-- 2. The entries: many per exercise, the history is the point. value is kg (to 0.5), reps, or
-- whole seconds by the exercise's unit; reps is the reps at that weight (kg lifts only).
-- recorded_on is today in the gym's time zone, set by the function (no backdating).
create table public.benchmark_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  exercise_id uuid not null references public.benchmark_exercises,
  value numeric(8, 1) not null check (value >= 1 and value <= 36000),
  reps int check (reps is null or reps between 1 and 20),
  recorded_on date not null,
  note text check (note is null or char_length(note) <= 140),
  created_at timestamptz not null default now(),
  -- Set when the member shared this entry to Community (once).
  shared_at timestamptz,
  shared_post_id uuid references public.community_posts on delete set null
);
create index benchmark_entries_member_exercise on public.benchmark_entries (member_id, exercise_id, recorded_on desc);

alter table public.benchmark_exercises enable row level security;
alter table public.benchmark_entries enable row level security;
-- No policy, no grant, for anyone (the server role included): the functions below are the only way in.
revoke all on public.benchmark_exercises, public.benchmark_entries from public, anon, authenticated, service_role;

-- 3. The points: the Beat Your Benchmark side quest (Evan: "If you set a week-1 baseline, retest it in
-- week 6 and beat your number", +50, once) pays as a PUBLIC points source 'benchmark_beat'.

-- Shows a value the way the member entered it: 120 kg x 5, 25 reps, 4:12 (or 1:02:03 over an hour).
create or replace function public.benchmark_format(p_unit text, p_value numeric, p_reps int)
returns text language sql immutable set search_path = ''
as $$
  select case p_unit
    when 'kg' then regexp_replace(p_value::text, '\.0$', '') || ' kg' || coalesce(' × ' || p_reps::text, '')
    when 'reps' then regexp_replace(p_value::text, '\.0$', '') || ' reps'
    else case when p_value >= 3600
              then (p_value::int / 3600)::text || ':' || lpad(((p_value::int % 3600) / 60)::text, 2, '0') || ':' || lpad((p_value::int % 60)::text, 2, '0')
              else (p_value::int / 60)::text || ':' || lpad((p_value::int % 60)::text, 2, '0') end
  end
$$;
revoke all on function public.benchmark_format(text, numeric, int) from public, anon, authenticated, service_role;

-- 4. The member adds their own exercise (at most 20, names unique for them and never a default's name).
-- Answers: added (with the exercise) | invalid | limit | duplicate | limited | not_linked | not_current.
create or replace function public.benchmark_add_exercise(p_name text, p_unit text, p_better text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  v_row public.benchmark_exercises;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if char_length(v_name) not between 1 and 40 or coalesce(p_unit, '') not in ('kg', 'reps', 'seconds') or coalesce(p_better, '') not in ('higher', 'lower') then
    return jsonb_build_object('result', 'invalid');
  end if;
  if (select count(*) from public.benchmark_exercises where member_id = v_member and archived_at is null) >= 20 then
    return jsonb_build_object('result', 'limit');
  end if;
  if exists (select 1 from public.benchmark_exercises where lower(name) = lower(v_name) and archived_at is null and (member_id is null or member_id = v_member)) then
    return jsonb_build_object('result', 'duplicate');
  end if;
  -- Only real additions use the daily allowance (30), so a refused one never costs it.
  if not public.take_rate_limit('benchmark-exercise:' || v_member::text, 30, 86400) then return jsonb_build_object('result', 'limited'); end if;
  insert into public.benchmark_exercises (name, unit, better, sort, member_id) values (v_name, p_unit, p_better, 100, v_member) returning * into v_row;
  return jsonb_build_object('result', 'added', 'exercise', jsonb_build_object('id', v_row.id, 'name', v_row.name, 'unit', v_row.unit, 'better', v_row.better));
end $$;

-- 4b. Two helpers for the Beat Your Benchmark side quest, so the payment and the list can never disagree.
-- benchmark_beat_points(): what the side quest pays (the app shows this number, it never hard-codes it).
-- benchmark_week1_baseline(): the member's week-1 time for the 1,000 m row, the faster of their fastest week-1
-- row entry and their week-1 challenge time, with where it came from ('benchmark' on a tie, else 'challenge').
-- null when they have neither. Neither can be called by anyone; the member functions below use them.
create or replace function public.benchmark_beat_points()
returns int language sql immutable set search_path = ''
as $$ select 50 $$;
revoke all on function public.benchmark_beat_points() from public, anon, authenticated, service_role;

create or replace function public.benchmark_week1_baseline(p_member uuid, p_mission uuid, p_exercise uuid, p_from date)
returns jsonb language plpgsql stable set search_path = ''
as $$
declare
  v_entry numeric;
  v_challenge numeric;
begin
  select min(value) into v_entry from public.benchmark_entries
    where member_id = p_member and exercise_id = p_exercise and recorded_on between p_from and p_from + 6;
  select result_seconds into v_challenge from public.mission_completions where member_id = p_member and mission_id = p_mission;
  if v_entry is null and v_challenge is null then return null; end if;
  if v_challenge is null or (v_entry is not null and v_entry <= v_challenge) then
    return jsonb_build_object('seconds', v_entry, 'source', 'benchmark');
  end if;
  return jsonb_build_object('seconds', v_challenge, 'source', 'challenge');
end $$;
revoke all on function public.benchmark_week1_baseline(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;

-- 5. The member records a number (today, gym time). Rules by unit: kg 1 to 500 in steps of 0.5 with reps 1 to 20;
-- reps 1 to 500, whole; seconds 30 to 36000, whole; the reps field only for kg. At most 30 a day.
-- pb: strictly better than every earlier entry of that exercise (the first entry has nothing to beat).
-- Recording the 1,000 m row in week 1 of the running season ALSO completes the Summer Benchmark challenge
-- through survivor_complete_challenge (its own rules: joined, current, not on holiday, 30 to 7200 s, once);
-- challenge says done | already | null. A week-6 row time that beats the member's week-1 time (their fastest
-- week-1 row entry or their challenge time, whichever is faster) pays the +50 Beat Your Benchmark once, for a
-- joined, current member not on holiday; sideQuest says {result: 'done', points} | null.
-- Answers: recorded | invalid (with the field) | not_found | limited | not_linked | not_current.
create or replace function public.benchmark_record(p_exercise uuid, p_value numeric, p_reps int, p_note text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ex public.benchmark_exercises;
  v_prior numeric;
  v_pb boolean := false;
  v_entry public.benchmark_entries;
  v_season public.seasons;
  v_w1 public.season_missions;
  v_baseline numeric;
  v_challenge text;
  v_side jsonb;
  v_res text;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  select * into v_ex from public.benchmark_exercises where id = p_exercise and archived_at is null and (member_id is null or member_id = v_member);
  if v_ex.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if p_value is null then return jsonb_build_object('result', 'invalid', 'field', 'value'); end if;
  if v_ex.unit = 'kg' then
    if p_value < 1 or p_value > 500 or p_value * 2 <> trunc(p_value * 2) then return jsonb_build_object('result', 'invalid', 'field', 'value'); end if;
    if p_reps is null or p_reps not between 1 and 20 then return jsonb_build_object('result', 'invalid', 'field', 'reps'); end if;
  elsif v_ex.unit = 'reps' then
    if p_value < 1 or p_value > 500 or p_value <> trunc(p_value) then return jsonb_build_object('result', 'invalid', 'field', 'value'); end if;
    if p_reps is not null then return jsonb_build_object('result', 'invalid', 'field', 'reps'); end if;
  else
    if p_value < 30 or p_value > 36000 or p_value <> trunc(p_value) then return jsonb_build_object('result', 'invalid', 'field', 'value'); end if;
    if p_reps is not null then return jsonb_build_object('result', 'invalid', 'field', 'reps'); end if;
  end if;
  if v_note is not null and char_length(v_note) > 140 then return jsonb_build_object('result', 'invalid', 'field', 'note'); end if;
  if not public.take_rate_limit('benchmark-record:' || v_member::text, 30, 86400) then return jsonb_build_object('result', 'limited'); end if;

  select case when v_ex.better = 'higher' then max(value) else min(value) end into v_prior
    from public.benchmark_entries where member_id = v_member and exercise_id = v_ex.id;
  v_pb := v_prior is not null and case when v_ex.better = 'higher' then p_value > v_prior else p_value < v_prior end;
  insert into public.benchmark_entries (member_id, exercise_id, value, reps, recorded_on, note)
    values (v_member, v_ex.id, p_value, p_reps, v_today, v_note) returning * into v_entry;

  if v_ex.slug = 'row-1000m' then
    v_season := public.running_season(v_today);
    if v_season.id is not null then
      select * into v_w1 from public.season_missions
        where season_id = v_season.id and week = 1 and place = 'challenge' and proof = 'time' and archived_at is null;
      if v_w1.id is not null then
        -- Week 1: the Summer Benchmark challenge, done by this time.
        if v_today between v_w1.unlocks_on and v_w1.unlocks_on + 6 then
          v_res := public.survivor_complete_challenge(v_w1.id, p_value::int) ->> 'result';
          v_challenge := case when v_res in ('done', 'already') then v_res end;
        end if;
        -- Week 6 (the last week): beat the week-1 time, once.
        if v_today between v_w1.unlocks_on + 35 and v_w1.unlocks_on + 41
           and exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member)
           and not public.holiday_on(v_member, v_season, v_today) then
          v_baseline := (public.benchmark_week1_baseline(v_member, v_w1.id, v_ex.id, v_w1.unlocks_on) ->> 'seconds')::numeric;
          if v_baseline is not null and p_value < v_baseline then
            insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
              values (v_member, public.benchmark_beat_points(), 'Beat Your Benchmark', 'benchmark_beat', v_member::text || ':' || v_season.id::text)
              on conflict (source_type, source_id) do nothing;
            get diagnostics v_rows = row_count;
            if v_rows = 1 then v_side := jsonb_build_object('result', 'done', 'points', public.benchmark_beat_points()); end if;
          end if;
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object('result', 'recorded', 'pb', v_pb, 'challenge', v_challenge, 'sideQuest', v_side,
    'entry', jsonb_build_object('id', v_entry.id, 'value', v_entry.value, 'reps', v_entry.reps, 'recordedOn', v_entry.recorded_on, 'note', v_entry.note));
end $$;

-- 6. The member deletes one of their own entries (points already paid stay; a shared post stays).
create or replace function public.benchmark_delete_entry(p_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  delete from public.benchmark_entries where id = p_id and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'deleted' else 'not_found' end);
end $$;

-- 7. Share a personal best to Community, on the member's tap only, once per entry, and only if that entry beat
-- every earlier one ("New PB: Back squat 120 kg × 5 (was 110 kg)"). It goes through community_post (its own limits).
-- Answers: shared (with the post id) | already | not_an_improvement | not_found | limited | not_linked.
create or replace function public.benchmark_share(p_entry uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_entry public.benchmark_entries;
  v_ex public.benchmark_exercises;
  v_prior_value numeric;
  v_prior_reps int;
  v_post jsonb;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  select * into v_entry from public.benchmark_entries where id = p_entry and member_id = v_member for update;
  if v_entry.id is null then return jsonb_build_object('result', 'not_found'); end if;
  if v_entry.shared_at is not null then return jsonb_build_object('result', 'already'); end if;
  select * into v_ex from public.benchmark_exercises where id = v_entry.exercise_id;
  -- The best of everything before this entry (by day, then by when it was recorded).
  select p.value, p.reps into v_prior_value, v_prior_reps from public.benchmark_entries p
    where p.member_id = v_member and p.exercise_id = v_entry.exercise_id
      and (p.recorded_on, p.created_at, p.id) < (v_entry.recorded_on, v_entry.created_at, v_entry.id)
    order by case when v_ex.better = 'higher' then -p.value else p.value end, p.reps desc nulls last limit 1;
  -- (The CASE sits in parentheses: PL/pgSQL ends an IF condition at the first THEN it sees.)
  if v_prior_value is null or not (case when v_ex.better = 'higher' then v_entry.value > v_prior_value else v_entry.value < v_prior_value end) then
    return jsonb_build_object('result', 'not_an_improvement');
  end if;
  v_post := public.community_post('New PB: ' || v_ex.name || ' ' || public.benchmark_format(v_ex.unit, v_entry.value, v_entry.reps)
    || ' (was ' || public.benchmark_format(v_ex.unit, v_prior_value, v_prior_reps) || ')', null);
  if v_post ->> 'result' is distinct from 'posted' then
    return jsonb_build_object('result', coalesce(nullif(v_post ->> 'result', 'invalid'), 'unavailable'));
  end if;
  update public.benchmark_entries set shared_at = now(), shared_post_id = (v_post ->> 'id')::uuid where id = v_entry.id;
  return jsonb_build_object('result', 'shared', 'id', v_post -> 'id');
end $$;

-- 8. The member's own benchmarks: every exercise they can use (the seven defaults even when empty, then their
-- own), each with its first, latest and best entry and their dates, and the history (newest first, up to 50
-- entries) with a pb flag, whether it was shared, and canShare. "Best" is the heaviest (or highest, or fastest)
-- value, ties broken by more reps. Also 'retest': {baselineSeconds, baselineSource ('benchmark' | 'challenge'),
-- week6Open, done, points} for the running season's Beat Your Benchmark (nulls and false when no season runs).
-- Answers the member's own data only; not_linked otherwise.
create or replace function public.benchmark_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  r record;
  v_out jsonb := '[]'::jsonb;
  v_entries jsonb;
  v_first jsonb;
  v_latest jsonb;
  v_best jsonb;
  v_today date := public.gym_today();
  v_season public.seasons;
  v_w1 public.season_missions;
  v_row uuid;
  v_base jsonb;
  v_retest jsonb := jsonb_build_object('baselineSeconds', null, 'baselineSource', null, 'week6Open', false, 'done', false, 'points', public.benchmark_beat_points());
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  -- The retest block, for the running season: the member's week-1 row time (from a benchmark entry or the week-1
  -- challenge form), whether beating it would pay right now, and whether it has already paid.
  v_season := public.running_season(v_today);
  if v_season.id is not null then
    select * into v_w1 from public.season_missions
      where season_id = v_season.id and week = 1 and place = 'challenge' and proof = 'time' and archived_at is null;
    select id into v_row from public.benchmark_exercises where slug = 'row-1000m';
    if v_w1.id is not null then
      v_base := public.benchmark_week1_baseline(v_member, v_w1.id, v_row, v_w1.unlocks_on);
      v_retest := jsonb_build_object(
        'baselineSeconds', v_base -> 'seconds', 'baselineSource', v_base -> 'source',
        'week6Open', (v_today between v_w1.unlocks_on + 35 and v_w1.unlocks_on + 41
          and exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member)
          and not public.holiday_on(v_member, v_season, v_today)),
        'done', exists (select 1 from public.points_ledger where source_type = 'benchmark_beat' and source_id = v_member::text || ':' || v_season.id::text),
        'points', public.benchmark_beat_points());
    end if;
  end if;
  for r in select * from public.benchmark_exercises e where e.archived_at is null and (e.member_id is null or e.member_id = v_member)
           order by (e.member_id is not null), e.sort, lower(e.name) loop
    with ent as (
      select b.id, b.value, b.reps, b.recorded_on, b.note, b.created_at, b.shared_at,
             case when r.better = 'higher' then max(b.value) over w else min(b.value) over w end as prior_best
      from public.benchmark_entries b where b.member_id = v_member and b.exercise_id = r.id
      window w as (order by b.recorded_on, b.created_at, b.id rows between unbounded preceding and 1 preceding)
    ), shown as (
      select e.*, (e.prior_best is not null and case when r.better = 'higher' then e.value > e.prior_best else e.value < e.prior_best end) as pb from ent e
    )
    select
      (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'value', x.value, 'reps', x.reps, 'recordedOn', x.recorded_on, 'note', x.note,
                'pb', x.pb, 'shared', x.shared_at is not null, 'canShare', x.pb and x.shared_at is null) order by x.recorded_on desc, x.created_at desc, x.id desc), '[]'::jsonb)
         from (select * from shown order by recorded_on desc, created_at desc, id desc limit 50) x),
      (select jsonb_build_object('id', x.id, 'value', x.value, 'reps', x.reps, 'recordedOn', x.recorded_on) from shown x order by x.recorded_on, x.created_at, x.id limit 1),
      (select jsonb_build_object('id', x.id, 'value', x.value, 'reps', x.reps, 'recordedOn', x.recorded_on) from shown x order by x.recorded_on desc, x.created_at desc, x.id desc limit 1),
      (select jsonb_build_object('id', x.id, 'value', x.value, 'reps', x.reps, 'recordedOn', x.recorded_on) from shown x
         order by case when r.better = 'higher' then -x.value else x.value end, x.reps desc nulls last, x.recorded_on desc, x.id limit 1)
    into v_entries, v_first, v_latest, v_best;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'id', r.id, 'slug', r.slug, 'name', r.name, 'unit', r.unit, 'better', r.better, 'custom', r.member_id is not null, 'takesReps', r.unit = 'kg',
      'first', v_first, 'latest', v_latest, 'best', v_best, 'entries', v_entries));
  end loop;
  return jsonb_build_object('result', 'ok', 'exercises', v_out, 'retest', v_retest);
end $$;

-- Members only: the five functions the app calls (never visitors; the server role can call them too but has no
-- member session, so they answer not_linked).
revoke all on function public.benchmark_add_exercise(text, text, text) from public, anon;
grant execute on function public.benchmark_add_exercise(text, text, text) to authenticated;
revoke all on function public.benchmark_record(uuid, numeric, int, text) from public, anon;
grant execute on function public.benchmark_record(uuid, numeric, int, text) to authenticated;
revoke all on function public.benchmark_delete_entry(uuid) from public, anon;
grant execute on function public.benchmark_delete_entry(uuid) to authenticated;
revoke all on function public.benchmark_share(uuid) from public, anon;
grant execute on function public.benchmark_share(uuid) to authenticated;
revoke all on function public.benchmark_list() from public, anon;
grant execute on function public.benchmark_list() to authenticated;
