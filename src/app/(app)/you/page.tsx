import type { Metadata } from "next";
import { BadgesStrip } from "@/components/badges/badges-strip";
import { YouProfile } from "@/components/you/you-profile";
import { loadBadges } from "@/lib/badges/list.server";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

export const metadata: Metadata = { title: "You" };

// The member's own training: read from the same rows as Home. Badges sit near the top (Nash, 7 Dec), when on.
export default async function YouPage() {
  const [progress, badgeLoad] = await Promise.all([getMemberProgress(requestTime()), loadBadges()]);
  const badges = badgeLoad.kind === "linked" ? <BadgesStrip badges={badgeLoad.data.badges} nextUpIds={badgeLoad.data.nextUp} /> : undefined;
  if (progress.kind === "linked") return <YouProfile data={progress.profile} name={progress.home.displayName} badges={badges} />;
  return <YouProfile state={progress.kind === "unavailable" ? "error" : "empty"} />;
}
