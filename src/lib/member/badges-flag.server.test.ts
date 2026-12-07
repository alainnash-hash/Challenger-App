// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { BADGES: undefined as string | undefined, BADGES_TEST_MEMBERS: undefined as string | undefined },
  claims: vi.fn(),
  maybeSingle: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: () => mocks.env }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { badgesEnabled, badgesGate } from "./badges-flag.server";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.BADGES = undefined;
  mocks.env.BADGES_TEST_MEMBERS = undefined;
  mocks.claims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE3129" }, error: null });
  const query = { select: () => query, eq: () => query, maybeSingle: mocks.maybeSingle };
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.claims }, from: () => query });
});

describe("is Badges on for this member", () => {
  it("is off by default and never even looks the member up", async () => {
    expect(await badgesEnabled()).toBe(false);
    mocks.env.BADGES = "off";
    expect(await badgesEnabled()).toBe(false);
    mocks.env.BADGES = "nonsense";
    expect(await badgesEnabled()).toBe(false);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("is on for everyone when on, with no lookup", async () => {
    mocks.env.BADGES = "on";
    expect(await badgesEnabled()).toBe(true);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("in test mode is on only for a listed member number, and hidden when the lookup fails", async () => {
    mocks.env.BADGES = "test";
    expect(await badgesEnabled()).toBe(false);
    mocks.env.BADGES_TEST_MEMBERS = "ASSE3129, 1043";
    expect(await badgesEnabled()).toBe(true);
    mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE0001" }, error: null });
    expect(await badgesEnabled()).toBe(false);
    mocks.claims.mockResolvedValue({ data: null, error: { message: "no session" } });
    expect(await badgesEnabled()).toBe(false);
    mocks.createClient.mockRejectedValue(new Error("down"));
    expect(await badgesEnabled()).toBe(false);
  });

  it("the route gate answers 404 (not cached) while dark and lets the request through when on", async () => {
    const hidden = await badgesGate();
    expect(hidden?.status).toBe(404);
    expect(await hidden?.json()).toEqual({ error: "not_found" });
    expect(hidden?.headers.get("Cache-Control")).toBe("private, no-store");
    mocks.env.BADGES = "on";
    expect(await badgesGate()).toBeNull();
  });
});
