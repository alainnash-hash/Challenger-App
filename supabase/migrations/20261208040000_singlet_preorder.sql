-- Singlet size PRE-ORDER (Nash, 8 Dec): "for singlet sizes can you add that ahead like they can send
-- request already and lock it in. then we can see that list in the dashboard."
-- His picks: "Changeable until an order cut-off, then locked", and "Anyone who joined Survivor".
--
-- 1. seasons.singlet_order_cutoff: the LAST DAY (gym time, inclusive) a member can set or change their size.
--    Set to 2027-01-10 for Summer Survivor 2026. A season with no cut-off never locks (as before).
-- 2. set_singlet_size is recreated from its latest body (Evan's season, 20261206020000, with the 14-day
--    after-the-end window of review L7). What changes:
--    - the 20-session + 600-point requirement is gone: any member joined to the season can ask for a size now;
--    - on or before the cut-off a member sets or changes it freely;
--    - after the cut-off a member with NO size yet may still set one (once, a late finisher); a member who
--      already has one gets 'locked'.
--    - a lapsed membership gets 'not_current', EXCEPT a member who has earned the singlet (reached the session
--      and points targets): they can still give their size (Jimmy's L7 stays).
--    Answers: saved | locked | invalid | not_joined | not_current | not_running | not_linked.
--    ('saved' replaces 'size_saved'; 'not_reached' no longer exists.)
-- Nothing else is touched: the size list, the grants and the admin overview read the same column as before.

alter table public.seasons add column singlet_order_cutoff date;

update public.seasons set singlet_order_cutoff = date '2027-01-10' where slug = 'summer-survivor-2026';

create or replace function public.set_singlet_size(p_size text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_today date := public.gym_today();
  v_season public.seasons := public.running_season(public.gym_today());
  v_has text;
  v_found boolean;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  -- A last-day finisher's Sunday visit syncs on Monday: the season that just
  -- ended still takes sizes for 14 days (review L7).
  if v_season.id is null then
    select * into v_season from public.seasons x
      where x.ends_on < v_today and x.ends_on >= v_today - 14 order by x.ends_on desc limit 1;
  end if;
  if v_season.id is null then return jsonb_build_object('result', 'not_running'); end if;
  if p_size is null or p_size not in ('mens-xs', 'mens-s', 'mens-m', 'mens-l', 'mens-xl', 'mens-2xl', 'mens-3xl',
                                      'womens-xs', 'womens-s', 'womens-m', 'womens-l', 'womens-xl', 'womens-2xl') then
    return jsonb_build_object('result', 'invalid');
  end if;
  select sm.singlet_size, true into v_has, v_found from public.season_members sm
    where sm.season_id = v_season.id and sm.member_id = v_member;
  if v_found is not true then return jsonb_build_object('result', 'not_joined'); end if;
  -- A lapsed membership gets no pre-order, but a member who earned the singlet keeps their right to give a size.
  if not public.member_current(v_member)
     and (public.own_season_sessions(v_season, v_member) < v_season.target_sessions
          or public.own_season_points(v_season, v_member) < coalesce(v_season.target_points, 0)) then
    return jsonb_build_object('result', 'not_current');
  end if;
  -- The cut-off is the last day to change; after it only a first pick (no size yet) goes through.
  if v_season.singlet_order_cutoff is not null and v_today > v_season.singlet_order_cutoff and v_has is not null then
    return jsonb_build_object('result', 'locked');
  end if;
  update public.season_members set singlet_size = p_size where season_id = v_season.id and member_id = v_member;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('result', case when v_rows = 1 then 'saved' else 'not_joined' end);
end $$;
revoke all on function public.set_singlet_size(text) from public, anon;
grant execute on function public.set_singlet_size(text) to authenticated;
