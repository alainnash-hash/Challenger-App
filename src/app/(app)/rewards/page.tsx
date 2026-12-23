import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/action-notice";
import { PrizesView } from "@/components/prizes-view";
import { BringAFriendCard } from "@/components/bring-a-friend";
import { RewardsDashboard } from "@/components/rewards-dashboard";
import { getBoard } from "@/lib/member/leaderboard.server";
import { getPrizeFacts } from "@/lib/member/prizes.server";
import { getBringAFriend } from "@/lib/member/referral-invites.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// The Rewards tab, simple for the season (Nash, 7 Dec, for the client): the balance,
// then progress to the singlet and the goodies, then Bring a friend (v2, Nash 17 Dec: the member's QR and their friends). Every read
// goes out at once; the board only tells the member where they stand.
export default async function RewardsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const now = requestTime();
  const [progress, facts, board, friend, params] = await Promise.all([getMemberProgress(now), getPrizeFacts(now), getBoard(now), getBringAFriend(), searchParams]);
  // Signed out: sign in first (the proxy redirects before this; this catches a session that ended in between).
  if (progress.kind === "signed_out") redirect("/join");
  if (progress.kind !== "linked") return <RewardsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
  const season = progress.home.season;
  const place = board.kind === "linked" ? { optedIn: board.board.optedIn, rank: board.board.seasonRows.find((row) => row.me)?.rank ?? null } : null;
  return <>
    <ActionNotice outcome={params.survivor} />
    <RewardsDashboard data={{ points: progress.home.points, pointsScope: progress.home.pointsScope, weeklyStreak: progress.home.weeklyStreak, milestones: [], ready: [], shop: [] }}>
      {season ? <PrizesView season={season} facts={facts} place={place} />
        : <p className="missions-muted">Season rewards show here when Summer Survivor is on.</p>}
      <BringAFriendCard data={friend} />
    </RewardsDashboard>
  </>;
}
