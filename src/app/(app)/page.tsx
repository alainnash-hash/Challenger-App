import { redirect } from "next/navigation";
import { ActionNotice } from "@/components/action-notice";
import { BringAFriendFixNotice } from "@/components/bring-a-friend-fix-notice";
import { NewBadgeCard } from "@/components/badges/new-badge-card";
import { HomeDashboard } from "@/components/home-dashboard";
import { RecoveryLog } from "@/components/recovery-log";
import { loadBadges } from "@/lib/badges/list.server";
import { canLogRecovery } from "@/lib/domain/recovery";
import { getMemberProgress } from "@/lib/member/progress.server";
import { bringAFriendPoints } from "@/lib/member/referral-invites.server";
import { loadRecoveryToday } from "@/lib/recovery/member";
import { requestTime } from "@/lib/request-time";

// A linked member sees their own progress; a signed-in member who isn't linked sees the empty states.
export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const now = requestTime();
  const [progress, params, badges, recovery, friendPoints] = await Promise.all([getMemberProgress(now), searchParams, loadBadges(), loadRecoveryToday(), bringAFriendPoints()]);
  // Signed out: the welcome splash is the front door (Nash, 7 Dec). The proxy redirects first (src/proxy.ts); this
  // catches a session that ended between the two checks.
  if (progress.kind === "signed_out") redirect("/join");
  // Only for a member whose plan has the Recovery Room and who competes (the database answers; staff never see it).
  const recoveryCard = canLogRecovery(recovery) ? <RecoveryLog initial={recovery} source="app" look="home" /> : null;
  return <>
    <ActionNotice outcome={params.survivor} />
    {/* Nash, 23 Dec: the share link was broken until today; linked members are told once and asked to resend. */}
    {progress.kind === "linked" ? <BringAFriendFixNotice now={now} points={friendPoints} /> : null}
    {progress.kind === "linked" ? <HomeDashboard data={progress.home} recovery={recoveryCard} top={badges.kind === "linked" ? <NewBadgeCard badges={badges.data.badges} /> : null} />
      : <HomeDashboard state={progress.kind === "unavailable" ? "error" : "empty"} recovery={recoveryCard} />}
  </>;
}
