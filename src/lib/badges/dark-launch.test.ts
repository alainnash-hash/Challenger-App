// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The BADGES dark launch (7 Dec): while Badges is off for the caller, both routes answer 404 before touching
// anything, the page loader reads nothing, and the feed maps no badge. When it's on (or the caller is a listed
// tester) everything behaves as before. The real gate runs here; Supabase and the environment are mocked.
const mocks = vi.hoisted(() => ({
  env: { BADGES: undefined as string | undefined, BADGES_TEST_MEMBERS: undefined as string | undefined },
  claims: vi.fn(), getUser: vi.fn(), maybeSingle: vi.fn(), rpc: vi.fn(), createClient: vi.fn(), limit: vi.fn(), authEnv: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: () => mocks.env }));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: mocks.authEnv }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { GET as listRoute } from "@/app/api/badges/route";
import { POST as seenRoute } from "@/app/api/badges/seen/route";
import { loadBadges } from "./list.server";
import { feedToCommunity, getCommunity } from "@/lib/member/community.server";

const origin = "https://rewards.example.test";
const seen = () => new Request(`${origin}/api/badges/seen`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ badge: "first-post" }) });
const ids = ["streak-4", "streak-8", "streak-12", "streak-26", "streak-52", "early-bird", "monthly-challenge", "core-mission", "contributor", "first-post", "summer-survivor"];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.BADGES = undefined;
  mocks.env.BADGES_TEST_MEMBERS = undefined;
  mocks.claims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE3129", status: "active" }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.authEnv.mockReturnValue({ siteUrl: origin, emailEnabled: true });
  mocks.rpc.mockImplementation(async (name: string) => name === "my_badges"
    ? { data: { result: "ok", best: "streak-4", newest: null, badges: ids.map((id) => ({ id, earned: id === "streak-4", earnedOn: id === "streak-4" ? "2026-12-20" : null, seen: true, progress: null })) }, error: null }
    : name === "badge_mark_seen" ? { data: { result: "seen" }, error: null } : { data: [], error: null });
  const query: Record<string, unknown> = { select: () => query, eq: () => query, order: () => query, limit: () => query, maybeSingle: mocks.maybeSingle, single: async () => ({ data: { timezone: "Australia/Melbourne", core_checkins_per_week: 3 }, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve) };
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.claims, getUser: mocks.getUser }, from: () => query, rpc: mocks.rpc });
});

describe("with Badges off", () => {
  it("both routes answer 404 without reading, writing or even checking the session", async () => {
    const list = await listRoute();
    expect([list.status, await list.json()]).toEqual([404, { error: "not_found" }]);
    const mark = await seenRoute(seen());
    expect([mark.status, await mark.json()]).toEqual([404, { error: "not_found" }]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("the page loader says 'off' and reads nothing", async () => {
    expect(await loadBadges()).toEqual({ kind: "off" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("the feed maps no badge, even when the database sent one", () => {
    const row = { id: "p1", name: "Jess", initial: "J", posted_at: "2026-12-07T01:00:00Z", body: "Hi", mission_title: null, high_fives: 0, mine: false, high_fived: false, badge: "streak-26",
      replies: [{ id: "r1", name: "Mia", initial: "M", posted_at: "2026-12-07T02:00:00Z", body: "Yes", mine: false, badge: "first-post" }] } as unknown as Parameters<typeof feedToCommunity>[0][number];
    const dark = feedToCommunity([row], { badges: false }).posts[0]!;
    expect(Object.keys(dark.author)).not.toContain("badge");
    expect(Object.keys(dark.replies[0]!)).not.toContain("badge");
    const lit = feedToCommunity([row], { badges: true }).posts[0]!;
    expect(lit.author.badge).toBe("streak-26");
    expect(lit.replies[0]!.badge).toBe("first-post");
  });

  it("getCommunity itself leaves badges off the feed until Badges is on", async () => {
    const feedRow = { id: "p1", name: "Jess", initial: "J", posted_at: "2026-12-07T01:00:00Z", body: "Hi", mission_title: null, high_fives: 0, mine: false, high_fived: false, badge: "streak-26", replies: [] };
    mocks.rpc.mockImplementation(async (name: string) => name === "community_feed" ? { data: [feedRow], error: null } : { data: null, error: null });
    const dark = await getCommunity();
    expect(dark.kind === "linked" && Object.keys(dark.data.posts[0]!.author)).not.toContain("badge");
    mocks.env.BADGES = "on";
    const lit = await getCommunity();
    expect(lit.kind === "linked" && lit.data.posts[0]!.author.badge).toBe("streak-26");
  });
});

describe("with Badges on, or for a listed tester", () => {
  it("lets both routes through to the real handlers", async () => {
    mocks.env.BADGES = "on";
    expect((await listRoute()).status).toBe(200);
    expect((await seenRoute(seen())).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("badge_mark_seen", { p_badge: "first-post" });
  });

  it("in test mode only the listed member numbers get through", async () => {
    mocks.env.BADGES = "test";
    mocks.env.BADGES_TEST_MEMBERS = "ASSE3129, 1043";
    expect((await listRoute()).status).toBe(200);
    expect((await loadBadges()).kind).toBe("linked");
    mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE0001", status: "active" }, error: null });
    expect((await listRoute()).status).toBe(404);
    expect((await seenRoute(seen())).status).toBe(404);
    expect(await loadBadges()).toEqual({ kind: "off" });
  });
});
