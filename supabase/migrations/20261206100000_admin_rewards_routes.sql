-- Staff routes for earned rewards (streak milestones and the community goal) and the
-- community goal itself (shapes agreed with Jimmy, 4 Dec). The tables and the three
-- staff functions (admin_member_rewards, admin_reward_given, admin_set_community_goal)
-- are in 20261206010000_bonus_rewards_goal.sql; this file only adds what the routes need.

-- 1. admin_requests learns the two new actions. The list keeps EVERY action there is:
-- the ones up to share_review (20261205180000), the photo ones (20261206090000, which
-- may or may not be applied yet; an unused value in the list is harmless), and these two.
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review', 'photo_delete', 'photo_approve',
                    'reward_given', 'goal_set'));

-- 2. Staff read of a month's community goal: the goal, how many check-ins the gym has
-- so far (gym, recovery or logged visits; never clinic-only days), and whether the month
-- is settled (its reward already awarded, so the goal is frozen). p_month defaults to
-- this month and must be the first of a month. A month with no goal yet answers
-- target, reward and min_visits as null, so staff still see the running total when
-- choosing a target. Server only.
create or replace function public.admin_community_goal(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_month date := coalesce(p_month, date_trunc('month', public.gym_today())::date);
  v_goal public.community_goals;
begin
  if extract(day from v_month) <> 1 then return jsonb_build_object('result', 'invalid'); end if;
  select * into v_goal from public.community_goals where month = v_month;
  return jsonb_build_object('result', 'ok', 'month', v_month, 'target', v_goal.target, 'reward', v_goal.reward,
    'min_visits', v_goal.min_visits, 'current', public.month_checkins(v_month, null), 'settled', v_goal.awarded_at is not null);
end $$;
revoke all on function public.admin_community_goal(date) from public, anon, authenticated;
grant execute on function public.admin_community_goal(date) to service_role;
