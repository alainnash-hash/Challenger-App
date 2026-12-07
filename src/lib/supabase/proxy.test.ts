// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CookieMethodsServer } from "@supabase/ssr";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), claims: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createClient }));
import { updateSession } from "./proxy";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "fixture-public-key");
  mocks.createClient.mockReturnValue({ auth: { getClaims: mocks.claims } });
});
afterEach(() => vi.unstubAllEnvs());

describe("auth session refresh proxy", () => {
  it("propagates refreshed request/response cookies and cache headers", async () => {
    const request = new NextRequest("https://app.example.test/account", { headers: { Cookie: "fixture-session=old" } });
    mocks.claims.mockImplementation(async () => {
      const adapter = mocks.createClient.mock.calls[0]?.[2].cookies as CookieMethodsServer;
      expect(await adapter.getAll()).toEqual([{ name: "fixture-session", value: "old" }]);
      await adapter.setAll?.([{ name: "fixture-session", value: "refreshed", options: { httpOnly: true, secure: true, path: "/" } }], {
        "Cache-Control": "private, no-store", "Expires": "0", "Pragma": "no-cache",
      });
    });
    const response = await updateSession(request);
    expect(request.cookies.get("fixture-session")?.value).toBe("refreshed");
    expect(response.cookies.get("fixture-session")?.value).toBe("refreshed");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("pragma")).toBe("no-cache");
    expect(mocks.claims).toHaveBeenCalledOnce();
  });
  it("does not cache anonymous or failed refresh responses", async () => {
    mocks.claims.mockRejectedValue(new Error("fixture-private-network"));
    const response = await updateSession(new NextRequest("https://app.example.test/account"));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.cookies.getAll()).toEqual([]);
  });
  it("fails closed downstream when configuration is unavailable", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    const response = await updateSession(new NextRequest("https://app.example.test/join"));
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  // Nash, 7 Dec: the welcome splash is the front door. Home sends anyone signed out there before anything renders.
  it("sends a signed-out visitor from Home to the welcome splash before the page renders", async () => {
    mocks.claims.mockResolvedValue({ data: null, error: null });
    const response = await updateSession(new NextRequest("https://app.example.test/?survivor=joined"), {}, { signedOutTo: "/join" });
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://app.example.test/join");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("keeps a signed-in member on Home", async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: "fixture-user" } }, error: null });
    const response = await updateSession(new NextRequest("https://app.example.test/"), {}, { signedOutTo: "/join" });
    expect(response.headers.get("location")).toBeNull();
  });
  it("does not redirect when the session could not be checked (Home shows its own error instead)", async () => {
    mocks.claims.mockResolvedValue({ data: null, error: new Error("fixture-network") });
    expect((await updateSession(new NextRequest("https://app.example.test/"), {}, { signedOutTo: "/join" })).headers.get("location")).toBeNull();
    mocks.claims.mockRejectedValue(new Error("fixture-network"));
    expect((await updateSession(new NextRequest("https://app.example.test/"), {}, { signedOutTo: "/join" })).headers.get("location")).toBeNull();
  });
  it("only redirects where asked to", async () => {
    mocks.claims.mockResolvedValue({ data: null, error: null });
    expect((await updateSession(new NextRequest("https://app.example.test/missions"))).headers.get("location")).toBeNull();
  });
  it("suppresses callback referrers at the proxy as well as the route", async () => {
    const response = await updateSession(new NextRequest("https://app.example.test/auth/callback?code=fixture-private-code"));
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
