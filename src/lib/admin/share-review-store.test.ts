import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { adminStore } from "./store";

// A fake server client that answers rpc() the way PostgREST does: { data, error }.
function storeWith(answer: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data: answer, error });
  return { rpc, store: adminStore({ rpc } as unknown as Parameters<typeof adminStore>[0]) };
}
const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";

describe("story-share review store", () => {
  it("lists shares as the dashboard shape: camelCase, ISO times, gym member number", async () => {
    const { rpc, store } = storeWith([{
      id, member_number: "T-0001", week_start: "2026-12-07", claimed_at: "2026-12-08 01:00:00+00", points: 10,
      review_state: "seen", reviewed_at: "2026-12-08 02:00:00+00", reviewed_by: "Reception One", review_note: "ok",
      kind: "story", recipe_title: null,
    }, {
      id: "x", member_number: null, week_start: "2026-12-14", claimed_at: "2026-12-15T01:00:00Z", points: 0,
      review_state: "new", reviewed_at: null, reviewed_by: null, review_note: null, kind: "story", recipe_title: null,
    }, {
      id: "r", member_number: "T-0002", week_start: "2026-12-14", claimed_at: "2026-12-16T03:00:00Z", points: 10,
      review_state: "new", reviewed_at: null, reviewed_by: null, review_note: null, kind: "recipe", recipe_title: "Dubai Choc Cream of Rice",
    }]);
    expect(await store.shareClaims("all", 20)).toEqual([
      { id, memberNumber: "T-0001", weekStart: "2026-12-07", claimedAt: "2026-12-08T01:00:00.000Z", points: 10,
        reviewState: "seen", reviewedAt: "2026-12-08T02:00:00.000Z", reviewedBy: "Reception One", reviewNote: "ok", kind: "story", recipeTitle: null },
      { id: "x", memberNumber: null, weekStart: "2026-12-14", claimedAt: "2026-12-15T01:00:00.000Z", points: 0,
        reviewState: "new", reviewedAt: null, reviewedBy: null, reviewNote: null, kind: "story", recipeTitle: null },
      { id: "r", memberNumber: "T-0002", weekStart: "2026-12-14", claimedAt: "2026-12-16T03:00:00.000Z", points: 10,
        reviewState: "new", reviewedAt: null, reviewedBy: null, reviewNote: null, kind: "recipe", recipeTitle: "Dubai Choc Cream of Rice" },
    ]);
    expect(rpc).toHaveBeenCalledWith("admin_share_claims", { p_state: "all", p_limit: 20 });
    await store.shareClaims("new", 5);
    expect(rpc).toHaveBeenLastCalledWith("admin_share_claims", { p_state: "new", p_limit: 5 });
  });
  it("a function that predates recipe shares (no kind or recipe_title) answers as story shares", async () => {
    const { store } = storeWith([{
      id, member_number: "T-0001", week_start: "2026-12-07", claimed_at: "2026-12-08T01:00:00Z", points: 10,
      review_state: "new", reviewed_at: null, reviewed_by: null, review_note: null,
    }]);
    expect(await store.shareClaims("new", 5)).toEqual([expect.objectContaining({ kind: "story", recipeTitle: null })]);
  });
  it("reads the badge count as a number", async () => {
    const { rpc, store } = storeWith(7);
    expect(await store.shareNewCount()).toBe(7);
    expect(rpc).toHaveBeenCalledWith("admin_share_new_count");
    expect(await storeWith(null).store.shareNewCount()).toBe(0);
  });
  it("sends the review exactly as asked and reads the function's snake_case answer", async () => {
    const { rpc, store } = storeWith({ result: "ok", id, review_state: "reversed", points_reversed: 10 });
    const request = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
    expect(await store.reviewShare({ id, action: "reverse", note: null, actor: "Reception One", requestId: request }))
      .toEqual({ result: "ok", id, reviewState: "reversed", pointsReversed: 10 });
    expect(rpc).toHaveBeenCalledWith("admin_share_review", { p_id: id, p_action: "reverse", p_note: null, p_actor: "Reception One", p_request_id: request });
  });
  it("an empty or odd answer is 'unavailable', and a database error is thrown (the route turns it into 503)", async () => {
    expect((await storeWith(null).store.reviewShare({ id, action: "seen", note: null, actor: "x", requestId: id })).result).toBe("unavailable");
    await expect(storeWith(null, new Error("db down")).store.reviewShare({ id, action: "seen", note: null, actor: "x", requestId: id })).rejects.toThrow("db down");
    await expect(storeWith(null, new Error("db down")).store.shareClaims("new", 5)).rejects.toThrow("db down");
  });
});
