import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/action-notice";
import { CommunityBoard } from "@/components/community-board";
import { CommunityFeed } from "@/components/community-feed";
import { CommunityTabs } from "@/components/community-tabs";
import { getCommunity } from "@/lib/member/community.server";
import { getBoard } from "@/lib/member/leaderboard.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// The real Community feed for linked members, and the Summer Survivor board
// beside it (?tab=board opens it). Coming from "Post in Community"
// (?mission=<id>), the post box is tagged with this week's Survivor app
// mission, but only when that is the member's current, unfinished mission.
export default async function CommunityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const now = requestTime();
  const params = await searchParams;
  const wanted = typeof params.mission === "string" ? params.mission : undefined;
  const [community, progress, board] = await Promise.all([getCommunity(), wanted ? getMemberProgress(now) : null, getBoard(now)]);
  // Signed out: sign in first (the proxy redirects before this; this catches a session that ended in between).
  if (community.kind === "signed_out") redirect("/join");
  const current = progress?.kind === "linked" ? progress.home.season : undefined;
  const mission = current?.joined && current.running && !current.lapsed && current.mission?.place === "app"
    && !current.mission.done && current.mission.id === wanted ? { id: current.mission.id, title: current.mission.title } : undefined;
  const feed = community.kind === "linked"
    ? <CommunityFeed data={community.data} now={now} canPost mission={mission} />
    : <CommunityFeed now={now} state={community.kind === "unavailable" ? "error" : "empty"} />;

  return <>
    <ActionNotice outcome={params.survivor} />
    {board.kind === "linked"
      ? <CommunityTabs feed={feed} board={<CommunityBoard board={board.board} />} initial={params.tab === "board" ? "board" : "feed"} />
      : feed}
  </>;
}
