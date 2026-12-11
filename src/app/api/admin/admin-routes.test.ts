import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), sync: vi.fn(), link: vi.fn(), unlink: vi.fn(),
  queue: vi.fn(), claim: vi.fn(), finish: vi.fn(), audit: vi.fn(), linked: vi.fn(), overview: vi.fn(), signedIn: vi.fn(), posts: vi.fn(), signups: vi.fn(), onFile: vi.fn(), lookupEnv: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/code-delivery", () => ({ emailOnFile: mocks.onFile, getContactLookupEnv: mocks.lookupEnv }));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/ahp-sync/client", () => ({ createAhpSyncClient: mocks.sync }));
vi.mock("@/lib/member/store", () => ({ supabaseLinkStore: () => ({}) }));
vi.mock("@/lib/member/link", () => ({ staffLinkMembership: mocks.link, staffUnlinkMembership: mocks.unlink }));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ linkQueue: mocks.queue, claimRequest: mocks.claim, finishRequest: mocks.finish, audit: mocks.audit, linkedMember: mocks.linked, survivorOverviewRows: mocks.overview, rewardsSignedInCount: mocks.signedIn, communityPosts: mocks.posts, signupInputs: mocks.signups, gymTimeZone: async () => "Australia/Melbourne" }),
}));
import { GET as queue } from "./link-queue/route";
import { GET as member } from "./member/route";
import { GET as overview } from "./survivor/overview/route";
import { GET as posts } from "./community/posts/route";
import { GET as signups } from "./signups/route";
import { POST as link } from "./link/route";
import { POST as unlink } from "./unlink/route";

// Synthetic key, ids and member numbers; everything below the routes is mocked.
const key = "fixture-admin-key-not-real-0123456789abcdef";
const actor = { staffId: "6f1c2a52-9d3e-4c41-8a5b-2b7f0d9e1a11", name: "Reception One" };
const memberId = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const requestId = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";

function call(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`https://rewards.example.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${key}`, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
  mocks.sync.mockReturnValue({});
  mocks.claim.mockResolvedValue(null);
  mocks.signedIn.mockResolvedValue(null);
  mocks.link.mockResolvedValue({ outcome: "linked", emailMatches: false });
  mocks.unlink.mockResolvedValue({ outcome: "unlinked", previousMemberNumber: "1126" });
  mocks.queue.mockResolvedValue([{ id: memberId, email: "sam@example.test", issue: "several", checkedAt: null, createdAt: "2026-12-03T08:00:00Z" }]);
});

describe("admin API access", () => {
  it("is off until the key is set, and refuses a wrong key", async () => {
    mocks.env.mockReturnValueOnce({});
    expect((await queue(call("/api/admin/link-queue"))).status).toBe(503);
    expect((await queue(call("/api/admin/link-queue", undefined, { authorization: "Bearer wrong-key-0123456789abcdef0123456789" }))).status).toBe(401);
    expect(mocks.queue).not.toHaveBeenCalled();
  });
  it("refuses anything that looks like a browser", async () => {
    expect((await queue(call("/api/admin/link-queue", undefined, { origin: "https://rewards.example.test" }))).status).toBe(403);
    expect((await queue(call("/api/admin/link-queue", undefined, { cookie: "sb-auth-token=x" }))).status).toBe(403);
  });
  it("is rate limited and fails closed", async () => {
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await queue(call("/api/admin/link-queue"))).status).toBe(429);
    mocks.limit.mockResolvedValueOnce("unavailable");
    expect((await queue(call("/api/admin/link-queue"))).status).toBe(503);
  });
  it("returns the reception queue, no-store", async () => {
    const response = await queue(call("/api/admin/link-queue"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).members[0]).toEqual({ id: memberId, email: "sam@example.test", issue: "several", checkedAt: null, createdAt: "2026-12-03T08:00:00Z" });
  });
});

