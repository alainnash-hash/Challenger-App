import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn(), update: vi.fn(), eqs: [] as [string, unknown][], updated: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
// A tiny stand-in for from("members").update(...).eq(...).eq(...).select(...).
const query = { eq: (column: string, value: unknown) => { mocks.eqs.push([column, value]); return query; }, select: () => mocks.updated() };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc,
  from: () => ({ update: (values: unknown) => { mocks.update(values); return query; } }) }) }));
import { runMemberAction } from "./actions";

// Synthetic ids; Supabase is mocked.
const mission = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
function post(fields: Record<string, string>, origin = "https://rewards.example.test", accept?: string) {
  const body = new URLSearchParams(fields).toString();
  return new Request("https://rewards.example.test/api/x", { method: "POST", body,
    headers: { origin, "content-type": "application/x-www-form-urlencoded", ...(accept ? { accept } : {}) } });
}
const json = (fields: Record<string, string>) => post(fields, undefined, "application/json");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockResolvedValue({ data: { result: "done" }, error: null });
  mocks.eqs.length = 0;
});

describe("leaderboard opt-in", () => {
  it("shows or hides only the signed-in member's own row", async () => {
    mocks.updated.mockResolvedValue({ data: [{ id: "m1" }], error: null });
    expect(await (await runMemberAction(json({ show: "1" }), "community", "board")).json()).toEqual({ outcome: "board_on" });
    expect(mocks.update).toHaveBeenCalledWith({ show_on_leaderboard: true });
    expect(mocks.eqs).toEqual([["auth_user_id", "user-1"], ["status", "active"]]);
    expect((await runMemberAction(post({ show: "0" }), "community", "board")).headers.get("location")).toBe("/community?survivor=board_off");
    expect(mocks.update).toHaveBeenLastCalledWith({ show_on_leaderboard: false });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses anything but 1 or 0, and says not linked with no active row", async () => {
    expect((await runMemberAction(post({ show: "yes" }), "community", "board")).headers.get("location")).toBe("/community?survivor=invalid");
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.updated.mockResolvedValue({ data: [], error: null });
    expect((await runMemberAction(post({ show: "1" }), "community", "board")).headers.get("location")).toBe("/community?survivor=not_linked");
  });
});

