import { ActionNotice } from "@/components/action-notice";
import { NewBadgeCard } from "@/components/badges/new-badge-card";
import { HomeDashboard } from "@/components/home-dashboard";
import { loadBadges } from "@/lib/badges/list.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own progress; anyone else sees the empty states.
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [progress, params, badges] = await Promise.all([getMemberProgress(requestTime()), searchParams, loadBadges()]);
  return <>
    <ActionNotice outcome={params.survivor} />
    {progress.kind === "linked" ? <HomeDashboard data={progress.home} top={badges.kind === "linked" ? <NewBadgeCard badges={badges.data.badges} /> : null} />
      : <HomeDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />}
  </>;
}
