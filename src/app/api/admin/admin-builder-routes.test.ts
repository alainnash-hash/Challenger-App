import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(),
  postForHide: vi.fn(), hidePost: vi.fn(), replyForHide: vi.fn(), hideReply: vi.fn(), missions: vi.fn(), saveMission: vi.fn(), archiveMission: vi.fn(),
  createWorkout: vi.fn(), workouts: vi.fn(), archiveWorkout: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({
    claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, gymTimeZone: async () => "Australia/Melbourne",
    postForHide: mocks.postForHide, hidePost: mocks.hidePost, replyForHide: mocks.replyForHide, hideReply: mocks.hideReply, missions: mocks.missions, saveMission: mocks.saveMission,
    archiveMission: mocks.archiveMission, createWorkout: mocks.createWorkout, workouts: mocks.workouts, archiveWorkout: mocks.archiveWorkout,
  }),
}));
import { POST as hide } from "./community/hide/route";
import { POST as hideReply } from "./community/hide-reply/route";
import { GET as listMissions, POST as createMission } from "./missions/route";
import { PATCH as editMission } from "./missions/[id]/route";
import { POST as archiveMission } from "./missions/[id]/archive/route";
import { GET as listWorkouts, POST as createWorkout } from "./workouts/route";
import { POST as archiveWorkout } from "./workouts/[id]/archive/route";

