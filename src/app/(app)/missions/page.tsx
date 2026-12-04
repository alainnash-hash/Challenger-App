import { ActionNotice } from "@/components/action-notice";
import { MissionsDashboard } from "@/components/missions-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own weekly check-ins and Summer Survivor; anyone
// else sees the empty states.
export default async function MissionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [progress, params] = await Promise.all([getMemberProgress(requestTime()), searchParams]);
  const notice = <ActionNotice outcome={params.survivor} />;
  if (progress.kind === "linked") {
    const { core, entitlements, bonusMissions, season, workouts } = progress.home;
    return <>{notice}<MissionsDashboard data={{ core, entitlements, bonusMissions, season, workouts }} /></>;
  }
  return <>{notice}<MissionsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} /></>;
}
