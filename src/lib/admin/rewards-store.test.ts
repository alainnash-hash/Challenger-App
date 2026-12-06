import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { adminStore } from "./store";

// A fake server client that answers rpc() the way PostgREST does: { data, error }.
function storeWith(answer: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data: answer, error });
  return { rpc, store: adminStore({ rpc } as unknown as Parameters<typeof adminStore>[0]) };
}
const earned = { id: "r1", member_number: "T-0001", kind: "streak", ref: "4", reward: "Smoothie", earned_at: "2026-12-08 01:00:00+00", given_at: null, given_by: null };

describe("earned rewards for staff", () => {
  it("maps the list to the dashboard shape: camelCase, ISO times, the gym member number", async () => {
    const { rpc, store } = storeWith([
      earned,
      { ...earned, id: "r2", kind: "goal", ref: "2026-12", reward: "a free recovery session", given_at: "2026-12-09 02:00:00+00", given_by: "Reception One" },
    ]);
    expect(await store.memberRewards("all", 20)).toEqual([
      { id: "r1", memberNumber: "T-0001", kind: "streak", ref: "4", reward: "Smoothie", earnedAt: "2026-12-08T01:00:00.000Z", givenAt: null, givenBy: null },
      { id: "r2", memberNumber: "T-0001", kind: "goal", ref: "2026-12", reward: "a free recovery session", earnedAt: "2026-12-08T01:00:00.000Z", givenAt: "2026-12-09T02:00:00.000Z", givenBy: "Reception One" },
    ]);
    expect(rpc).toHaveBeenCalledWith("admin_member_rewards", { p_state: "all", p_limit: 20 });
  });
  it("passes on only streak and goal rewards: any other kind the database may ever hold (a bonus mission, anything clinical) never reaches the dashboard", async () => {
    const { store } = storeWith([earned, { ...earned, id: "b", kind: "bonus", reward: "Recovery room bonus" }, { ...earned, id: "c", kind: "physio", reward: "Physio" }, { ...earned, id: "d", kind: "clinic" }]);
    expect((await store.memberRewards("waiting", 50)).map((row) => row.id)).toEqual(["r1"]);
  });
  it("an empty answer is an empty list and a database error is thrown (the route turns it into 503)", async () => {
    expect(await storeWith(null).store.memberRewards("waiting", 50)).toEqual([]);
    await expect(storeWith(null, new Error("db down")).store.memberRewards("waiting", 50)).rejects.toThrow("db down");
  });
  it("hands a reward over, reading the function's answer", async () => {
    const { rpc, store } = storeWith({ result: "given", given_at: "2026-12-09T02:00:00Z" });
    expect(await store.rewardGiven("r1", "Reception One")).toBe("given");
    expect(rpc).toHaveBeenCalledWith("admin_reward_given", { p_id: "r1", p_staff: "Reception One" });
    expect(await storeWith(null).store.rewardGiven("r1", "x")).toBe("unavailable");
  });
});

describe("the community goal for staff", () => {
  it("reads this month's goal (no month sent) or a given month, mapped to camelCase", async () => {
    const answer = { result: "ok", month: "2026-12-01", target: 1000, reward: "a free recovery session", min_visits: 4, current: 812, settled: false };
    const first = storeWith(answer);
    expect(await first.store.communityGoal()).toEqual({ month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4, current: 812, settled: false });
    expect(first.rpc).toHaveBeenCalledWith("admin_community_goal", {});
    const second = storeWith({ ...answer, month: "2027-01-01", settled: true });
    expect((await second.store.communityGoal("2027-01-01"))?.settled).toBe(true);
    expect(second.rpc).toHaveBeenCalledWith("admin_community_goal", { p_month: "2027-01-01" });
  });
  it("a month with no goal keeps null target, reward and minimum visits; a refused or empty answer is null", async () => {
    expect(await storeWith({ result: "ok", month: "2027-01-01", target: null, reward: null, min_visits: null, current: 40, settled: false }).store.communityGoal())
      .toEqual({ month: "2027-01-01", target: null, reward: null, minVisits: null, current: 40, settled: false });
    expect(await storeWith({ result: "invalid" }).store.communityGoal("2027-01-02")).toBeNull();
    expect(await storeWith(null).store.communityGoal()).toBeNull();
  });
  it("saves a goal with the function's argument names, reading saved, settled or invalid", async () => {
    const { rpc, store } = storeWith({ result: "saved" });
    expect(await store.setCommunityGoal({ month: "2026-12-01", target: 1000, reward: "a free recovery session", minVisits: 4 })).toBe("saved");
    expect(rpc).toHaveBeenCalledWith("admin_set_community_goal", { p_month: "2026-12-01", p_target: 1000, p_reward: "a free recovery session", p_min_visits: 4 });
    expect(await storeWith({ result: "settled" }).store.setCommunityGoal({ month: "2026-11-01", target: 1, reward: "x", minVisits: 1 })).toBe("settled");
  });
});
