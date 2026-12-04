import "server-only";

import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { getServerEnv, selfLinkEnabled } from "@/lib/env.server";
import { createClient } from "@/lib/supabase/server";
import type { LinkIssue } from "./link";

export type MembershipStatus =
  | { linked: true; memberNumber: string }
  | { linked: false; linkIssue: LinkIssue | null; canLink: boolean };

// The signed-in member's own link state, read with their session (row level
// security limits it to their row). canLink is false until ahp-sync is set up.
export async function getMembershipStatus(): Promise<MembershipStatus> {
  let canLink = false;
  try {
    const env = getServerEnv();
    canLink = selfLinkEnabled(env) && createAhpSyncClient(env) !== null;
  } catch { canLink = false; }
  try {
    const client = await createClient();
    const { data: auth } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (!userId) return { linked: false, linkIssue: null, canLink };
    const { data } = await client.from("members").select("status, clubfit_member_id, link_issue").eq("auth_user_id", userId).maybeSingle();
    if (data?.status === "active" && data.clubfit_member_id) return { linked: true, memberNumber: data.clubfit_member_id };
    return { linked: false, linkIssue: (data?.link_issue as LinkIssue | null) ?? null, canLink };
  } catch {
    return { linked: false, linkIssue: null, canLink };
  }
}
