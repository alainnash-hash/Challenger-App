import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), drain: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
vi.mock("@/lib/photos/purge", () => ({ drainPhotoQueueQuietly: mocks.drain }));
import { runMemberAction } from "./actions";

// Deleting a post deletes its photo row, and the database queues the files; the action clears the queue at once.
const post = new Request("https://rewards.example.test/api/community/delete", {
  method: "POST", body: new URLSearchParams({ post: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21" }).toString(),
  headers: { origin: "https://rewards.example.test", "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
});
const again = () => post.clone();

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
});

describe("deleting a post clears its photo files", () => {
  it("drains the queue after a post is deleted", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "deleted" }, error: null });
    const response = await runMemberAction(again(), "community", "delete");
    expect(await response.json()).toEqual({ outcome: "deleted" });
    expect(mocks.drain).toHaveBeenCalledTimes(1);
  });
  it("does not when nothing was deleted", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "not_found" }, error: null });
    await runMemberAction(again(), "community", "delete");
    expect(mocks.drain).not.toHaveBeenCalled();
  });
  it("does not for other actions", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "on" }, error: null });
    const high = new Request("https://rewards.example.test/api/community/high-five", { method: "POST", body: new URLSearchParams({ post: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21" }).toString(),
      headers: { origin: "https://rewards.example.test", "content-type": "application/x-www-form-urlencoded", accept: "application/json" } });
    await runMemberAction(high, "community", "high-five");
    expect(mocks.drain).not.toHaveBeenCalled();
  });
  it("a failure clearing the queue never changes the answer", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "deleted" }, error: null });
    mocks.drain.mockRejectedValue(new Error("storage down"));
    expect(await (await runMemberAction(again(), "community", "delete")).json()).toEqual({ outcome: "deleted" });
  });
});
