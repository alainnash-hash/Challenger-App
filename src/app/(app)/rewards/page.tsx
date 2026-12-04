import { RewardsDashboard } from "@/components/rewards-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// The member's real points balance and streak (Nash, 4 Dec: "i already have
// points right? it didnt show in rewards tab"), from the same read as Home.
// Streak rewards and the points shop aren't set up yet, so they keep their
// placeholders: nothing is invented.
export default async function RewardsPage() {
  const progress = await getMemberProgress(requestTime());
  if (progress.kind !== "linked") return <RewardsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
  return <RewardsDashboard data={{ points: progress.home.points, weeklyStreak: progress.home.weeklyStreak, milestones: [], shop: [] }} />;
}