// Joining asks "Show me on the gym board & TV", pre-ticked (Nash, 10 Dec via Jimmy). Only a new join sets it;
// someone already in stays as they are. Staff never show whatever it says (member_competes, in the database).
describe("joining with the board choice", () => {
  beforeEach(() => mocks.updated.mockResolvedValue({ data: [{ id: "m1" }], error: null }));
  it("ticked: joins, then shows the member on the board", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "joined" }, error: null });
    expect(await (await runMemberAction(json({ board_asked: "1", board: "1" }), "survivor", "join")).json()).toEqual({ outcome: "joined" });
    expect(mocks.rpc).toHaveBeenCalledWith("survivor_join");
    expect(mocks.update).toHaveBeenCalledWith({ show_on_leaderboard: true });
    expect(mocks.eqs).toEqual([["auth_user_id", "user-1"], ["status", "active"]]);
  });
  it("unticked: joins and leaves them off the board", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "joined" }, error: null });
    expect((await runMemberAction(post({ board_asked: "1" }), "survivor", "join")).headers.get("location")).toBe("/?survivor=joined");
    expect(mocks.update).toHaveBeenCalledWith({ show_on_leaderboard: false });
  });
  it("changes nothing for someone already in, or a join that didn't happen", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "already" }, error: null });
    await runMemberAction(post({ board_asked: "1", board: "1" }), "survivor", "join");
    mocks.rpc.mockResolvedValue({ data: { result: "not_running" }, error: null });
    expect((await runMemberAction(post({ board_asked: "1", board: "1" }), "survivor", "join")).headers.get("location")).toBe("/?survivor=not_running");
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("shows a new joiner by default: a join form that didn't ask (an older page) puts them on the board", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "joined" }, error: null });
    await runMemberAction(post({}), "survivor", "join");
    expect(mocks.update).toHaveBeenCalledWith({ show_on_leaderboard: true });
  });
  it("still says joined if setting the board choice fails (they can change it in Community)", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "joined" }, error: null });
    mocks.updated.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await (await runMemberAction(json({ board_asked: "1", board: "1" }), "survivor", "join")).json()).toEqual({ outcome: "joined" });
  });
  it("refuses a board answer other than 1", async () => {
    expect((await runMemberAction(post({ board_asked: "1", board: "yes" }), "survivor", "join")).headers.get("location")).toBe("/?survivor=invalid");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("member actions", () => {
  it("refuses another site's form", async () => {
    expect((await runMemberAction(post({}, "https://evil.example"), "survivor", "join")).status).toBe(403);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("sends a signed-out member to sign in", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const response = await runMemberAction(post({}), "survivor", "join");
    expect(response.headers.get("location")).toBe("/join");
  });
  it("marks a gym mission and returns to Missions with the outcome", async () => {
    const response = await runMemberAction(post({ mission }), "survivor", "gym-mission");
    expect(mocks.rpc).toHaveBeenCalledWith("survivor_mark_gym_mission", { p_mission: mission });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/missions?survivor=done");
  });
  it("completes a challenge; week 1's time comes as minutes and seconds", async () => {
    let response = await runMemberAction(post({ mission }), "survivor", "challenge");
    expect(mocks.rpc).toHaveBeenLastCalledWith("survivor_complete_challenge", { p_mission: mission });
    expect(response.headers.get("location")).toBe("/missions?survivor=challenge_done");
    response = await runMemberAction(post({ mission, minutes: "4", seconds: "05" }), "survivor", "challenge");
    expect(mocks.rpc).toHaveBeenLastCalledWith("survivor_complete_challenge", { p_mission: mission, p_seconds: 245 });
    mocks.rpc.mockResolvedValueOnce({ data: { result: "needs_scan" }, error: null });
    response = await runMemberAction(post({ mission }), "survivor", "challenge");
    expect(response.headers.get("location")).toBe("/missions?survivor=needs_scan");
  });
  it("refuses a time under 30 seconds, over 2 hours or with bad seconds, without calling the database", async () => {
    mocks.rpc.mockClear();
    for (const time of [{ minutes: "0", seconds: "20" }, { minutes: "121", seconds: "0" }, { minutes: "4", seconds: "60" }, { minutes: "-1", seconds: "40" }, { minutes: "4.5", seconds: "0" }]) {
      const response = await runMemberAction(post({ mission, ...time }), "survivor", "challenge");
      expect(response.headers.get("location")).toBe("/missions?survivor=invalid");
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("a post with a mission completes it and reports the mission outcome", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "posted", id: "p1", mission: "done" }, error: null });
    const response = await runMemberAction(post({ body: "  Mr Brightside, The Killers  ", mission }), "community", "post");
    expect(mocks.rpc).toHaveBeenCalledWith("community_post", { p_body: "Mr Brightside, The Killers", p_mission: mission });
    expect(response.headers.get("location")).toBe("/community?survivor=done");
  });
  it("refuses a post over 500 characters or empty, without calling the database", async () => {
    expect((await runMemberAction(post({ body: "x".repeat(501) }), "community", "post")).headers.get("location")).toBe("/community?survivor=invalid");
    expect((await runMemberAction(post({ body: "   " }), "community", "post")).headers.get("location")).toBe("/community?survivor=invalid");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([
    ["survivor", "holiday", { on: "yes" }], ["survivor", "workout-start", { workout: "skydive" }], ["community", "high-five", { post: "not-a-uuid" }],
  ] as const)("refuses bad fields for %s/%s", async (area, name, fields) => {
    expect((await runMemberAction(post(fields), area, name)).headers.get("location")).toMatch(/survivor=invalid$/);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("marks a coach workout done and says so as a workout, not a mission", async () => {
    const response = await runMemberAction(post({ workout: mission }), "survivor", "workout");
    expect(mocks.rpc).toHaveBeenCalledWith("complete_workout", { p_workout: mission });
    expect(response.headers.get("location")).toBe("/missions?survivor=workout_done");
  });
  it("posts a comment (up to 300 characters) and says so", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "replied", id: "r1" }, error: null });
    const response = await runMemberAction(post({ post: mission, body: " Me too! " }), "community", "reply");
    expect(mocks.rpc).toHaveBeenCalledWith("community_reply", { p_post: mission, p_body: "Me too!" });
    expect(response.headers.get("location")).toBe("/community?survivor=replied");
    expect((await runMemberAction(post({ post: mission, body: "x".repeat(301) }), "community", "reply")).headers.get("location")).toBe("/community?survivor=invalid");
  });
  it("answers the app's own scripts with JSON instead of a redirect", async () => {
    const response = await runMemberAction(json({ on: "1" }), "survivor", "holiday");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: "done" });
    mocks.rpc.mockResolvedValueOnce({ data: { result: "on" }, error: null });
    expect(await (await runMemberAction(json({ on: "1" }), "survivor", "holiday")).json()).toEqual({ outcome: "on" });
    expect(await (await runMemberAction(json({ on: "maybe" }), "survivor", "holiday")).json()).toEqual({ outcome: "invalid" });
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const out = await runMemberAction(json({}), "survivor", "join");
    expect(out.status).toBe(401);
    expect(await out.json()).toEqual({ outcome: "signed_out" });
  });
  it("names high-fives apart from holiday mode, and passes on_holiday through", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "on" }, error: null });
    expect((await runMemberAction(post({ post: mission }), "community", "high-five")).headers.get("location")).toBe("/community?survivor=high_fived");
    mocks.rpc.mockResolvedValueOnce({ data: { result: "on_holiday" }, error: null });
    expect((await runMemberAction(post({ mission }), "survivor", "gym-mission")).headers.get("location")).toBe("/missions?survivor=on_holiday");
  });
  it("away workouts only through the timer: the old direct action is gone", async () => {
    expect((await runMemberAction(post({ workout: "run" }), "survivor", "away")).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("only knows the listed actions", async () => {
    expect((await runMemberAction(post({}), "survivor", "toString")).status).toBe(404);
    expect((await runMemberAction(post({}), "community", "drop")).status).toBe(404);
  });
  it("says unavailable on a database error or an unexpected answer, and limited when rate limited", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect((await runMemberAction(post({}), "survivor", "share")).headers.get("location")).toBe("/missions?survivor=unavailable");
    mocks.rpc.mockResolvedValueOnce({ data: { result: "<script>" }, error: null });
    expect((await runMemberAction(post({}), "survivor", "share")).headers.get("location")).toBe("/missions?survivor=unavailable");
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await runMemberAction(post({}), "survivor", "join")).headers.get("location")).toBe("/?survivor=limited");
  });
});

describe("bring a friend", () => {
  it("adds the friend's name and returns to Rewards; a full list says so", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { result: "referred" }, error: null });
    let response = await runMemberAction(post({ name: "  Sam Lee " }), "survivor", "refer");
    expect(mocks.rpc).toHaveBeenLastCalledWith("refer_friend", { p_name: "Sam Lee" });
    expect(response.headers.get("location")).toBe("/rewards?survivor=referred");
    mocks.rpc.mockResolvedValueOnce({ data: { result: "limit" }, error: null });
    response = await runMemberAction(post({ name: "Alex" }), "survivor", "refer");
    expect(response.headers.get("location")).toBe("/rewards?survivor=referral_limit");
  });
  it("refuses an empty or over-long name without calling the database", async () => {
    for (const name of ["", "   ", "x".repeat(61)]) {
      const response = await runMemberAction(post({ name }), "survivor", "refer");
      expect(response.headers.get("location")).toBe("/rewards?survivor=invalid");
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
