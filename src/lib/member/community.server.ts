import "server-only";

import { avatarSrc } from "@/lib/profile/avatar";
import { badgeSchema } from "@/lib/domain/badges";
import type { CommunityData } from "@/lib/domain/community";
import { badgesEnabled } from "@/lib/member/badges-flag.server";
import { sessionEnded } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";

export type CommunityLoad =
  | { kind: "signed_out" | "unlinked" | "unavailable" }
  | { kind: "linked"; data: CommunityData };

// badge: the author's one best badge (migration 20261208060000), shown after their name; null or absent when they have none.
type FeedReply = { id: string; name: string; initial: string; posted_at: string; body: string; mine: boolean; badge?: string | null; avatar?: string | null; coach?: boolean | null };
type FeedRow = { coach?: boolean | null; avatar?: string | null; badge?: string | null; id: string; name: string; initial: string; posted_at: string; body: string; mission_title: string | null; photo_id?: string | null; photo_alt?: string | null; photo_state?: string | null; high_fives: number; mine: boolean; high_fived: boolean; reply_count?: number; replies?: FeedReply[] | null };

// The Community feed for the signed-in member, through community_feed() with
// their own session: other members come back only as a nickname or first name.
export async function getCommunity(): Promise<CommunityLoad> {
  try {
    const client = await createClient();
    // Checked locally (getClaims), then both reads at once (speed, Nash 4 Dec).
    // The feed returns nothing to anyone who isn't a linked member anyway.
    const { data: auth, error: authError } = await client.auth.getClaims();
    const userId = auth?.claims?.sub;
    if (authError && !sessionEnded(authError)) return { kind: "unavailable" };
    if (authError || !userId) return { kind: "signed_out" };
    const [memberRow, feed, goal] = await Promise.all([
      client.from("members").select("status").eq("auth_user_id", userId).maybeSingle(),
      client.rpc("community_feed", { p_limit: 50 }),
      communityGoal(client),
    ]);
    if (memberRow.error) return { kind: "unavailable" };
    const member = memberRow.data;
    if (!member || member.status !== "active") return { kind: "unlinked" };
    const { data, error } = feed;
    if (error) return { kind: "unavailable" };
    return { kind: "linked", data: { ...feedToCommunity((data ?? []) as FeedRow[], { badges: await badgesEnabled() }), goal } };
  } catch {
    return { kind: "unavailable" };
  }
}

// The gym's goal for this month (migration 20261206010000): the gym's total and
// the member's own part, nothing about anyone else. No goal, or before the
// migration, means no card, never an error.
const monthName = new Intl.DateTimeFormat("en-AU", { month: "long", timeZone: "UTC" });
export function goalFromRow(row: unknown): CommunityData["goal"] {
  if (!row || typeof row !== "object") return null;
  const goal = row as { month?: unknown; target?: unknown; current?: unknown; yours?: unknown; reward?: unknown; min_visits?: unknown };
  const counts = [goal.target, goal.current, goal.yours, goal.min_visits].every((value) => Number.isSafeInteger(value) && (value as number) >= 0);
  if (!counts || typeof goal.month !== "string" || typeof goal.reward !== "string" || (goal.target as number) <= 0) return null;
  const month = Date.parse(`${goal.month.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(month)) return null;
  return { month: monthName.format(month), target: goal.target as number, current: goal.current as number, yours: goal.yours as number,
    reward: goal.reward.slice(0, 80), ...((goal.min_visits as number) > 0 ? { minVisits: goal.min_visits as number } : {}) };
}
async function communityGoal(client: Awaited<ReturnType<typeof createClient>>): Promise<CommunityData["goal"]> {
  try {
    const rpc = client.rpc.bind(client) as unknown as (fn: string) => PromiseLike<{ data: unknown; error: unknown }>;
    const { data, error } = await rpc("community_goal");
    return error ? null : goalFromRow(data);
  } catch {
    return null;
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

// A badge id the app knows, or nothing: anything else the database might send is left off.
const badgeOfValue = (value: unknown) => {
  const parsed = badgeSchema.safeParse(value);
  return parsed.success ? { badge: parsed.data } : {};
};

// A profile photo id becomes the app's own address for it; anything else is left off.
const avatarOf = (id: unknown) => {
  const src = typeof id === "string" ? avatarSrc(id) : undefined;
  return src ? { avatar: src } : {};
};

// Staff and the not-competing list show a Coach label (Nash, 8 Dec: "just add coach"); only a true flag counts.
const coachOf = (value: unknown) => (value === true ? { coach: true as const } : {});

// badges: false while Badges is dark (the BADGES flag): no badge is mapped onto any post or reply.
export function feedToCommunity(rows: FeedRow[], { badges = true }: { badges?: boolean } = {}): CommunityData {
  const badgeOf = (value: unknown) => (badges ? badgeOfValue(value) : {});
  return {
    goal: null,
    posts: rows.map((row) => ({
      id: row.id,
      author: { name: row.name.slice(0, 40), initials: row.initial.slice(0, 3) || "M", colour: row.mine ? "lime" : "grey", ...badgeOf(row.badge), ...avatarOf(row.avatar), ...coachOf(row.coach) },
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
        postedAt: new Date(reply.posted_at).toISOString(), text: reply.body, mine: reply.mine, ...badgeOf(reply.badge), ...avatarOf(reply.avatar), ...coachOf(reply.coach),
      })),
    })),
  };
}
