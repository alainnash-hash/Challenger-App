-- Coaches pick a singlet size like anyone joined (Nash, 8 Dec, via Jimmy: "just let them pick we just
-- remove them from the dashboard list for just members"). set_singlet_size is recreated from its latest
-- body (20261208080000_staff_never_compete) without the 'staff' answer; nothing else changes. Coaches
-- still never rank, take a weekly bonus, a season prize or the gym-goal reward, and the admin overview
-- keeps coach: true (reached: false) so the dashboard leaves them off the members' order list.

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
