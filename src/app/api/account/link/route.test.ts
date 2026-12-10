import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), limit: vi.fn(), link: vi.fn(), sync: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test" }) }));
const env = vi.hoisted(() => ({ value: { REWARDS_SELF_LINK_ENABLED: "true" } as Record<string, string> }));
vi.mock("@/lib/env.server", () => ({ getServerEnv: () => env.value, selfLinkEnabled: (e: Record<string, string>) => e.REWARDS_SELF_LINK_ENABLED === "true" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser } }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/ahp-sync/client", () => ({ createAhpSyncClient: mocks.sync }));
vi.mock("@/lib/member/store", () => ({ supabaseLinkStore: () => ({}) }));
vi.mock("@/lib/member/link", () => ({ linkMembership: mocks.link }));
import { POST } from "./route";

const post = (origin: string | null = "https://rewards.example.test", accept?: string) =>
  new Request("https://rewards.example.test/api/account/link", { method: "POST", headers: { ...(origin ? { origin } : {}), ...(accept ? { accept } : {}) } });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "sam@example.test", app_metadata: { verified_email: "sam@example.test" } } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.sync.mockReturnValue({});
  mocks.link.mockResolvedValue("linked");
});

describe("link my membership", () => {
  it("does nothing while self-linking is switched off", async () => {
    env.value = {};
    expect((await POST(post())).headers.get("location")).toBe("/account?link=not_configured");
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.link).not.toHaveBeenCalled();
    env.value = { REWARDS_SELF_LINK_ENABLED: "true" };
  });
  it("links with the signed-in member's own email and returns to the account page", async () => {
    const response = await POST(post());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/account?link=linked");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.link).toHaveBeenCalledWith(expect.objectContaining({ userId: "user-1", email: "sam@example.test" }));
    expect(mocks.limit).toHaveBeenCalledWith("account-link", "user-1", 5, 900);
  });
  it("refuses an email changed after the code sign-in (security review HIGH #1)", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "victim@example.test", app_metadata: { verified_email: "sam@example.test" } } }, error: null });
    expect((await POST(post())).headers.get("location")).toBe("/account?link=reverify");
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "sam@example.test", app_metadata: {} } }, error: null });
    expect((await POST(post())).headers.get("location")).toBe("/account?link=reverify");
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it("refuses a form posted from another site", async () => {
    expect((await POST(post("https://evil.example.test"))).status).toBe(403);
    expect((await POST(post(null))).status).toBe(403);
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it("sends a signed-out visitor to sign in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { status: 401 } });
    expect((await POST(post())).headers.get("location")).toBe("/join");
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it("limits repeated tries and fails closed", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect((await POST(post())).headers.get("location")).toBe("/account?link=limited");
    mocks.limit.mockResolvedValue("unavailable");
    expect((await POST(post())).headers.get("location")).toBe("/account?link=unavailable");
    mocks.limit.mockResolvedValue("ok");
    mocks.link.mockRejectedValue(new Error("database down"));
    expect((await POST(post())).headers.get("location")).toBe("/account?link=unavailable");
  });
  // The Join page links by itself after the code, then joins (Nash, 10 Dec: "automatic they scan and get in").
  it("answers the app's own script in JSON: the outcome, or signed out", async () => {
    const json = () => post(undefined, "application/json");
    let response = await POST(json());
    expect(await response.json()).toEqual({ outcome: "linked" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    mocks.link.mockResolvedValue("none");
    expect(await (await POST(json())).json()).toEqual({ outcome: "none" });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    response = await POST(json());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ outcome: "signed_out" });
  });
  it("passes the reception outcomes through", async () => {
    mocks.link.mockResolvedValue("several");
    expect((await POST(post())).headers.get("location")).toBe("/account?link=several");
  });
});
