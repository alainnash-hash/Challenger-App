import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/action-notice";
import { NewBadgeCard } from "@/components/badges/new-badge-card";
import { HomeDashboard } from "@/components/home-dashboard";
import { loadBadges } from "@/lib/badges/list.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own progress; a signed-in member who isn't linked sees the empty states.
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [progress, params, badges] = await Promise.all([getMemberProgress(requestTime()), searchParams, loadBadges()]);
  // Signed out: the welcome splash is the front door (Nash, 7 Dec). The proxy redirects first (src/proxy.ts); this
  // catches a session that ended between the two checks.
  if (progress.kind === "signed_out") redirect("/join");
  return <>
    <ActionNotice outcome={params.survivor} />
    {progress.kind === "linked" ? <HomeDashboard data={progress.home} top={badges.kind === "linked" ? <NewBadgeCard badges={badges.data.badges} /> : null} />
      : <HomeDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />}
  </>;
}
