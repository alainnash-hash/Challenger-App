import { ActionNotice } from "@/components/action-notice";
import { HomeDashboard } from "@/components/home-dashboard";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own progress; anyone else sees the empty states.
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [progress, params] = await Promise.all([getMemberProgress(requestTime()), searchParams]);
  return <>
    <ActionNotice outcome={params.survivor} />
    {progress.kind === "linked" ? <HomeDashboard data={progress.home} />
      : <HomeDashboard state={progress.kind === "unavailable" ? "error" : "empty"} />}
  </>;
}
