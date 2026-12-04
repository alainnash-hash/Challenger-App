import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  challengeComplete: vi.fn(), famSignupBonus: vi.fn(), challengeWeek: vi.fn(), gamePlan: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit,
    challengeComplete: mocks.challengeComplete, famSignupBonus: mocks.famSignupBonus, challengeWeek: mocks.challengeWeek, gamePlan: mocks.gamePlan,
  }),
}));
import { GET as listChallenges } from "./survivor/challenges/route";
import { POST as completeChallenge } from "./survivor/challenges/complete/route";
import { POST as famBonus } from "./survivor/challenges/fam-bonus/route";
import { GET as gamePlan } from "./survivor/game-plan/route";

// Synthetic key, ids and member numbers; everything below the routes is mocked (the database rules are proved in
// PGlite, outside the repo).
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const mission = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
function call(path: string, body?: unknown, headers: Record<string, string> = {}, authorization = `Bearer ${key}`) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
});

const week = {
  mission: { id: mission, week: 5, title: "Bring the Fam", proof: "staff", points: 50, unlocksOn: "2027-01-04" },
  counts: { joined: 12, done: 3, waiting: 9 },
  rows: [{ memberNumber: "T-0001", done: true, completedOn: "2027-01-05", goalsSet: null }, { memberNumber: "T-0002", done: false, completedOn: null, goalsSet: null }],
};

