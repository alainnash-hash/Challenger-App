import type { Metadata } from "next";
import { YouProfile } from "@/components/you/you-profile";
import { getMemberProgress } from "@/lib/member/progress.server";
import { requestTime } from "@/lib/request-time";

export const metadata: Metadata = { title: "You" };

// The member's own training: read from the same rows as Home (no extra queries).
export default async function YouPage() {
  const progress = await getMemberProgress(requestTime());
  if (progress.kind === "linked") return <YouProfile data={progress.profile} name={progress.home.displayName} />;
  return <YouProfile state={progress.kind === "unavailable" ? "error" : "empty"} />;
}
