-- "Near you" on the board (Nash, 15 Dec: "yes on all", to the strip under the top 10 with the member's own place and
-- the two above and two below). A member outside the top 10 also gets those neighbours, so there is someone close to
-- chase. Only members on the board are ever returned besides the member themselves: a hidden member sees their own
-- place and neighbours, and never appears in anyone else's.
--
-- The board's body moves into board_rows(season, week, member), which tests can call for any season; the member
-- functions are thin wrappers with the same signatures and grants as before (20261208070000).

drop function public.leaderboard_season();
drop function public.leaderboard_week(date);

create function public.board_rows(p_season public.seasons, p_week_start date, p_member uuid)
returns table (rank int, name text, initial text, sessions int, points int, me boolean, avatar uuid)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_member is null or p_season.id is null then return; end if;
  return query
    with standing as (
      select * from public.week_standings(p_season, p_week_start) where p_week_start is not null
      union all
      select * from public.season_standings(p_season) where p_week_start is null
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
      from standing s where s.member_id = p_member
    ),
    -- Two places up and two down from the member's own, only once they are past the top 10.
    above as (
      select o.member_id, o.sessions, o.points, o.place from shown o, mine
      where mine.place > 10 and o.member_id <> p_member and o.place < mine.place
      order by o.place desc, o.member_id limit 2
    ),
    below as (
      select o.member_id, o.sessions, o.points, o.place from shown o, mine
      where mine.place > 10 and o.member_id <> p_member and o.place >= mine.place
      order by o.place, o.member_id limit 2
    )
    select x.place, coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'Member'),
           upper(left(coalesce(nullif(btrim(m.nickname), ''), nullif(btrim(m.first_name), ''), 'M'), 1)),
           x.sessions, x.points, x.member_id = p_member,
           (select pp.photo_id from public.profile_photos pp where pp.member_id = x.member_id)
    from (
      select member_id, sessions, points, place from shown where place <= 10
      union
      select member_id, sessions, points, place from mine
      union
      select member_id, sessions, points, place from above
      union
      select member_id, sessions, points, place from below
    ) x join public.members m on m.id = x.member_id
    order by x.place nulls last, x.member_id = p_member desc, x.member_id;
end $$;
revoke all on function public.board_rows(public.seasons, date, uuid) from public, anon, authenticated;

create function public.leaderboard_week(p_week_start date)
returns table (rank int, name text, initial text, sessions int, points int, me boolean, avatar uuid)
language sql stable security definer set search_path = ''
as $$ select * from public.board_rows(public.running_season(public.gym_today()), p_week_start, public.current_member_id()) $$;
revoke all on function public.leaderboard_week(date) from public, anon;
grant execute on function public.leaderboard_week(date) to authenticated;

create function public.leaderboard_season()
returns table (rank int, name text, initial text, sessions int, points int, me boolean, avatar uuid)
language sql stable security definer set search_path = ''
as $$ select * from public.leaderboard_week(null) $$;
revoke all on function public.leaderboard_season() from public, anon;
grant execute on function public.leaderboard_season() to authenticated;
