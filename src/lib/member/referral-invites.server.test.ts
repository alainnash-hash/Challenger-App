// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The member's Bring a friend data (v2, 17 Dec), with their own session: the database picks the member.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), single: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: mocks.rpc, from: () => ({ select: () => ({ single: mocks.single }) }) }),
}));
import { bringAFriendPoints, getBringAFriend } from "./referral-invites.server";

const invites = [{ id: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d", firstName: "Alex", invitedOn: "2026-12-17", status: "invited", points: null }];
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("AUTH_SITE_URL", "https://rewards.example.test");
  mocks.rpc.mockImplementation(async (fn: string) => fn === "my_referral_code"
    ? { data: { result: "ok", code: "ABCDEFGH" }, error: null }
    : { data: invites, error: null });
  mocks.single.mockResolvedValue({ data: { referral_card_on: true, referral_join_points: 200 }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("getBringAFriend", () => {
  it("builds the member's link and QR, with their friends and the points a join earns", async () => {
    const result = await getBringAFriend();
    expect(result).toEqual(expect.objectContaining({ kind: "ok", code: "ABCDEFGH", url: "https://rewards.example.test/r/ABCDEFGH", points: 200, invites }));
    expect(result.kind === "ok" && result.qrSvg.startsWith("<svg")).toBe(true);
  });
  it.each([{ result: "off" }, { result: "not_linked" }])("is off when the database says %j", async (answer) => {
    mocks.rpc.mockResolvedValue({ data: answer, error: null });
    expect(await getBringAFriend()).toEqual({ kind: "off" });
  });
  // Review, 18 Dec: while the card is off nothing shows, even if the code can't be read.
  it("is off, without asking for a code, unless the card is switched on", async () => {
    mocks.single.mockResolvedValue({ data: { referral_card_on: false, referral_join_points: 200 }, error: null });
    expect(await getBringAFriend()).toEqual({ kind: "off" });
    mocks.single.mockResolvedValue({ data: null, error: { message: "down" } });
    expect(await getBringAFriend()).toEqual({ kind: "off" });
    mocks.single.mockRejectedValue(new Error("down"));
    expect(await getBringAFriend()).toEqual({ kind: "off" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("is unavailable when anything can't be read or doesn't look right", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect(await getBringAFriend()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockImplementation(async (fn: string) => fn === "my_referral_code"
      ? { data: { result: "ok", code: "ABCDEFGH" }, error: null } : { data: [{ ...invites[0], status: "not_new" }], error: null });
    expect(await getBringAFriend()).toEqual({ kind: "unavailable" });
  });
});

describe("bringAFriendPoints", () => {
  it("is the points a join earns while the card is on, otherwise null", async () => {
    expect(await bringAFriendPoints()).toBe(200);
    mocks.single.mockResolvedValue({ data: { referral_card_on: false, referral_join_points: 200 }, error: null });
    expect(await bringAFriendPoints()).toBeNull();
    mocks.single.mockRejectedValue(new Error("down"));
    expect(await bringAFriendPoints()).toBeNull();
  });
});