describe("admin member lookup by gym number", () => {
  const found = { id: memberId, emailMasked: "s***@example.test", linkedAt: "2026-12-04T00:05:00.000Z" };
  it("returns the linked account, masked, no-store", async () => {
    mocks.linked.mockResolvedValue(found);
    const response = await member(call("/api/admin/member?memberNumber=ASSE3129"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(found);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("trims and upper-cases the number before looking", async () => {
    mocks.linked.mockResolvedValue(found);
    await member(call("/api/admin/member?memberNumber=%20asse3129%20"));
    expect(mocks.linked).toHaveBeenCalledWith("ASSE3129");
  });
  it("says not_linked when no active account holds it", async () => {
    mocks.linked.mockResolvedValue(null);
    const response = await member(call("/api/admin/member?memberNumber=1126"));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_linked" });
  });
  it("never guesses when two accounts hold it", async () => {
    mocks.linked.mockResolvedValue("several");
    expect((await member(call("/api/admin/member?memberNumber=1126"))).status).toBe(409);
  });
  it.each(["", "ASSE%253129", "A%2525", "x".repeat(33), "ASSE_3129"])("refuses a malformed number %j without looking", async (value) => {
    expect((await member(call("/api/admin/member?memberNumber=" + value))).status).toBe(400);
    expect((await member(call("/api/admin/member"))).status).toBe(400);
    expect(mocks.linked).not.toHaveBeenCalled();
  });
  it("uses the same guard as the rest of the admin API", async () => {
    expect((await member(call("/api/admin/member?memberNumber=1126", undefined, { origin: "https://rewards.example.test" }))).status).toBe(403);
    expect((await member(call("/api/admin/member?memberNumber=1126", undefined, { authorization: "Bearer wrong-key-0123456789abcdef0123456789" }))).status).toBe(401);
    mocks.limit.mockResolvedValueOnce("limited");
    expect((await member(call("/api/admin/member?memberNumber=1126"))).status).toBe(429);
    expect(mocks.linked).not.toHaveBeenCalled();
  });
  it("fails closed when the database is down", async () => {
    mocks.linked.mockRejectedValue(new Error("down"));
    expect((await member(call("/api/admin/member?memberNumber=1126"))).status).toBe(503);
  });
});

// Brief B (Jimmy, 10 Dec): every Rewards login and its state, for the dashboard's Sign-ups list.
describe("admin sign-ups list", () => {
  const inputs = {
    season: { id: "s1", name: "Summer Survivor" },
    users: [{ id: "u1", email: "sam@example.test", createdAt: "2026-12-01T00:00:00.000Z", lastSignInAt: null }],
    members: [], joined: [], nonCompetitors: [],
  };
  it("lists every login with its state and counts, never cached", async () => {
    mocks.signups.mockResolvedValue(inputs);
    const log = vi.spyOn(console, "info");
    const response = await signups(call("/api/admin/signups"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ v: 1, season: { name: "Summer Survivor" },
      counts: { code_requested: 1, signed_in_unlinked: 0, linked_not_joined: 0, joined: 0 },
      accounts: [{ email: "sam@example.test", state: "code_requested", createdAt: "2026-12-01T00:00:00.000Z", lastSignInAt: null, linkedAt: null, joinedAt: null, memberNumber: null, coach: false }] });
    // Emails are for the staff screen only, never the server log.
    expect(JSON.stringify(log.mock.calls)).not.toContain("sam@example.test");
    log.mockRestore();
  });
  // Nash, 10 Dec ("yes"): reception sees why someone never got in. Opt-in, so the list the dashboard reads now is unchanged.
  it("with delivery=1, says for each code-only login whether the gym has that email on file", async () => {
    mocks.signups.mockResolvedValue({ ...inputs, users: [
      ...inputs.users,
      { id: "u2", email: "stranger@example.test", createdAt: "2026-12-02T00:00:00.000Z", lastSignInAt: null },
      { id: "u3", email: "flaky@example.test", createdAt: "2026-12-03T00:00:00.000Z", lastSignInAt: null },
      { id: "u4", email: "in@example.test", createdAt: "2026-12-04T00:00:00.000Z", lastSignInAt: "2026-12-04T01:00:00.000Z" },
    ] });
    mocks.lookupEnv.mockReturnValue({ GHL_API_KEY: "k", GHL_LOCATION_ID: "l" });
    mocks.onFile.mockImplementation(async (email: string) => {
      if (email === "flaky@example.test") throw new Error("fixture GHL down");
      return email === "sam@example.test";
    });
    const log = vi.spyOn(console, "info");
    const body = await (await signups(call("/api/admin/signups?delivery=1"))).json();
    expect(body.accounts.map((row: { email: string; emailOnFile?: unknown }) => [row.email, row.emailOnFile])).toEqual([
      ["in@example.test", null], ["flaky@example.test", null], ["stranger@example.test", false], ["sam@example.test", true],
    ]);
    // Only logins still waiting on a code are looked up.
    expect(mocks.onFile.mock.calls.map(([email]) => email).sort()).toEqual(["flaky@example.test", "sam@example.test", "stranger@example.test"]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("@example.test");
    log.mockRestore();
  });
  it("with delivery=1 but no GHL settings, every row says null", async () => {
    mocks.signups.mockResolvedValue(inputs);
    mocks.lookupEnv.mockReturnValue(null);
    const body = await (await signups(call("/api/admin/signups?delivery=1"))).json();
    expect(body.accounts[0].emailOnFile).toBeNull();
    expect(mocks.onFile).not.toHaveBeenCalled();
  });
  it("refuses a wrong key and says unavailable when a read fails", async () => {
    expect((await signups(call("/api/admin/signups", undefined, { authorization: "Bearer wrong-key-0123456789abcdef0123456789" }))).status).toBe(401);
    expect(mocks.signups).not.toHaveBeenCalled();
    mocks.signups.mockRejectedValue(new Error("fixture read failed"));
    const response = await signups(call("/api/admin/signups"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });
});

describe("admin Survivor overview and Community posts", () => {
  it("returns the overview, season null when none is running", async () => {
    mocks.overview.mockResolvedValue({ season: null, members: [], days: [], away: [], completions: [], gymMissionIds: [], holidayWeeks: [] });
    mocks.signedIn.mockResolvedValue(7);
    const response = await overview(call("/api/admin/survivor/overview"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ season: null, joined: 0, onTrack: 0, reached: 0, holidayNow: 0, members: [], rewardsSignedIn: 7 });
  });
  it("still returns Survivor progress if the Rewards sign-in count is unavailable", async () => {
    mocks.overview.mockResolvedValue({ season: null, members: [], days: [], away: [], completions: [], gymMissionIds: [], holidayWeeks: [] });
    mocks.signedIn.mockRejectedValue(new Error("count unavailable"));
    const response = await overview(call("/api/admin/survivor/overview"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ joined: 0, rewardsSignedIn: null });
  });
  it("lists posts with a bounded limit", async () => {
    mocks.posts.mockResolvedValue([{ id: "p1", memberNumber: "T-0001", displayName: "Sammy", createdAt: "2026-12-04T03:00:00.000Z", body: "Hi", highFives: 0, hidden: false }]);
    expect((await (await posts(call("/api/admin/community/posts?limit=20"))).json()).posts).toHaveLength(1);
    expect(mocks.posts).toHaveBeenCalledWith(20);
    await posts(call("/api/admin/community/posts"));
    expect(mocks.posts).toHaveBeenLastCalledWith(50);
    expect((await posts(call("/api/admin/community/posts?limit=101"))).status).toBe(400);
    expect((await posts(call("/api/admin/community/posts?limit=abc"))).status).toBe(400);
  });
  it("both use the admin guard and fail closed", async () => {
    expect((await overview(call("/api/admin/survivor/overview", undefined, { cookie: "x=1" }))).status).toBe(403);
    expect((await posts(call("/api/admin/community/posts", undefined, { origin: "https://rewards.example.test" }))).status).toBe(403);
    mocks.overview.mockRejectedValue(new Error("down"));
    expect((await overview(call("/api/admin/survivor/overview"))).status).toBe(503);
    expect(mocks.posts).not.toHaveBeenCalled();
  });
});

describe("admin link", () => {
  const body = { memberId, memberNumber: "1126", actor, requestId };
  it("links, audits with the acting staff member and stores the answer", async () => {
    const response = await link(call("/api/admin/link", body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "linked", memberNumber: "1126", email_matches: false });
    expect(mocks.audit).toHaveBeenCalledWith(actor, "member.link", memberId, expect.objectContaining({ requestId, memberNumber: "1126", outcome: "linked" }));
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { status: 200, body: { state: "linked", memberNumber: "1126", email_matches: false } });
  });
  it("returns the first answer for a repeated requestId without linking again", async () => {
    mocks.claim.mockResolvedValue({ response: { status: 409, body: { error: "number_taken" } } });
    const response = await link(call("/api/admin/link", body));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "number_taken" });
    expect(mocks.link).not.toHaveBeenCalled();
    mocks.claim.mockResolvedValue("pending");
    expect((await link(call("/api/admin/link", body))).status).toBe(409);
  });
  it.each([
    ["member_not_found", 404], ["not_found", 404], ["already_linked", 409], ["number_taken", 409], ["not_current", 409], ["unavailable", 503], ["in_progress", 409], ["member_changed", 409],
  ] as const)("maps %s to %i with the agreed error name", async (outcome, status) => {
    mocks.link.mockResolvedValue({ outcome });
    const response = await link(call("/api/admin/link", body));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: outcome });
  });
  it("refuses a requestId reused for a different request (M1)", async () => {
    mocks.claim.mockResolvedValue("conflict");
    const response = await link(call("/api/admin/link", body));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "request_id_conflict" });
    expect(mocks.link).not.toHaveBeenCalled();
  });
  it("never leaves a requestId stuck when something fails after the claim, an audit write included (H1)", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("audit insert failed"));
    expect((await link(call("/api/admin/link", body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
    mocks.finish.mockClear();
    mocks.link.mockRejectedValueOnce(new Error("timeout"));
    expect((await link(call("/api/admin/link", body))).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("hashes what was asked so a retry can be checked against the original", async () => {
    await link(call("/api/admin/link", body));
    expect(mocks.claim).toHaveBeenCalledWith(requestId, "link", memberId, expect.stringMatching(/^[0-9a-f]{64}$/));
  });
  it("names the account holding a taken number", async () => {
    mocks.link.mockResolvedValue({ outcome: "number_taken", holderMemberId: "m-2" });
    expect(await (await link(call("/api/admin/link", body))).json()).toEqual({ error: "number_taken", holderMemberId: "m-2" });
  });
  it("lets an in-progress answer be retried with the same requestId", async () => {
    mocks.link.mockResolvedValue({ outcome: "in_progress" });
    await link(call("/api/admin/link", body));
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("lets an outage be retried with the same requestId", async () => {
    mocks.link.mockResolvedValue({ outcome: "unavailable" });
    await link(call("/api/admin/link", body));
    expect(mocks.finish).toHaveBeenCalledWith(requestId, { retry: true });
  });
  it("refuses a missing actor, a bad member number or extra fields", async () => {
    for (const bad of [{ ...body, actor: undefined }, { ...body, memberNumber: "11 26" }, { ...body, note: "x" }, { ...body, actor: { ...actor, name: " " } }]) {
      expect((await link(call("/api/admin/link", bad))).status).toBe(400);
    }
    expect(mocks.link).not.toHaveBeenCalled();
  });
});

describe("admin unlink", () => {
  const body = { memberId, actor, requestId, reason: "Linked to the wrong membership" };
  it("unlinks, audits the reason and stores the answer", async () => {
    const response = await unlink(call("/api/admin/unlink", body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "unlinked", previousMemberNumber: "1126" });
    expect(mocks.unlink).toHaveBeenCalledWith(expect.objectContaining({ memberId, requestId }));
    expect(mocks.audit).toHaveBeenCalledWith(actor, "member.unlink", memberId, expect.objectContaining({ reason: "Linked to the wrong membership", outcome: "unlinked" }));
  });
  it("requires a reason", async () => {
    expect((await unlink(call("/api/admin/unlink", { ...body, reason: "" }))).status).toBe(400);
    expect(mocks.unlink).not.toHaveBeenCalled();
  });
});
