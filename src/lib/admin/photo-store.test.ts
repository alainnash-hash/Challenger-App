import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { adminStore } from "./store";

// A fake server client: every query-builder call returns the same chain, which resolves to the table's rows.
function chain(result: { data: unknown; error: unknown }) {
  const proxy: unknown = new Proxy(() => undefined, {
    get: (_target, property) => property === "then" ? (resolve: (value: unknown) => void) => resolve(result) : () => proxy,
  });
  return proxy;
}
const storeWith = (tables: Record<string, unknown>, rpcAnswer: unknown = null) => {
  const from = vi.fn((table: string) => chain({ data: tables[table] ?? [], error: null }));
  const rpc = vi.fn().mockResolvedValue({ data: rpcAnswer, error: null });
  return { from, rpc, store: adminStore({ from, rpc } as unknown as Parameters<typeof adminStore>[0]) };
};
const post = (id: string, photo: unknown) => ({
  id, body: "Made this", created_at: "2026-12-08T01:00:00Z", hidden_at: null, members: { clubfit_member_id: "T-0001", nickname: "Sam", first_name: "Sam" },
  season_missions: null, high_fives: [{ count: 0 }], community_photos: photo,
});

describe("the moderation posts list carries each post's photo", () => {
  it("adds photo {id, alt, state} (live or held), or null, and asks for the photo columns", async () => {
    const { from, store } = storeWith({ community_posts: [
      post("p1", { photo_id: "ph1", alt: "A bowl of cream of rice", status: "live" }),
      post("p2", { photo_id: "ph2", alt: "Waiting", status: "held" }),
      post("p3", null),
      post("p4", [{ photo_id: "ph4", alt: "As an array", status: "live" }]),
    ] });
    const posts = await store.communityPosts(50);
    expect(posts.map((p) => p.photo)).toEqual([
      { id: "ph1", alt: "A bowl of cream of rice", state: "live" }, { id: "ph2", alt: "Waiting", state: "held" }, null, { id: "ph4", alt: "As an array", state: "live" },
    ]);
    expect(from).toHaveBeenCalledWith("community_posts");
  });
  it("keeps the earlier fields as they were", async () => {
    const { store } = storeWith({ community_posts: [post("p1", null)] });
    expect((await store.communityPosts(50))[0]).toMatchObject({ id: "p1", memberNumber: "T-0001", displayName: "Sam", body: "Made this", highFives: 0, hidden: false, replyCount: 0, replies: [] });
  });
});

describe("photo staff actions", () => {
  it("finds a photo's file, deletes, approves", async () => {
    const found = storeWith({}, [{ path: "m/p.jpg" }]);
    expect(await found.store.photoPath("ph1")).toBe("m/p.jpg");
    expect(found.rpc).toHaveBeenCalledWith("admin_photo_path", { p_photo: "ph1" });
    expect(await storeWith({}, []).store.photoPath("ph1")).toBeNull();
    const deleted = storeWith({}, { result: "deleted" });
    expect(await deleted.store.deletePhoto("ph1", "Reception One")).toBe("deleted");
    expect(deleted.rpc).toHaveBeenCalledWith("admin_photo_delete", { p_photo: "ph1", p_staff: "Reception One" });
    const approved = storeWith({}, { result: "approved" });
    expect(await approved.store.approvePhoto("ph1", "Reception One")).toBe("approved");
    expect(approved.rpc).toHaveBeenCalledWith("admin_photo_approve", { p_photo: "ph1", p_staff: "Reception One" });
  });
});
