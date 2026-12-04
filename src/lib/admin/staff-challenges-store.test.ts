import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { adminStore } from "./store";

// A fake server client that answers rpc() the way PostgREST does: { data, error }.
function storeWith(answer: unknown, error: unknown = null) {
  const rpc = vi.fn().mockResolvedValue({ data: answer, error });
  return { rpc, store: adminStore({ rpc } as unknown as Parameters<typeof adminStore>[0]) };
}
const mission = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";

describe("staff-ticked challenges", () => {
  it("ticks with the function's argument names and reads its answer; an empty answer is unavailable", async () => {
    const { rpc, store } = storeWith({ result: "done" });
    expect(await store.challengeComplete(mission, "T-0001", "Reception One", "Brought her sister")).toBe("done");
    expect(rpc).toHaveBeenCalledWith("admin_challenge_complete", { p_mission: mission, p_member_number: "T-0001", p_staff: "Reception One", p_note: "Brought her sister" });
    expect(await storeWith(null).store.challengeComplete(mission, "T-0001", "x", null)).toBe("unavailable");
    await expect(storeWith(null, new Error("db down")).store.challengeComplete(mission, "T-0001", "x", null)).rejects.toThrow("db down");
  });
  it("sends a null note as null", async () => {
    const { rpc, store } = storeWith({ result: "done" });
    await store.challengeComplete(mission, "T-0001", "x", null);
    expect(rpc).toHaveBeenCalledWith("admin_challenge_complete", expect.objectContaining({ p_note: null }));
  });
  it("records a Bring the Fam guest", async () => {
    const { rpc, store } = storeWith({ result: "done" });
    expect(await store.famSignupBonus("T-0001", "ASSE9001", "Reception One")).toBe("done");
    expect(rpc).toHaveBeenCalledWith("admin_fam_signup_bonus", { p_member_number: "T-0001", p_guest_member_number: "ASSE9001", p_staff: "Reception One" });
  });
});

describe("who is done or waiting", () => {
  const answer = {
    result: "ok", mission: { id: mission, week: 6, title: "2027 Game Plan", proof: "goals", points: 50, unlocks_on: "2027-01-11" },
    counts: { joined: 3, done: 1, waiting: 2 },
    rows: [{ member_number: "T-0001", done: true, completed_on: "2027-01-12", goals_set: true }, { member_number: "T-0002", done: false, completed_on: null, goals_set: false }],
  };
  it("maps the answer to camelCase and asks with the function's argument names", async () => {
    const { rpc, store } = storeWith(answer);
    expect(await store.challengeWeek(6, "all", 50)).toEqual({
      mission: { id: mission, week: 6, title: "2027 Game Plan", proof: "goals", points: 50, unlocksOn: "2027-01-11" },
      counts: { joined: 3, done: 1, waiting: 2 },
      rows: [{ memberNumber: "T-0001", done: true, completedOn: "2027-01-12", goalsSet: true }, { memberNumber: "T-0002", done: false, completedOn: null, goalsSet: false }],
    });
    expect(rpc).toHaveBeenCalledWith("admin_challenge_week", { p_week: 6, p_state: "all", p_limit: 50 });
    await store.challengeWeek(null, "waiting", 10);
    expect(rpc).toHaveBeenLastCalledWith("admin_challenge_week", { p_week: null, p_state: "waiting", p_limit: 10 });
  });
  it("a week with no challenge is null; a refused state is 'invalid'; no row detail beyond the member number reaches the caller", async () => {
    expect(await storeWith({ result: "not_found" }).store.challengeWeek(7, "all", 10)).toBeNull();
    expect(await storeWith({ result: "invalid" }).store.challengeWeek(5, "all", 10)).toBe("invalid");
    expect(await storeWith(null).store.challengeWeek(5, "all", 10)).toBeNull();
    const extra = storeWith({ ...answer, rows: [{ member_number: "T-0001", done: true, completed_on: null, goals_set: null, email: "x@example.test", name: "Sam" }] });
    expect(Object.keys((await extra.store.challengeWeek(6, "all", 10) as { rows: object[] }).rows[0]!)).toEqual(["memberNumber", "done", "completedOn", "goalsSet"]);
  });
});

describe("a member's goals for coaches", () => {
  it("returns the goals and an ISO time, none, or not_found", async () => {
    const { rpc, store } = storeWith({ result: "ok", goals: ["a", "b", "c"], updated_at: "2027-01-12 01:00:00+00" });
    expect(await store.gamePlan("T-0005")).toEqual({ result: "ok", goals: ["a", "b", "c"], updatedAt: "2027-01-12T01:00:00.000Z" });
    expect(rpc).toHaveBeenCalledWith("admin_game_plan", { p_member_number: "T-0005" });
    expect(await storeWith({ result: "none" }).store.gamePlan("T-0001")).toEqual({ result: "none" });
    expect(await storeWith({ result: "not_found" }).store.gamePlan("T-9999")).toEqual({ result: "not_found" });
    expect(await storeWith(null).store.gamePlan("T-9999")).toEqual({ result: "not_found" });
    await expect(storeWith(null, new Error("db down")).store.gamePlan("T-0005")).rejects.toThrow("db down");
  });
});
