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
  it("suppresses callback referrers at the proxy as well as the route", async () => {
    const response = await updateSession(new NextRequest("https://app.example.test/auth/callback?code=fixture-private-code"));
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
