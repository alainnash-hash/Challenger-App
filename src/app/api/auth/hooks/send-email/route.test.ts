// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/code-delivery", async (original) => ({
  ...(await original<typeof import("@/lib/auth/code-delivery")>()),
  sendSignInCode: mocks.send,
}));
import { POST } from "./route";

const key = Buffer.from("fixture-hook-key-not-a-real-secret");
const secret = `v1,whsec_${key.toString("base64")}`;
const payload = (type = "magiclink", token = "123456") => JSON.stringify({
  user: { id: "u1", email: "Member@Example.test" },
  email_data: { token, token_hash: "h", redirect_to: "", email_action_type: type, site_url: "", token_new: "", token_hash_new: "" },
});
function hook(body = payload(), sign = true, at = Math.floor(Date.now() / 1000)) {
  const headers = new Headers({ "Content-Type": "application/json", "webhook-id": "msg_1", "webhook-timestamp": String(at) });
  if (sign) headers.set("webhook-signature", `v1,${createHmac("sha256", key).update(`msg_1.${at}.${body}`).digest("base64")}`);
  return new Request("https://app.example.test/api/auth/hooks/send-email", { method: "POST", headers, body });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GHL_API_KEY", "fixture-ghl-token");
  vi.stubEnv("GHL_LOCATION_ID", "fixture-location");
  vi.stubEnv("SUPABASE_AUTH_HOOK_SECRET", secret);
  mocks.send.mockResolvedValue("sent");
});
afterEach(() => vi.unstubAllEnvs());

describe("Supabase send-email hook", () => {
  it("delivers the code for a signed sign-in request", async () => {
    const response = await POST(hook());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(mocks.send).toHaveBeenCalledWith("member@example.test", "123456", expect.objectContaining({ GHL_LOCATION_ID: "fixture-location" }));
  });
  it("delivers the 8-digit codes the hosted project sends", async () => {
    expect((await POST(hook(payload("magiclink", "12345678")))).status).toBe(200);
    expect(mocks.send).toHaveBeenCalledWith("member@example.test", "12345678", expect.anything());
  });
  it.each(["signup", "email"])("treats %s as a sign-in code too", async (type) => {
    expect((await POST(hook(payload(type)))).status).toBe(200);
    expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("acknowledges an unknown address the same way as a known one", async () => {
    mocks.send.mockResolvedValue("unknown-contact");
    expect((await POST(hook())).status).toBe(200);
  });
  it.each(["recovery", "email_change", "invite", "password_changed_notification"])("does not send unused email type %s", async (type) => {
    expect((await POST(hook(payload(type)))).status).toBe(200);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([
    ["no signature", () => hook(payload(), false)],
    ["an old timestamp", () => hook(payload(), true, Math.floor(Date.now() / 1000) - 600)],
    ["a tampered body", () => { const signed = hook(); return new Request(signed.url, { method: "POST", headers: signed.headers, body: payload("magiclink", "654321") }); }],
  ])("rejects %s without sending", async (_label, make) => {
    const response = await POST(make());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: { http_code: 401, message: "Invalid signature." } });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it.each([["a non-numeric code", payload("magiclink", "12ab56")], ["malformed JSON", "{"]])("rejects %s", async (_label, body) => {
    expect((await POST(hook(body))).status).toBe(400);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("reports a delivery failure to Supabase without details", async () => {
    mocks.send.mockRejectedValue(new Error("fixture-private-ghl-error"));
    const response = await POST(hook());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("fixture-private");
  });
  it("refuses everything while delivery is not configured", async () => {
    vi.stubEnv("SUPABASE_AUTH_HOOK_SECRET", "");
    expect((await POST(hook())).status).toBe(500);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("refuses an oversized body before reading it", async () => {
    const big = hook("x".repeat(40_000));
    expect((await POST(big)).status).toBe(413);
  });
});
