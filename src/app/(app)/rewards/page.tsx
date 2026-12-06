import { RewardsDashboard } from "@/components/rewards-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { memberRewards } from "@/lib/member/rewards.server";
import { requestTime } from "@/lib/request-time";

// The member's real points balance and streak (Nash, 4 Dec: "i already have
// points right? it didnt show in rewards tab"), from the same read as Home,
// with the streak rewards and anything waiting at reception (migration
// 20261206010000). The points shop isn't set up yet, so it keeps its
// placeholders: nothing is invented.
export default async function RewardsPage() {
  const [progress, rewards] = await Promise.all([getMemberProgress(requestTime()), memberRewards()]);
  if (progress.kind !== "linked") return <RewardsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
  return <RewardsDashboard data={{ points: progress.home.points, weeklyStreak: progress.home.weeklyStreak, milestones: rewards.milestones, ready: rewards.ready, shop: [] }} />;
}
