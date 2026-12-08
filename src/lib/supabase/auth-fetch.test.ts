// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { rateLimitGuard } from "./auth-fetch";

afterEach(() => vi.unstubAllGlobals());
const answer = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
const removal = [{ name: "sb-auth-token", value: "", options: { maxAge: 0 } }];

describe("a rate-limited refresh never signs a member out", () => {
  it("after a 429 from the token endpoint, drops the session deletion that follows, and passes the 429 on as it is", async () => {
    const guard = rateLimitGuard();
    answer(429);
    expect((await guard.fetch("https://x.supabase.co/auth/v1/token?grant_type=refresh_token", { method: "POST" })).status).toBe(429);
    expect(guard.keep(removal)).toEqual([]);
  });
  it("writes cookies as usual otherwise, including a 429 elsewhere", async () => {
    const guard = rateLimitGuard();
    answer(429);
    await guard.fetch("https://x.supabase.co/auth/v1/otp", { method: "POST" });
    answer(400);
    await guard.fetch(new URL("https://x.supabase.co/auth/v1/token?grant_type=refresh_token"));
    expect(guard.keep(removal)).toEqual(removal);
  });
});