describe("GET /api/admin/survivor/challenges", () => {
  it("lists who is done and waiting for a week, with exactly the agreed shape", async () => {
    mocks.challengeWeek.mockResolvedValue(week);
    const response = await listChallenges(call("/api/admin/survivor/challenges?week=5&state=waiting&limit=20"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual(week);
    expect(Object.keys(body.rows[0])).toEqual(["memberNumber", "done", "completedOn", "goalsSet"]);
    expect(mocks.challengeWeek).toHaveBeenCalledWith(5, "waiting", 20);
  });
  it("defaults to the current week, all members and 100 rows, and caps the limit at 200", async () => {
    mocks.challengeWeek.mockResolvedValue(week);
    await listChallenges(call("/api/admin/survivor/challenges"));
    expect(mocks.challengeWeek).toHaveBeenLastCalledWith(null, "all", 100);
    await listChallenges(call("/api/admin/survivor/challenges?limit=9999"));
    expect(mocks.challengeWeek).toHaveBeenLastCalledWith(null, "all", 200);
  });
  it.each([["?week=0", "week"], ["?week=7", "week"], ["?week=abc", "week"], ["?week=1.5", "week"], ["?state=bogus", "state"], ["?limit=0", "limit"], ["?limit=x", "limit"]])("400 for %s, naming the field", async (query, field) => {
    const response = await listChallenges(call(`/api/admin/survivor/challenges${query}`));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field }]);
    expect(mocks.challengeWeek).not.toHaveBeenCalled();
  });
  it("404 when the week has no challenge; 400 when the database refuses the state", async () => {
    mocks.challengeWeek.mockResolvedValue(null);
    expect((await listChallenges(call("/api/admin/survivor/challenges?week=2"))).status).toBe(404);
    mocks.challengeWeek.mockResolvedValue("invalid");
    expect((await listChallenges(call("/api/admin/survivor/challenges"))).status).toBe(400);
  });
  it("is key-only; 503 without detail when the database fails", async () => {
    expect((await listChallenges(call("/api/admin/survivor/challenges", undefined, {}, "Bearer wrong"))).status).toBe(401);
    expect((await listChallenges(call("/api/admin/survivor/challenges", undefined, { cookie: "sb=1" }))).status).toBe(403);
    expect((await listChallenges(call("/api/admin/survivor/challenges", undefined, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect(mocks.challengeWeek).not.toHaveBeenCalled();
    mocks.challengeWeek.mockRejectedValue(new Error("connection string secret"));
    const response = await listChallenges(call("/api/admin/survivor/challenges"));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});

describe("POST /api/admin/survivor/challenges/complete", () => {
  const body = { mission, memberNumber: "T-0001", note: "Brought her sister", actor, requestId };
  const url = "/api/admin/survivor/challenges/complete";
  it("ticks: 200 done, with the staff NAME (not the staff id), the member number and the note", async () => {
    mocks.challengeComplete.mockResolvedValue("done");
    const response = await completeChallenge(call(url, body));
    expect([response.status, await response.json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.challengeComplete).toHaveBeenCalledWith(mission, "T-0001", "Reception One", "Brought her sister");
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "challenge_complete", null, expect.any(String));
  });
  it("a note is optional; a blank one counts as none", async () => {
    mocks.challengeComplete.mockResolvedValue("done");
    await completeChallenge(call(url, { mission, memberNumber: "T-0001", actor, requestId }));
    expect(mocks.challengeComplete).toHaveBeenLastCalledWith(mission, "T-0001", "Reception One", null);
    await completeChallenge(call(url, { ...body, note: "   " }));
    expect(mocks.challengeComplete).toHaveBeenLastCalledWith(mission, "T-0001", "Reception One", null);
  });
  it("already ticked: 200 already", async () => {
    mocks.challengeComplete.mockResolvedValue("already");
    expect([(await completeChallenge(call(url, body))).status, await (await completeChallenge(call(url, body))).json()]).toEqual([200, { ok: true, state: "already" }]);
  });
  it.each([
    ["not_found", 404, { error: "not_found" }], ["invalid", 400, { error: "invalid" }], ["not_challenge", 409, { error: "not_challenge" }],
    ["not_joined", 409, { error: "not_joined" }], ["not_current", 409, { error: "not_current" }], ["not_open", 409, { error: "not_open" }],
  ])("the database says %s → %i", async (result, status, expected) => {
    mocks.challengeComplete.mockResolvedValue(result);
    const response = await completeChallenge(call(url, body));
    expect([response.status, await response.json()]).toEqual([status, expected]);
  });
  it("an unexpected answer is a 503 that frees the requestId for a retry", async () => {
    mocks.challengeComplete.mockResolvedValue("unavailable");
    expect((await completeChallenge(call(url, body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("a repeated requestId gets the first answer without ticking again; the same id for another tick is refused", async () => {
    mocks.claim.mockResolvedValueOnce({ response: { status: 200, body: { ok: true, state: "done" } } });
    expect([(await completeChallenge(call(url, body))).status]).toEqual([200]);
    expect(mocks.challengeComplete).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce("conflict");
    expect((await completeChallenge(call(url, { ...body, memberNumber: "T-0002" }))).status).toBe(409);
  });
  it("the request is the same whatever the case of the member number (so a retry with t-0001 replays)", async () => {
    mocks.challengeComplete.mockResolvedValue("done");
    await completeChallenge(call(url, body));
    await completeChallenge(call(url, { ...body, memberNumber: "t-0001" }));
    const hashes = mocks.claim.mock.calls.map((c) => c[3]);
    expect(hashes[0]).toBe(hashes[1]);
  });
  it.each([
    ["a non-uuid mission", { ...body, mission: "123" }], ["no mission", { ...body, mission: undefined }], ["no member number", { ...body, memberNumber: undefined }],
    ["a member number with spaces", { ...body, memberNumber: "T 0001" }], ["a 33-character member number", { ...body, memberNumber: "T".repeat(33) }],
    ["a note over 200 characters", { ...body, note: "n".repeat(201) }], ["an extra field", { ...body, points: 999 }], ["no actor", { ...body, actor: undefined }], ["no requestId", { ...body, requestId: undefined }],
  ])("400 for %s, without calling the database", async (_label, input) => {
    expect((await completeChallenge(call(url, input))).status).toBe(400);
    expect(mocks.challengeComplete).not.toHaveBeenCalled();
  });
  it("is key-only", async () => {
    expect((await completeChallenge(call(url, body, {}, "Bearer wrong"))).status).toBe(401);
    expect((await completeChallenge(call(url, body, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect(mocks.challengeComplete).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/survivor/challenges/fam-bonus", () => {
  const body = { memberNumber: "T-0001", guestMemberNumber: "ASSE9001", actor, requestId };
  const url = "/api/admin/survivor/challenges/fam-bonus";
  it("records the guest: 200 done, or 200 already when that guest has paid out before", async () => {
    mocks.famSignupBonus.mockResolvedValue("done");
    expect([(await famBonus(call(url, body))).status, await (await famBonus(call(url, body))).json()]).toEqual([200, { ok: true, state: "done" }]);
    expect(mocks.famSignupBonus).toHaveBeenCalledWith("T-0001", "ASSE9001", "Reception One");
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "fam_bonus", null, expect.any(String));
    mocks.famSignupBonus.mockResolvedValue("already");
    expect(await (await famBonus(call(url, body))).json()).toEqual({ ok: true, state: "already" });
  });
  it.each([
    ["not_found", 404, { error: "not_found" }], ["invalid", 400, { error: "invalid" }], ["closed", 409, { error: "closed" }],
    ["not_joined", 409, { error: "not_joined" }], ["not_current", 409, { error: "not_current" }],
  ])("the database says %s → %i", async (result, status, expected) => {
    mocks.famSignupBonus.mockResolvedValue(result);
    const response = await famBonus(call(url, body));
    expect([response.status, await response.json()]).toEqual([status, expected]);
  });
  it("the request is the same whatever the case of either number (so a retry with lower case replays)", async () => {
    mocks.famSignupBonus.mockResolvedValue("done");
    await famBonus(call(url, body));
    await famBonus(call(url, { ...body, memberNumber: "t-0001", guestMemberNumber: "asse9001" }));
    const hashes = mocks.claim.mock.calls.map((c) => c[3]);
    expect(hashes[0]).toBe(hashes[1]);
    await famBonus(call(url, { ...body, guestMemberNumber: "ASSE9002" }));
    expect(mocks.claim.mock.calls[2]![3]).not.toBe(hashes[0]);
  });
  it("an unexpected answer is a 503 that frees the requestId", async () => {
    mocks.famSignupBonus.mockResolvedValue("surprise");
    expect((await famBonus(call(url, body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("a repeated requestId replays; a changed guest under the same id is refused", async () => {
    mocks.claim.mockResolvedValueOnce({ response: { status: 200, body: { ok: true, state: "done" } } });
    expect((await famBonus(call(url, body))).status).toBe(200);
    expect(mocks.famSignupBonus).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValueOnce("conflict");
    expect((await famBonus(call(url, { ...body, guestMemberNumber: "ASSE9002" }))).status).toBe(409);
  });
  it.each([
    ["no guest number", { ...body, guestMemberNumber: undefined }], ["a guest number with a space", { ...body, guestMemberNumber: "A B" }],
    ["a 33-character guest number", { ...body, guestMemberNumber: "G".repeat(33) }], ["no member number", { ...body, memberNumber: undefined }],
    ["an extra field", { ...body, points: 1000 }], ["no actor", { ...body, actor: undefined }],
  ])("400 for %s, without calling the database", async (_label, input) => {
    expect((await famBonus(call(url, input))).status).toBe(400);
    expect(mocks.famSignupBonus).not.toHaveBeenCalled();
  });
  it("is key-only", async () => {
    expect((await famBonus(call(url, body, {}, "Bearer wrong"))).status).toBe(401);
    expect((await famBonus(call(url, body, { cookie: "sb=1" }))).status).toBe(403);
    expect(mocks.famSignupBonus).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/survivor/game-plan", () => {
  const url = "/api/admin/survivor/game-plan?memberNumber=T-0005";
  it("returns the three goals and when they were saved, never cached", async () => {
    mocks.gamePlan.mockResolvedValue({ result: "ok", goals: ["Run 5 km", "Deadlift 100 kg", "Sleep 7 hours"], updatedAt: "2027-01-12T01:00:00.000Z" });
    const response = await gamePlan(call(url));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ goals: ["Run 5 km", "Deadlift 100 kg", "Sleep 7 hours"], updatedAt: "2027-01-12T01:00:00.000Z" });
    expect(mocks.gamePlan).toHaveBeenCalledWith("T-0005");
  });
  it("404 none when no goals are entered yet, 404 not_found for an unknown member", async () => {
    mocks.gamePlan.mockResolvedValue({ result: "none" });
    expect([(await gamePlan(call(url))).status, await (await gamePlan(call(url))).json()]).toEqual([404, { error: "none" }]);
    mocks.gamePlan.mockResolvedValue({ result: "not_found" });
    expect(await (await gamePlan(call(url))).json()).toEqual({ error: "not_found" });
  });
  it.each([[""], ["?memberNumber="], ["?memberNumber=T 0005"], ["?memberNumber=" + "T".repeat(33)]])("400 for a missing or bad member number (%s)", async (query) => {
    const response = await gamePlan(call(`/api/admin/survivor/game-plan${query}`));
    expect([response.status, await response.json()]).toEqual([400, { error: "invalid", field: "memberNumber" }]);
    expect(mocks.gamePlan).not.toHaveBeenCalled();
  });
  it("is key-only: the goals are private, so no key, a wrong key, a browser Origin or a cookie never reach the database; 503 without detail on failure", async () => {
    expect((await gamePlan(new Request(`https://rewards.example.test${url}`))).status).toBe(401);
    expect((await gamePlan(call(url, undefined, {}, "Bearer wrong"))).status).toBe(401);
    expect((await gamePlan(call(url, undefined, { origin: "https://evil.example.test" }))).status).toBe(403);
    expect((await gamePlan(call(url, undefined, { cookie: "sb=1" }))).status).toBe(403);
    expect(mocks.gamePlan).not.toHaveBeenCalled();
    mocks.gamePlan.mockRejectedValue(new Error("connection string secret"));
    const response = await gamePlan(call(url));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).toBe('{"error":"unavailable"}');
  });
});