// Synthetic key and ids; everything below the routes is mocked.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const id = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const params = (value = id) => ({ params: Promise.resolve({ id: value }) });
function call(path: string, body?: unknown, method = body === undefined ? "GET" : "POST", headers: Record<string, string> = {}) {
  return new Request(`https://rewards.example.test${path}`, {
    method, headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const mission = { weekStart: "2026-12-21", title: "Plank PB", description: "Hold a plank as long as you can.", place: "gym", points: 75, actor, requestId };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.claim.mockResolvedValue(null);
});

describe("hide a Community post", () => {
  const body = { postId: id, reason: "Off-topic", actor, requestId };
  it("hides it and audits the reason against the author", async () => {
    mocks.postForHide.mockResolvedValue({ memberId: "m-author", hidden: false });
    mocks.hidePost.mockResolvedValue("hidden");
    const response = await hide(call("/api/admin/community/hide", body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "hidden" });
    expect(mocks.hidePost).toHaveBeenCalledWith(id, "Reception One");
    expect(mocks.audit).toHaveBeenCalledWith(actor, "community.hide_post", "m-author", { requestId, postId: id, reason: "Off-topic" });
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { status: 200, body: { state: "hidden" } });
  });
  it("404 for no such post, 409 when already hidden", async () => {
    mocks.postForHide.mockResolvedValueOnce(null);
    expect((await hide(call("/api/admin/community/hide", body))).status).toBe(404);
    mocks.postForHide.mockResolvedValueOnce({ memberId: "m-author", hidden: true });
    const again = await hide(call("/api/admin/community/hide", body));
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_hidden" });
    expect(mocks.hidePost).not.toHaveBeenCalled();
  });
  it("a repeated requestId gets the first answer without hiding again", async () => {
    mocks.claim.mockResolvedValue({ response: { status: 200, body: { state: "hidden" } } });
    const response = await hide(call("/api/admin/community/hide", body));
    expect(await response.json()).toEqual({ state: "hidden" });
    expect(mocks.postForHide).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "hide_post", null, expect.any(String));
  });
  it("needs a reason, and frees the requestId if anything fails", async () => {
    expect((await hide(call("/api/admin/community/hide", { ...body, reason: "" }))).status).toBe(400);
    mocks.postForHide.mockRejectedValue(new Error("down"));
    expect((await hide(call("/api/admin/community/hide", body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
});

describe("hide a Community comment", () => {
  const body = { replyId: id, reason: "Rude", actor, requestId };
  it("hides it and audits the reason against its author", async () => {
    mocks.replyForHide.mockResolvedValue({ memberId: "m-author", hidden: false });
    mocks.hideReply.mockResolvedValue("hidden");
    const response = await hideReply(call("/api/admin/community/hide-reply", body));
    expect([response.status, await response.json()]).toEqual([200, { state: "hidden" }]);
    expect(mocks.audit).toHaveBeenCalledWith(actor, "community.hide_reply", "m-author", { requestId, replyId: id, reason: "Rude" });
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "hide_reply", null, expect.any(String));
  });
  it("404 for no such comment, 409 when already hidden, 400 without a reason", async () => {
    mocks.replyForHide.mockResolvedValueOnce(null);
    expect((await hideReply(call("/api/admin/community/hide-reply", body))).status).toBe(404);
    mocks.replyForHide.mockResolvedValueOnce({ memberId: "m-author", hidden: true });
    expect((await hideReply(call("/api/admin/community/hide-reply", body))).status).toBe(409);
    expect((await hideReply(call("/api/admin/community/hide-reply", { ...body, reason: " " }))).status).toBe(400);
    expect(mocks.hideReply).not.toHaveBeenCalled();
  });
});

describe("missions builder", () => {
  it("lists the season's missions with the overview's season object", async () => {
    mocks.missions.mockResolvedValue({
      season: { id: "s1", name: "Summer Survivor", opens_on: "2026-12-04", starts_on: "2026-12-07", ends_on: "2027-01-25", target_sessions: 12 },
      missions: [{ id, weekStart: "2026-12-07", title: "Song", description: "Post it.", place: "app", points: 40, completions: 3, editable: false }],
    });
    const body = await (await listMissions(call("/api/admin/missions"))).json();
    expect(body.season).toMatchObject({ id: "s1", startsOn: "2026-12-07", opensOn: "2026-12-04", endsOn: "2027-01-25", target: 12 });
    expect(body.missions[0]).toMatchObject({ completions: 3, editable: false });
  });
  it("creates (201 {id}), and reports a taken week or a non-Monday", async () => {
    mocks.saveMission.mockResolvedValueOnce({ result: "created", id });
    const created = await createMission(call("/api/admin/missions", mission));
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ id });
    expect(mocks.saveMission).toHaveBeenCalledWith(null, expect.objectContaining({ weekStart: "2026-12-21", points: 75, place: "gym" }));
    mocks.saveMission.mockResolvedValueOnce({ result: "week_taken" });
    const taken = await createMission(call("/api/admin/missions", mission));
    expect([taken.status, await taken.json()]).toEqual([409, { error: "week_taken" }]);
    mocks.saveMission.mockResolvedValueOnce({ result: "invalid_week" });
    expect((await createMission(call("/api/admin/missions", mission))).status).toBe(400);
  });
  it.each([{ points: 0 }, { points: 201 }, { title: "x".repeat(81) }, { description: "x".repeat(501) }, { place: "home" }, { weekStart: "21/12/2026" }])(
    "refuses %j before the database", async (bad) => {
      expect((await createMission(call("/api/admin/missions", { ...mission, ...bad }))).status).toBe(400);
      expect(mocks.saveMission).not.toHaveBeenCalled();
    });
  it("edits only while nobody has done it, and archives", async () => {
    mocks.saveMission.mockResolvedValueOnce({ result: "has_completions" });
    const edit = await editMission(call(`/api/admin/missions/${id}`, mission, "PATCH"), params());
    expect([edit.status, await edit.json()]).toEqual([409, { error: "has_completions" }]);
    mocks.saveMission.mockResolvedValueOnce({ result: "updated", id });
    expect((await editMission(call(`/api/admin/missions/${id}`, mission, "PATCH"), params())).status).toBe(200);
    expect(mocks.saveMission).toHaveBeenLastCalledWith(id, expect.anything());
    mocks.archiveMission.mockResolvedValueOnce("archived");
    expect(await (await archiveMission(call(`/api/admin/missions/${id}/archive`, { actor, requestId }), params())).json()).toEqual({ state: "archived" });
    expect((await editMission(call("/api/admin/missions/nope", mission, "PATCH"), params("nope"))).status).toBe(404);
  });
});

describe("coach workouts", () => {
  const workout = { title: "Leg day", coachName: "Coach Kim", note: "Go easy if the knee feels off", dueOn: "2026-12-10", points: 30,
    exercises: [{ name: "Squat", detail: "3x8" }], assignTo: { memberNumbers: ["ASSE0001"] }, actor, requestId };
  it("creates and assigns, reporting numbers not linked", async () => {
    mocks.createWorkout.mockResolvedValue({ result: "created", id, assigned: 1, notFound: ["ASSE9999"], notCurrent: [] });
    const response = await createWorkout(call("/api/admin/workouts", workout));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id, assigned: 1, notFound: ["ASSE9999"], notCurrent: [] });
    expect(mocks.createWorkout).toHaveBeenCalledWith(expect.objectContaining({ memberNumbers: ["ASSE0001"], staffName: "Reception One", note: "Go easy if the knee feels off" }));
  });
  it("assigns everyone with {all:true}", async () => {
    mocks.createWorkout.mockResolvedValue({ result: "created", id, assigned: 5, notFound: [], notCurrent: [] });
    await createWorkout(call("/api/admin/workouts", { ...workout, note: undefined, assignTo: { all: true } }));
    expect(mocks.createWorkout).toHaveBeenCalledWith(expect.objectContaining({ memberNumbers: null, all: true }));
  });
  it("refuses a coach note for more than one member", async () => {
    mocks.createWorkout.mockResolvedValue({ result: "note_needs_one_member" });
    const response = await createWorkout(call("/api/admin/workouts", { ...workout, assignTo: { memberNumbers: ["ASSE0001", "ASSE0002"] } }));
    expect([response.status, await response.json()]).toEqual([400, { error: "note_needs_one_member" }]);
  });
  it.each([{ exercises: [] }, { points: 301 }, { assignTo: { all: false } }, { assignTo: { memberNumbers: [] } }, { note: "x".repeat(501) }])(
    "refuses %j", async (bad) => {
      expect((await createWorkout(call("/api/admin/workouts", { ...workout, ...bad }))).status).toBe(400);
    });
  it("lists without notes, and archives", async () => {
    mocks.workouts.mockResolvedValue([{ id, title: "Leg day", coachName: "Coach Kim", dueOn: "2026-12-10", points: 30, assigned: 2, completed: 1 }]);
    const list = await (await listWorkouts(call("/api/admin/workouts"))).json();
    expect(JSON.stringify(list)).not.toContain("knee");
    expect(list[0]).toEqual({ id, title: "Leg day", coachName: "Coach Kim", dueOn: "2026-12-10", points: 30, assigned: 2, completed: 1 });
    mocks.archiveWorkout.mockResolvedValueOnce("not_found");
    expect((await archiveWorkout(call(`/api/admin/workouts/${id}/archive`, { actor, requestId }), params())).status).toBe(404);
  });
  it("all of them keep the admin guard", async () => {
    expect((await listWorkouts(call("/api/admin/workouts", undefined, "GET", { origin: "https://rewards.example.test" }))).status).toBe(403);
    expect((await createMission(call("/api/admin/missions", mission, "POST", { cookie: "x=1" }))).status).toBe(403);
    mocks.env.mockReturnValue({});
    expect((await hide(call("/api/admin/community/hide", { postId: id, reason: "x", actor, requestId }))).status).toBe(503);
  });
});
