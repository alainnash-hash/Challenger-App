// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Rewards tab's how-to-earn facts. Bring a friend v2 (Nash, 17 Dec) shows "+200 when a friend you invite joins"
// only while its card is switched on, so the line never promises points members can't earn yet.
const mocks = vi.hoisted(() => ({ settings: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => table === "seasons"
      ? { select: () => ({ gte: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }
      : { select: () => ({ single: mocks.settings }) },
  }),
}));
import { getPrizeFacts } from "./prizes.server";

const settings = { points_checkin: 10, points_recovery: 5, referral_card_on: true, referral_join_points: 200, comeback_points: 30, comeback_days: 14 };
beforeEach(() => vi.resetAllMocks());

describe("getPrizeFacts: Bring a friend", () => {
  it("gives the points a join earns while the card is on", async () => {
    mocks.settings.mockResolvedValue({ data: settings, error: null });
    expect((await getPrizeFacts(Date.parse("2026-12-17T02:00:00Z"))).referralJoinPoints).toBe(200);
  });
  it("leaves the line out while the card is off", async () => {
    mocks.settings.mockResolvedValue({ data: { ...settings, referral_card_on: false }, error: null });
    expect((await getPrizeFacts(Date.parse("2026-12-17T02:00:00Z"))).referralJoinPoints).toBeNull();
  });
});
