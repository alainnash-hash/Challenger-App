import { HomeDashboard } from "@/components/home-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own progress; anyone else sees the empty states.
export default async function HomePage() {
  const progress = await getMemberProgress(requestTime());
  if (progress.kind === "linked") return <HomeDashboard data={progress.home} />;
  return <HomeDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />;
}
