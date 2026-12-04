import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
import { runMemberAction } from "./actions";

// The member's three 2027 Game Plan goals (private to them and the coaches), saved by one database function.
const origin = "https://rewards.example.test";
const post = (fields: Record<string, string>, accept = "application/json") => new Request(`${origin}/api/survivor/game-plan`, {
  method: "POST", body: new URLSearchParams(fields).toString(),
  headers: { origin, "content-type": "application/x-www-form-urlencoded", accept },
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockResolvedValue({ data: { result: "saved" }, error: null });
});

describe("saving the Game Plan goals", () => {
  it("sends the three trimmed goals in order and reports 'saved'", async () => {
    const response = await runMemberAction(post({ goal1: "  Run 5 km  ", goal2: "Deadlift 100 kg", goal3: "Sleep 7 hours" }), "survivor", "game-plan");
    expect(await response.json()).toEqual({ outcome: "saved" });
    expect(mocks.rpc).toHaveBeenCalledWith("survivor_set_game_plan", { p_goals: ["Run 5 km", "Deadlift 100 kg", "Sleep 7 hours"] });
  });
  it.each([
    ["a missing goal", { goal1: "a", goal2: "b" }], ["a blank goal", { goal1: "a", goal2: "   ", goal3: "c" }], ["a goal over 140 characters", { goal1: "a", goal2: "b", goal3: "x".repeat(141) }],
  ])("refuses %s without calling the database", async (_label, fields) => {
    const response = await runMemberAction(post(fields), "survivor", "game-plan");
    expect(await response.json()).toEqual({ outcome: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("a 140-character goal is fine; extra fields are ignored", async () => {
    await runMemberAction(post({ goal1: "a", goal2: "b", goal3: "x".repeat(140), goal4: "d" }), "survivor", "game-plan");
    expect(mocks.rpc).toHaveBeenCalledWith("survivor_set_game_plan", { p_goals: ["a", "b", "x".repeat(140)] });
  });
  it("passes the database's other answers through, and refuses another site or a signed-out member", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "not_joined" }, error: null });
    expect(await (await runMemberAction(post({ goal1: "a", goal2: "b", goal3: "c" }), "survivor", "game-plan")).json()).toEqual({ outcome: "not_joined" });
    const evil = new Request(`${origin}/api/survivor/game-plan`, { method: "POST", body: "goal1=a", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" } });
    expect((await runMemberAction(evil, "survivor", "game-plan")).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await runMemberAction(post({ goal1: "a", goal2: "b", goal3: "c" }), "survivor", "game-plan")).status).toBe(401);
  });
});
