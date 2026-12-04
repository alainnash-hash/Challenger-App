import { ActionNotice } from "@/components/action-notice";
import { CommunityFeed } from "@/components/community-feed";
import { getCommunity } from "@/lib/member/community.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// The real Community feed for linked members. Coming from "Post in Community"
// (?mission=<id>), the post box is tagged with this week's Survivor app
// mission, but only when that is the member's current, unfinished mission.
export default async function CommunityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const now = requestTime();
  const params = await searchParams;
  const wanted = typeof params.mission === "string" ? params.mission : undefined;
  const [community, progress] = await Promise.all([getCommunity(), wanted ? getMemberProgress(now) : null]);
  const current = progress?.kind === "linked" ? progress.home.season : undefined;
  const mission = current?.joined && current.running && !current.lapsed && current.mission?.place === "app"
    && !current.mission.done && current.mission.id === wanted ? { id: current.mission.id, title: current.mission.title } : undefined;

  return <>
    <ActionNotice outcome={params.survivor} />
    {community.kind === "linked"
      ? <CommunityFeed data={community.data} now={now} canPost mission={mission} />
      : <CommunityFeed now={now} state={community.kind === "unavailable" ? "error" : "empty"} />}
  </>;
}
