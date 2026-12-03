// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
import { clientAddress, takeRateLimit } from "./rate-limit";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "fixture-public-key");
  vi.stubEnv("SUPABASE_SECRET_KEY", "fixture-secret-not-real");
});
afterEach(() => vi.unstubAllEnvs());

describe("shared rate limiter", () => {
  it("counts under a keyed hash and never stores the address or email itself", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    expect(await takeRateLimit("auth-email-address", "member@example.test", 3, 900)).toBe("ok");
    const [name, args] = mocks.rpc.mock.calls[0] as [string, { p_key: string; p_limit: number; p_window_seconds: number }];
    expect(name).toBe("take_rate_limit");
    expect(args.p_key).toMatch(/^auth-email-address:[0-9a-f]{64}$/);
    expect(args.p_key).not.toContain("member");
    expect(args).toMatchObject({ p_limit: 3, p_window_seconds: 900 });
  });
  it("uses the same bucket for the same subject and a different one per scope", async () => {
    mocks.rpc.mockResolvedValue({ data: true, error: null });
    await takeRateLimit("a", "203.0.113.7", 1, 60);
    await takeRateLimit("a", "203.0.113.7", 1, 60);
    await takeRateLimit("b", "203.0.113.7", 1, 60);
    const keys = mocks.rpc.mock.calls.map(([, args]) => (args as { p_key: string }).p_key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });
  it("reports a spent limit", async () => {
    mocks.rpc.mockResolvedValue({ data: false, error: null });
    expect(await takeRateLimit("a", "x", 1, 60)).toBe("limited");
  });
  it.each([
    ["a database error", () => mocks.rpc.mockResolvedValue({ data: null, error: { code: "42883" } })],
    ["an unexpected reply", () => mocks.rpc.mockResolvedValue({ data: null, error: null })],
    ["a network failure", () => mocks.rpc.mockRejectedValue(new Error("fixture-private-network"))],
    ["missing configuration", () => vi.stubEnv("SUPABASE_SECRET_KEY", undefined)],
  ])("fails closed on %s", async (_label, arrange) => {
    arrange();
    expect(await takeRateLimit("a", "x", 1, 60)).toBe("unavailable");
  });
  it("reads the platform-supplied address and shares one bucket without it", () => {
    const request = (headers: Record<string, string>) => new Request("https://app.example.test", { headers });
    expect(clientAddress(request({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }))).toBe("203.0.113.7");
    expect(clientAddress(request({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientAddress(request({}))).toBe("unknown");
  });
});
