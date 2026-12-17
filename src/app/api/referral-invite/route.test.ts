// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The friend's form (Bring a friend v2, 17 Dec). Same-origin, checked input, rate limits before any write, and the
// same thank-you whatever happened, so the page reveals nothing about who is invited or a member.
const mocks = vi.hoisted(() => ({ limit: vi.fn(), submit: vi.fn(), info: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit, clientAddress: () => "203.0.113.7" }));
vi.mock("@/lib/admin/store", () => ({ adminStore: () => ({ submitReferralInvite: mocks.submit }) }));
import { POST } from "./route";

const origin = "https://app.example.test";
const body = { code: "ABCDEFGH", firstName: "Alex", lastName: "Ng", email: " Alex@Example.COM ", mobile: "0412 345 678", consent: true, website: "" };
function post(data: unknown = body, from: string | null = origin) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (from !== null) headers.set("Origin", from);
  return new Request(`${origin}/api/referral-invite`, { method: "POST", headers, body: JSON.stringify(data) });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_SITE_URL", origin);
  mocks.limit.mockResolvedValue("ok");
  mocks.submit.mockResolvedValue("stored");
  vi.spyOn(console, "info").mockImplementation(mocks.info);
  vi.spyOn(console, "error").mockImplementation(mocks.info);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("the friend's form", () => {
  it("stores the friend with a lower-cased email and a normalised mobile", async () => {
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.submit).toHaveBeenCalledWith({ code: "ABCDEFGH", firstName: "Alex", lastName: "Ng", email: "alex@example.com", mobile: "+61412345678" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each(["duplicate", "self", "unknown", "off", "invalid"])("thanks the friend the same way when the store says %s", async (result) => {
    mocks.submit.mockResolvedValue(result);
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("thanks a bot that filled the hidden field, and stores nothing", async () => {
    const response = await POST(post({ ...body, website: "https://spam.example" }));
    expect(response.status).toBe(200);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("says which field is wrong", async () => {
    const response = await POST(post({ ...body, consent: false }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid", field: "consent" });
    expect((await (await POST(post({ ...body, mobile: "03 9123 4567" }))).json()).field).toBe("mobile");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it.each([null, "https://other.example.test"])("refuses a post from %j", async (from) => {
    expect((await POST(post(body, from))).status).toBe(403);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("counts the address and the code before storing", async () => {
    await POST(post());
    expect(mocks.limit.mock.calls).toEqual([
      ["referral-invite-address", "203.0.113.7", 20, 3600],
      ["referral-invite-code", "ABCDEFGH", 30, 86400],
    ]);
  });

  it.each([["limited", "ok"], ["ok", "limited"]])("slows down when a limit is reached (%s, %s)", async (a, b) => {
    mocks.limit.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    expect((await POST(post())).status).toBe(429);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("refuses when the limiter or the store can't answer", async () => {
    mocks.limit.mockResolvedValueOnce("unavailable").mockResolvedValueOnce("ok");
    expect((await POST(post())).status).toBe(503);
    mocks.limit.mockResolvedValue("ok");
    mocks.submit.mockRejectedValue(new Error("db down"));
    expect((await POST(post())).status).toBe(503);
  });

  it("never logs the friend's email or mobile", async () => {
    await POST(post());
    mocks.submit.mockRejectedValue(new Error("db down alex@example.com"));
    await POST(post());
    const logged = JSON.stringify(mocks.info.mock.calls);
    expect(logged).not.toMatch(/alex@example\.com|412345678/i);
  });
});
