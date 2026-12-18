import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/action-notice";
import { MissionsDashboard } from "@/components/missions-dashboard";
import { benchmarksEnabled } from "@/lib/member/benchmarks-flag.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { bringAFriendPoints } from "@/lib/member/referral-invites.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own weekly check-ins and Summer Survivor; a signed-in member who isn't linked sees the
// empty states; signed out, sign in first (the proxy redirects before this; this catches a session that ended between).
export default async function MissionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [progress, params, benchmarks, friendPoints] = await Promise.all([getMemberProgress(requestTime()), searchParams, benchmarksEnabled(), bringAFriendPoints()]);
  if (progress.kind === "signed_out") redirect("/join");
  const notice = <ActionNotice outcome={params.survivor} />;
  if (progress.kind === "linked") {
    const { core, entitlements, bonusMissions, season, workouts } = progress.home;
    return <>{notice}<MissionsDashboard data={{ core, entitlements, bonusMissions, season, workouts }} benchmarks={benchmarks} friendPoints={friendPoints} /></>;
  }
  return <>{notice}<MissionsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} /></>;
}
