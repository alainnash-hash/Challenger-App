import "server-only";

import type { CommunityData } from "@/lib/domain/community";
import { createClient } from "@/lib/supabase/server";

export type CommunityLoad =
  | { kind: "signed_out" | "unlinked" | "unavailable" }
  | { kind: "linked"; data: CommunityData };

type FeedReply = { id: string; name: string; initial: string; posted_at: string; body: string; mine: boolean };
type FeedRow = { id: string; name: string; initial: string; posted_at: string; body: string; mission_title: string | null; photo_id?: string | null; photo_alt?: string | null; photo_state?: string | null; high_fives: number; mine: boolean; high_fived: boolean; reply_count?: number; replies?: FeedReply[] | null };

// The Community feed for the signed-in member, through community_feed() with
// their own session: other members come back only as a nickname or first name.
export async function getCommunity(): Promise<CommunityLoad> {
  try {
    const client = await createClient();
    // Checked locally (getClaims), then both reads at once (speed, Nash 4 Dec).
    // The feed returns nothing to anyone who isn't a linked member anyway.
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError || !userId) return { kind: "signed_out" };
    const [memberRow, feed] = await Promise.all([
      client.from("members").select("status").eq("auth_user_id", userId).maybeSingle(),
      client.rpc("community_feed", { p_limit: 50 }),
    ]);
    if (memberRow.error) return { kind: "unavailable" };
    const member = memberRow.data;
    if (!member || member.status !== "active") return { kind: "unlinked" };
    const { data, error } = feed;
    if (error) return { kind: "unavailable" };
    return { kind: "linked", data: feedToCommunity((data ?? []) as FeedRow[]) };
  } catch {
    return { kind: "unavailable" };
  }
}

// The post's photo, shown through our own route (never a Storage address). A photo still waiting for staff
// is for its poster only: anyone else gets the post without it.
function photoOf(row: FeedRow) {
  if (!row.photo_id) return {};
  const held = row.photo_state === "held";
  if (held && !row.mine) return {};
  return {
    photo: {
      id: row.photo_id, src: `/api/community/photo/${row.photo_id}`,
      alt: (row.photo_alt?.trim() || "Photo shared by a member").slice(0, 160), state: held ? "held" as const : "live" as const,
    },
  };
}

export function feedToCommunity(rows: FeedRow[]): CommunityData {
  return {
    goal: null,
    posts: rows.map((row) => ({
      id: row.id,
      author: { name: row.name.slice(0, 40), initials: row.initial.slice(0, 3) || "M", colour: row.mine ? "lime" : "grey" },
      postedAt: new Date(row.posted_at).toISOString(),
      kind: "post",
      text: row.body,
      highFives: row.high_fives,
      mine: row.mine,
      highFived: row.high_fived,
      ...(row.mission_title ? { mission: row.mission_title.slice(0, 80) } : {}),
      ...photoOf(row),
      replyCount: row.reply_count ?? 0,
      replies: (row.replies ?? []).map((reply) => ({
        id: reply.id, name: reply.name.slice(0, 40), initials: reply.initial.slice(0, 3) || "M", colour: reply.mine ? "lime" as const : "grey" as const,
        postedAt: new Date(reply.posted_at).toISOString(), text: reply.body, mine: reply.mine,
      })),
    })),
  };
}
