import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getClaims: vi.fn(), rpc: vi.fn(), createClient: vi.fn(), tables: {} as Record<string, unknown>, enabled: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
// Badges is on here; the dark launch is tested in list-gate.test.ts.
vi.mock("@/lib/member/badges-flag.server", () => ({ badgesEnabled: mocks.enabled }));
import { loadBadges, readBadges } from "./list.server";

// Synthetic: a member's own rows through their own session; Supabase is mocked.
const ids = ["streak-4", "streak-8", "streak-12", "streak-26", "streak-52", "early-bird", "monthly-challenge", "core-mission", "contributor", "first-post", "summer-survivor"];
const answer = (over: Record<string, unknown> = {}) => ({
  result: "ok", best: null, newest: null,
  badges: ids.map((id) => ({ id, earned: false, earnedOn: null, seen: true, progress: id === "first-post" ? { unit: "posts", current: 0, target: 1, remaining: 1 } : null })),
  ...over,
});
// Reads are chainable and await to the table's configured answer: select().order().limit(), select().single(), select().
const table = (name: string) => {
  const result = () => mocks.tables[name] as { data: unknown; error: unknown } | Promise<never>;
  const chain: Record<string, unknown> = {};
  chain.select = () => chain; chain.order = () => chain; chain.limit = () => chain;
  chain.single = () => Promise.resolve(result());
  chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject);
  return chain;
};
// A member who trained 3 days in each of the 5 weeks before Mon 21 Dec 2026 (a 5-week streak; the core target is 3).
const weekOf = (monday: string) => [0, 2, 4].map((k) => new Date(Date.parse(`${monday}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10));
const days = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"].flatMap(weekOf).map((local_date) => ({ local_date, kinds: ["gym"] }));
const now = Date.parse("2026-12-21T03:00:00Z"); // Mon 21 Dec, 2pm Melbourne

beforeEach(() => {
  vi.resetAllMocks();
  mocks.enabled.mockResolvedValue(true);
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.getClaims }, rpc: mocks.rpc, from: (name: string) => table(name) });
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
  mocks.rpc.mockResolvedValue({ data: answer(), error: null });
  mocks.tables = {
    settings: { data: { timezone: "Australia/Melbourne", core_checkins_per_week: 3 }, error: null },
    attendance_days: { data: days, error: null },
    holiday_weeks: { data: [], error: null },
  };
});

describe("readBadges", () => {
  it("asks my_badges() and adds the weekly streak from the member's own days, as Home works it out", async () => {
    const loaded = await readBadges(await mocks.createClient(), now);
    expect(mocks.rpc).toHaveBeenCalledWith("my_badges");
    expect(loaded.kind).toBe("linked");
    if (loaded.kind !== "linked") return;
    expect(loaded.data.badges.find((b) => b.id === "streak-8")!.progress).toEqual({ current: 5, target: 8, remaining: 3, unit: "weeks" });
    expect(loaded.data.badges.find((b) => b.id === "streak-4")!.progress).toEqual({ current: 4, target: 4, remaining: 0, unit: "weeks" });
    // Nearest by the share still to do: 8 weeks (3 of 8 left) before the first post (1 of 1 left).
    expect(loaded.data.nextUp).toEqual(["streak-8", "first-post"]);
    expect(loaded.data.badges).toHaveLength(11);
  });
  it("a holiday week protects the streak, as on Home (the same number)", async () => {
    const missing = new Set(weekOf("2026-12-07"));
    mocks.tables.attendance_days = { data: days.filter((d) => !missing.has(d.local_date)), error: null }; // the week of 7 Dec is missing
    mocks.tables.holiday_weeks = { data: [{ week_start: "2026-12-07" }], error: null };
    const loaded = await readBadges(await mocks.createClient(), now);
    if (loaded.kind !== "linked") throw new Error("expected linked");
    expect(loaded.data.badges.find((b) => b.id === "streak-8")!.progress!.current).toBe(4); // 4 finished weeks, the holiday one neither counts nor breaks
  });
  it("a revoked day (no kinds left) doesn't count", async () => {
    mocks.tables.attendance_days = { data: days.map((d) => ({ ...d, kinds: [] })), error: null };
    const loaded = await readBadges(await mocks.createClient(), now);
    if (loaded.kind !== "linked") throw new Error("expected linked");
    expect(loaded.data.badges.find((b) => b.id === "streak-4")!.progress!.current).toBe(0);
  });
  it("shows no streak progress (not a wrong one) when the days or settings can't be read", async () => {
    mocks.tables.attendance_days = { data: null, error: { message: "down" } };
    const loaded = await readBadges(await mocks.createClient(), now);
    if (loaded.kind !== "linked") throw new Error("expected linked");
    expect(loaded.data.badges.find((b) => b.id === "streak-4")!.progress).toBeNull();
    mocks.tables.attendance_days = { data: days, error: null };
    mocks.tables.settings = { data: null, error: { message: "down" } };
    const second = await readBadges(await mocks.createClient(), now);
    if (second.kind !== "linked") throw new Error("expected linked");
    expect(second.data.badges.find((b) => b.id === "streak-4")!.progress).toBeNull();
    mocks.tables.settings = Promise.reject(new Error("boom")) as never;
    mocks.tables.holiday_weeks = { data: [], error: null };
    const third = await readBadges(await mocks.createClient(), now);
    expect(third.kind).toBe("linked");
  });
  it("an account that isn't a linked member is 'unlinked'", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "not_linked" }, error: null });
    expect(await readBadges(await mocks.createClient(), now)).toEqual({ kind: "unlinked" });
  });
  it("is 'unavailable' for errors, odd answers, the wrong shape (ten badges, an unknown id, an extra key), or a throw: never throws itself", async () => {
    const odd = [{ data: null, error: new Error("x") }, { data: [], error: null }, { data: { result: "limited" }, error: null },
      { data: answer({ badges: answer().badges.slice(1) }), error: null }, { data: answer({ badges: answer().badges.map((b, i) => (i === 0 ? { ...b, id: "gold-star" } : b)) }), error: null },
      { data: answer({ best: "gold-star" }), error: null }, { data: answer({ newest: "gold-star" }), error: null }];
    for (const one of odd) { mocks.rpc.mockResolvedValue(one); expect(await readBadges(await mocks.createClient(), now)).toEqual({ kind: "unavailable" }); }
    mocks.rpc.mockRejectedValue(new Error("boom"));
    expect(await readBadges(await mocks.createClient(), now)).toEqual({ kind: "unavailable" });
  });
});

describe("loadBadges", () => {
  it("returns the badges for a signed-in member", async () => {
    expect((await loadBadges()).kind).toBe("linked");
  });
  it("signed out: no database call", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    expect(await loadBadges()).toEqual({ kind: "signed_out" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("never throws, even if the client can't be made", async () => {
    mocks.createClient.mockRejectedValue(new Error("boom"));
    expect(await loadBadges()).toEqual({ kind: "unavailable" });
  });
});
