import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
import { feedToCommunity } from "./community.server";

// Synthetic feed rows, as community_feed() returns them (migration 20261208060000 adds the author's best badge).
const row = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Sam", initial: "S", posted_at: "2026-12-09T01:00:00.000Z", body: "Great session", mission_title: null,
  high_fives: 0, mine: false, high_fived: false, reply_count: 0, replies: [], ...over,
}) as Parameters<typeof feedToCommunity>[0][number];
const reply = (over: Record<string, unknown> = {}) => ({ id: "r1", name: "Jo", initial: "J", posted_at: "2026-12-09T02:00:00.000Z", body: "Nice", mine: false, ...over });

describe("the author's badge on a Community post", () => {
  it("is the one best badge the database sent, as `badge` on the author", () => {
    const [post] = feedToCommunity([row({ badge: "streak-26" })]).posts;
    expect(post!.author).toEqual({ name: "Sam", initials: "S", colour: "grey", badge: "streak-26" });
  });
  it("is left off when the author has none (null or absent): the author has no badge key at all", () => {
    for (const badge of [null, undefined]) expect(Object.keys(feedToCommunity([row({ badge })]).posts[0]!.author)).not.toContain("badge");
    expect(Object.keys(feedToCommunity([row()]).posts[0]!.author)).not.toContain("badge");
  });
  it("never lets an unknown id through (an old or odd value is simply left off)", () => {
    for (const badge of ["gold-star", "", "STREAK-4", 5, {}, ["streak-4"]]) expect(Object.keys(feedToCommunity([row({ badge })]).posts[0]!.author)).not.toContain("badge");
  });
  it("is checked against all eleven ids", () => {
    for (const badge of ["streak-4", "streak-8", "streak-12", "streak-26", "streak-52", "early-bird", "monthly-challenge", "core-mission", "contributor", "first-post", "summer-survivor"]) {
      expect(feedToCommunity([row({ badge })]).posts[0]!.author.badge).toBe(badge);
    }
  });
});

describe("a replier's badge", () => {
  it("is carried on the reply, or left off", () => {
    const [post] = feedToCommunity([row({ reply_count: 3, replies: [reply({ badge: "early-bird" }), reply({ id: "r2", badge: null }), reply({ id: "r3", badge: "gold-star" })] })]).posts;
    expect(post!.replies![0]!.badge).toBe("early-bird");
    expect(Object.keys(post!.replies![1]!)).not.toContain("badge");
    expect(Object.keys(post!.replies![2]!)).not.toContain("badge");
  });
  it("leaves the rest of the mapping as it was", () => {
    const [post] = feedToCommunity([row({ mine: true, reply_count: 1, replies: [reply({ mine: true })] })]).posts;
    expect(post).toMatchObject({ id: "p1", kind: "post", text: "Great session", mine: true, replyCount: 1 });
    expect(post!.author.colour).toBe("lime");
    expect(post!.replies![0]).toMatchObject({ id: "r1", name: "Jo", initials: "J", colour: "lime", text: "Nice", mine: true });
  });
});
