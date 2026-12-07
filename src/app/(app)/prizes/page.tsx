import type { Metadata } from "next";
import Link from "next/link";
import { PrizesView } from "@/components/prizes-view";
import { getMemberProgress } from "@/lib/member/progress.server";
import { getPrizeFacts } from "@/lib/member/prizes.server";
import { requestTime } from "@/lib/request-time";

export const metadata: Metadata = { title: "Prizes" };

// The Summer Survivor card on Home opens this (Nash, 7 Dec).
export default async function PrizesPage() {
  const now = requestTime();
  const [progress, facts] = await Promise.all([getMemberProgress(now), getPrizeFacts(now)]);
  const season = progress.kind === "linked" ? progress.home.season : undefined;
  if (!season) {
    return <div className="missions-access">
      <p>{progress.kind === "unavailable" ? "We couldn’t load the prizes. Please try again." : "The prizes appear once your gym membership is linked and a season is on."}</p>
      <Link href="/" prefetch={false}>Back to Home</Link>
    </div>;
  }
  return <PrizesView season={season} facts={facts} />;
}
