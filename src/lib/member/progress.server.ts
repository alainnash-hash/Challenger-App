import "server-only";

import { createClient } from "@/lib/supabase/server";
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
      .select("first_name, nickname, status, link_issue, entitlements").eq("auth_user_id", auth.user.id).maybeSingle();
    if (memberError) return { kind: "unavailable" };
    if (!member || member.status !== "active") {
      return { kind: "unlinked", linkIssue: (member?.link_issue as LinkIssue | null) ?? null };
    }

    const [settings, days, balance] = await Promise.all([
      client.from("settings").select("timezone, core_checkins_per_week").single(),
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
