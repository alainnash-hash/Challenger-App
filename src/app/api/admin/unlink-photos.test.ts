import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), sync: vi.fn(), unlink: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), drain: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/ahp-sync/client", () => ({ createAhpSyncClient: mocks.sync }));
vi.mock("@/lib/member/store", () => ({ supabaseLinkStore: () => ({}) }));
vi.mock("@/lib/member/link", () => ({ staffLinkMembership: vi.fn(), staffUnlinkMembership: mocks.unlink }));
vi.mock("@/lib/photos/purge", () => ({ drainPhotoQueueQuietly: mocks.drain }));
vi.mock("@/lib/admin/store", () => ({ adminStore: () => ({ claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit }) }));
import { POST as unlink } from "./unlink/route";

// Synthetic key and ids. Unlinking removes the member's photos in the database (a trigger queues their files);
// the route then clears the queue straight away, and the daily run is the backstop.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const body = { memberId: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21", actor: { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" },
  requestId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", reason: "Linked to the wrong membership" };
const post = () => new Request("https://rewards.example.test/api/admin/unlink", {
  method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.sync.mockReturnValue({});
  mocks.claim.mockResolvedValue(null);
});

describe("unlinking clears the member's photo files", () => {
  it("clears the delete queue after a successful unlink", async () => {
    mocks.unlink.mockResolvedValue({ outcome: "unlinked", previousMemberNumber: "1126" });
    expect((await unlink(post())).status).toBe(200);
    expect(mocks.drain).toHaveBeenCalledTimes(1);
  });
  it.each(["member_not_found", "unavailable"])("does not when the unlink did not happen (%s)", async (outcome) => {
    mocks.unlink.mockResolvedValue({ outcome });
    await unlink(post());
    expect(mocks.drain).not.toHaveBeenCalled();
  });
});
