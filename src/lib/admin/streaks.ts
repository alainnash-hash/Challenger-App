import { summariseWeeks } from "@/lib/domain/attendance";

// The daily run's streak rewards (migration 20261206010000): each member's
// weekly streak, worked out exactly as Home does (summariseWeeks over attended
// days, holiday weeks protected), so the reward matches the number they see.
// Only members at or past the first milestone are sent; record_streak_rewards
// records every milestone reached, once.
export type StreakInput = {
  members: string[];
  days: { member_id: string; local_date: string; kinds: string[] }[];
  holidayWeeks: { member_id: string; week_start: string }[];
};

export function streakRows(input: StreakInput, today: string, target: number, firstMilestone: number): { member: string; streak: number }[] {
  const days = new Map<string, string[]>();
  for (const day of input.days) {
    // A revoked day (no kinds left) doesn't count, as on Home.
    if (day.kinds.length === 0) continue;
    days.set(day.member_id, [...(days.get(day.member_id) ?? []), day.local_date]);
  }
  const holidays = new Map<string, string[]>();
  for (const week of input.holidayWeeks) holidays.set(week.member_id, [...(holidays.get(week.member_id) ?? []), week.week_start]);
  const rows: { member: string; streak: number }[] = [];
  for (const member of input.members) {
    const attended = days.get(member);
    if (!attended) continue;
    const streak = summariseWeeks(attended, today, target, 8, holidays.get(member) ?? []).weeklyStreak;
    if (streak >= firstMilestone) rows.push({ member, streak });
  }
  return rows;
}

// Streak rewards are paused while they're off the Rewards tab (Nash, 7 Dec, for the
// client), so none pile up for staff to hand out unseen. Off unless the server's
// STREAK_REWARDS setting is "on"; rewards already recorded stay as they are.
export function streakRewardsOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.STREAK_REWARDS === "on";
}

// The gym goal's reward is paused too (Nash, 7 Dec: "dont remove the gym goal. just the free
// recovery session ... just pause the staff"): the goal and its progress stay, but no reward is
// awarded or handed out. Off unless GOAL_REWARDS is "on".
export function goalRewardsOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.GOAL_REWARDS === "on";
}

// Which reward kinds reception may see and hand out right now.
export function rewardKindOn(kind: string, env: Record<string, string | undefined> = process.env): boolean {
  return kind === "streak" ? streakRewardsOn(env) : kind === "goal" ? goalRewardsOn(env) : false;
}
