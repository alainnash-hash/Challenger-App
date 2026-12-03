import "server-only";

import { after } from "next/server";
import { createAhpSyncClient } from "@/lib/ahp-sync/client";
import { getServerEnv } from "@/lib/env.server";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { backfill } from "./link";
import { supabaseLinkStore } from "./store";
import type { LinkIssue } from "./link";
import { homeFromRows, type MemberProgress } from "./progress";

// Reads only the signed-in member's own rows, with their session: row level
// security limits every query to them, so no member id is passed around.
export async function getMemberProgress(now: number): Promise<MemberProgress> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getUser();
    if (authError || !auth.user) {
      const status = (authError as { status?: number } | null)?.status ?? 0;
      return status >= 500 ? { kind: "unavailable" } : { kind: "signed_out" };
    }

    const { data: member, error: memberError } = await client.from("members")
      .select("id, first_name, nickname, status, link_issue, entitlements, clubfit_member_id, backfilled_at").eq("auth_user_id", auth.user.id).maybeSingle();
    if (memberError) return { kind: "unavailable" };
    if (!member || member.status !== "active") {
      return { kind: "unlinked", linkIssue: (member?.link_issue as LinkIssue | null) ?? null };
    }

    // Past visits didn't load when they linked: try again (at most every 10 minutes).
    // Runs after the page is sent, so Home never waits on it (M4).
    if (!member.backfilled_at && member.clubfit_member_id) {
      const { id, clubfit_member_id: number } = member;
      try { after(() => retryBackfill(id, number)); } catch { /* never let this affect Home (N4) */ }
    }

    const [settings, days, balance] = await Promise.all([
      client.from("settings").select("timezone, core_checkins_per_week, points_start_date").single(),
      // Newest first; about two and a half years of visits is plenty for a streak.
      client.from("attendance_days").select("local_date, kinds").order("local_date", { ascending: false }).limit(1000),
      client.rpc("my_points_balance"),
    ]);
    if (settings.error || !settings.data || days.error || balance.error || typeof balance.data !== "number") return { kind: "unavailable" };
    return { kind: "linked", home: homeFromRows({ member, settings: settings.data, days: days.data ?? [], balance: balance.data, now }) };
  } catch {
    return { kind: "unavailable" };
  }
}

async function retryBackfill(memberId: string, memberNumber: string) {
  try {
    if (await takeRateLimit("backfill-retry", memberId, 1, 600) !== "ok") return;
    const sync = createAhpSyncClient(getServerEnv());
    if (sync) await backfill({ memberId, memberNumber, store: supabaseLinkStore(), sync });
  } catch {
    // Tried again on a later visit.
  }
}
