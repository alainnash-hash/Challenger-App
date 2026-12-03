// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), otp: vi.fn(), exchange: vi.fn(), signOut: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit, clientAddress: () => "203.0.113.7" }));
import { POST as requestEmail } from "@/app/api/auth/email/route";
import { GET as callback } from "@/app/auth/callback/route";
import { POST as signOut } from "@/app/auth/sign-out/route";

const origin = "https://app.example.test";
function emailRequest(body: unknown = { email: "member@example.test" }, requestOrigin: string | null = origin) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (requestOrigin !== null) headers.set("Origin", requestOrigin);
  return new Request(`${origin}/api/auth/email`, { method: "POST", headers, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_EMAIL_ENABLED", "true"); vi.stubEnv("AUTH_SITE_URL", origin);
  mocks.createClient.mockResolvedValue({ auth: { signInWithOtp: mocks.otp, exchangeCodeForSession: mocks.exchange, signOut: mocks.signOut } });
  mocks.otp.mockResolvedValue({ error: null });
  mocks.limit.mockResolvedValue("ok");
});
afterEach(() => vi.unstubAllEnvs());

describe("requesting a magic link", () => {
  it.each([undefined, "", "false"])("never contacts Auth while delivery is disabled (%j)", async (flag) => {
    vi.stubEnv("AUTH_EMAIL_ENABLED", flag);
    expect((await requestEmail(emailRequest())).status).toBe(503);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it("fails closed when the site origin is missing", async () => {
    vi.stubEnv("AUTH_SITE_URL", undefined);
    expect((await requestEmail(emailRequest())).status).toBe(503);
    expect(mocks.otp).not.toHaveBeenCalled();
  });
  it.each([null, "https://other.example.test", "null"])("rejects missing/cross-site Origin %j", async (value) => {
    expect((await requestEmail(emailRequest(undefined, value))).status).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it.each([{ email: "invalid" }, {}, { email: "member@example.test", redirect: "https://other.example.test" }])("rejects invalid input", async (body) => {
    expect((await requestEmail(emailRequest(body))).status).toBe(400);
    expect(mocks.otp).not.toHaveBeenCalled();
  });
  it("sends the normalized email and a fixed configured PKCE callback", async () => {
    const response = await requestEmail(emailRequest({ email: " MEMBER@EXAMPLE.TEST " }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.otp).toHaveBeenCalledWith({ email: "member@example.test", options: { shouldCreateUser: true, emailRedirectTo: `${origin}/auth/callback` } });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("counts the address and the recipient before requesting any email", async () => {
    await requestEmail(emailRequest({ email: " MEMBER@EXAMPLE.TEST " }));
    expect(mocks.limit.mock.calls).toEqual([
      ["auth-email-address", "203.0.113.7", 20, 900],
      ["auth-email-recipient", "member@example.test", 3, 900],
    ]);
  });
  it.each([["ok", "limited"], ["limited", "ok"]])("refuses without contacting Auth once a limit is spent (%s/%s)", async (address, recipient) => {
    mocks.limit.mockResolvedValueOnce(address).mockResolvedValueOnce(recipient);
    const response = await requestEmail(emailRequest());
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
  it("fails closed when the limiter cannot answer", async () => {
    mocks.limit.mockResolvedValueOnce("ok").mockResolvedValueOnce("unavailable");
    expect((await requestEmail(emailRequest())).status).toBe(503);
    expect(mocks.otp).not.toHaveBeenCalled();
  });
  it("does not spend the limit on rejected requests", async () => {
    await requestEmail(emailRequest({ email: "invalid" }));
    await requestEmail(emailRequest(undefined, "https://other.example.test"));
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it("keeps account existence and provider messages private", async () => {
    mocks.otp.mockResolvedValue({ error: { status: 400, message: "fixture-private-account-details" } });
    expect(await (await requestEmail(emailRequest())).json()).toEqual({ ok: true });
  });
  it("handles provider rate limits without retrying or exposing details", async () => {
    mocks.otp.mockResolvedValue({ error: { status: 429, message: "fixture-private-details" } });
    const response = await requestEmail(emailRequest());
    expect(response.status).toBe(429);
    expect(await response.text()).not.toContain("fixture-private");
    expect(mocks.otp).toHaveBeenCalledOnce();
  });
  it("handles SMTP and network failures", async () => {
    mocks.otp.mockResolvedValue({ error: { status: 500, message: "fixture-private-key" } });
    let response = await requestEmail(emailRequest());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("fixture-private");
    mocks.otp.mockRejectedValue(new Error("fixture-private-network"));
    response = await requestEmail(emailRequest());
    expect(response.status).toBe(503);
  });
});

describe("PKCE callback", () => {
  it.each(["", "?code=", "?code=first&code=second", "?error=fixture-private-provider-message"])("rejects invalid callbacks %s without contacting Auth", async (query) => {
    const response = await callback(new Request(`${origin}/auth/callback${query}`));
    expect(response.headers.get("location")).toBe("/join?error=invalid_link");
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
  it("exchanges a valid code and ignores arbitrary redirect inputs", async () => {
    mocks.exchange.mockResolvedValue({ data: { session: { access_token: "fixture-session" } }, error: null });
    const response = await callback(new Request(`${origin}/auth/callback?code=fixture-code&next=https://other.example.test`));
    expect(mocks.exchange).toHaveBeenCalledWith("fixture-code");
    expect(response.headers.get("location")).toBe("/account");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it("handles expired/reused links and missing PKCE cookies", async () => {
    mocks.exchange.mockResolvedValue({ data: { session: null }, error: { message: "fixture-private-expired-code" } });
    expect((await callback(new Request(`${origin}/auth/callback?code=fixture-expired`))).headers.get("location")).toBe("/join?error=invalid_link");
    mocks.exchange.mockRejectedValue(new Error("fixture-private-network"));
    expect((await callback(new Request(`${origin}/auth/callback?code=fixture-expired`))).status).toBe(303);
  });
  it("retains the browser origin when the server request URL has an internal host", async () => {
    mocks.exchange.mockResolvedValue({ data: { session: { access_token: "fixture-session" } }, error: null });
    const response = await callback(new Request("http://localhost:3100/auth/callback?code=fixture-code"));
    expect(response.headers.get("location")).toBe("/account");
  });
});

describe("signing out", () => {
  it("uses POST and signs out this device with a fixed redirect", async () => {
    mocks.signOut.mockResolvedValue({ error: null });
    const response = await signOut(new Request(`${origin}/auth/sign-out?next=https://other.example.test`, { method: "POST", headers: { Origin: origin } }));
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.headers.get("location")).toBe("/join?status=signed_out");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("rejects cross-site sign-out before touching a session", async () => {
    expect((await signOut(new Request(`${origin}/auth/sign-out`, { method: "POST", headers: { Origin: "https://other.example.test" } }))).status).toBe(403);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
  it("uses the configured public origin behind an internal proxy host", async () => {
    mocks.signOut.mockResolvedValue({ error: null });
    const response = await signOut(new Request("http://localhost:3100/auth/sign-out", { method: "POST", headers: { Origin: origin } }));
    expect(response.headers.get("location")).toBe("/join?status=signed_out");
  });
  it("offers a retry when sign-out is not confirmed", async () => {
    mocks.signOut.mockResolvedValue({ error: { message: "fixture-private-details" } });
    const response = await signOut(new Request(`${origin}/auth/sign-out`, { method: "POST", headers: { Origin: origin } }));
    expect(response.headers.get("location")).toBe("/account?error=sign_out");
  });
});
