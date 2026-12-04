import { MissionsDashboard } from "@/components/missions-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own weekly check-ins; anyone else sees the empty states.
export default async function MissionsPage() {
  const progress = await getMemberProgress(requestTime());
  if (progress.kind === "linked") {
    const { core, entitlements, bonusMissions, season } = progress.home;
    return <MissionsDashboard data={{ core, entitlements, bonusMissions, season }} />;
  }
  return <MissionsDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
}
