import { redirect } from "next/navigation";
import { PrizesView } from "@/components/prizes-view";
import { RewardsDashboard } from "@/components/rewards-dashboard";
import { getBoard } from "@/lib/member/leaderboard.server";
import { getPrizeFacts } from "@/lib/member/prizes.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// The Rewards tab, simple for the season (Nash, 7 Dec, for the client): the balance,
// then progress to the singlet and the goodies. Every read
// goes out at once; the board only tells the member where they stand.
export default async function RewardsPage() {
  const now = requestTime();
  const [progress, facts, board] = await Promise.all([getMemberProgress(now), getPrizeFacts(now), getBoard(now)]);
  // Signed out: sign in first (the proxy redirects before this; this catches a session that ended in between).
  if (progress.kind === "signed_out") redirect("/join");
  if (progress.kind !== "linked") return <RewardsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
  const season = progress.home.season;
  const place = board.kind === "linked" ? { optedIn: board.board.optedIn, rank: board.board.seasonRows.find((row) => row.me)?.rank ?? null } : null;
  return (
    <RewardsDashboard data={{ points: progress.home.points, weeklyStreak: progress.home.weeklyStreak, milestones: [], ready: [], shop: [] }}>
      {season ? <PrizesView season={season} facts={facts} place={place} />
        : <p className="missions-muted">Season rewards show here when Summer Survivor is on.</p>}
    </RewardsDashboard>
  );
}
