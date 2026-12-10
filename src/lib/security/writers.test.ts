import { beforeEach, describe, expect, it, vi } from "vitest";

// Security Watch Part A, design tests 4, 5 and 13: every writer records the right
// kind and detail on each refusal path, never the email or code typed, and a
// failed write never changes the answer. The real event writer runs; only the
// database, Supabase Auth and the stores below it are faked (synthetic values).
const mocks = vi.hoisted(() => ({
  env: vi.fn(), limit: vi.fn(), adminRpc: vi.fn(), otp: vi.fn(), verify: vi.fn(), getUser: vi.fn(), rpc: vi.fn(),
  queue: vi.fn(), season: vi.fn(), awardWeek: vi.fn(), awardSeason: vi.fn(), signature: vi.fn(), webhook: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/auth/verified-email", () => ({ recordVerifiedEmail: async () => undefined }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.adminRpc }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signInWithOtp: mocks.otp, verifyOtp: mocks.verify, getUser: mocks.getUser }, rpc: mocks.rpc }),
}));
vi.mock("@/lib/admin/store", () => ({
  adminStore: () => ({ linkQueue: mocks.queue, gymTimeZone: async () => "Australia/Melbourne", leaderboardSeason: mocks.season,
    awardWeek: mocks.awardWeek, awardSeason: mocks.awardSeason,
    // The daily run also records streak rewards and settles the gym goal (migration 20261206010000).
    streakInputs: async () => ({ members: [], days: [], holidayWeeks: [], target: 3, firstMilestone: 4 }), awardGoal: async () => ({ result: "settled", months: 0, winners: 0 }),
    // ... and the badges (migration 20261208060000).
    recordStreakBadges: async () => ({ result: "recorded", added: 0 }), awardBadges: async () => ({ result: "ok", members: 0, added: 0 }) }),
}));
vi.mock("@/lib/admin/leaderboard", () => ({ weeksToAward: () => ["2026-12-07", "2026-12-14"] }));
vi.mock("@/lib/security/ahp-sync-signature", () => ({ verifyAhpSyncSignature: mocks.signature }));
vi.mock("@/lib/domain/webhook", () => ({ ahpSyncWebhookSchema: { safeParse: mocks.webhook } }));

import { POST as email } from "@/app/api/auth/email/route";
import { POST as verify } from "@/app/api/auth/verify/route";
import { GET as linkQueue } from "@/app/api/admin/link-queue/route";
import { GET as cron } from "@/app/api/cron/week-bonus/route";
import { POST as webhook } from "@/app/api/webhooks/ahp-sync/route";
import { runMemberAction } from "@/lib/survivor/actions";
import { claimRecipeShare } from "@/lib/recipes/share";
import { resetSecurityEventBrake } from "@/lib/security/events";

const hashKey = "fixture-security-hash-key-0123456789abcdef";
const adminKey = "fixture-admin-key-not-real-0123456789abcdef";
const cronSecret = "fixture-cron-secret-not-real-0123456789ab";
const typedEmail = "anon0001@example.test";
const typedCode = "12345678";
const userId = "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21";
const site = "https://rewards.example.test";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
async function recorded() {
  await flush();
  return mocks.adminRpc.mock.calls.filter(([fn]) => fn === "record_security_event").map(([, args]) => args as Record<string, unknown>);
}
const answer = async (response: Response) => ({ status: response.status, body: await response.text(), location: response.headers.get("location") });

const jsonPost = (path: string, body: unknown, headers: Record<string, string> = {}) => new Request(`${site}${path}`, {
  method: "POST", headers: { origin: site, "content-type": "application/json", "x-real-ip": "203.0.113.7", "x-vercel-ip-country": "AU", ...headers },
  body: JSON.stringify(body),
});
const formPost = (path: string, fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return new Request(`${site}${path}`, { method: "POST", headers: { origin: site, accept: "application/json", "x-real-ip": "203.0.113.7" }, body: form });
};
const adminGet = (headers: Record<string, string> = {}) => new Request(`${site}/api/admin/link-queue`, {
  headers: { authorization: `Bearer ${adminKey}`, "x-real-ip": "203.0.113.7", ...headers },
});
const cronGet = (secret = cronSecret) => new Request(`${site}/api/cron/week-bonus`, { headers: { authorization: `Bearer ${secret}` } });
const hookPost = () => new Request(`${site}/api/webhooks/ahp-sync`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });

beforeEach(() => {
  vi.resetAllMocks();
  resetSecurityEventBrake();
  mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey, REWARDS_ADMIN_KEY: adminKey, CRON_SECRET: cronSecret, AHP_SYNC_WEBHOOK_SECRET: "fixture-webhook-secret-0123456789abcdef" });
  mocks.limit.mockResolvedValue("ok");
  mocks.adminRpc.mockImplementation(() => ({ abortSignal: async () => ({ data: null, error: null }) }));
  mocks.otp.mockResolvedValue({ error: null });
  mocks.verify.mockResolvedValue({ data: { session: {}, user: { id: userId, email: typedEmail } }, error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
  mocks.queue.mockResolvedValue([]);
  mocks.season.mockResolvedValue({ id: "a3c1f0de-2b4e-4c6d-8e9f-0a1b2c3d4e5f" });
  mocks.awardWeek.mockResolvedValueOnce({ result: "awarded", winners: 3 }).mockResolvedValueOnce({ result: "already" });
  mocks.awardSeason.mockResolvedValue({ result: "not_finished" });
  mocks.signature.mockReturnValue(true);
  mocks.webhook.mockReturnValue({ success: true, data: { events: [] } });
});

it("allows a fifth code request for an email and refuses the sixth before contacting Supabase", async () => {
  let recipientAttempts = 0;
  mocks.limit.mockImplementation(async (scope, _subject, max) =>
    scope === "auth-email-recipient" && ++recipientAttempts > max ? "limited" : "ok");

  for (let attempt = 0; attempt < 5; attempt++) {
    expect((await email(jsonPost("/api/auth/email", { email: typedEmail }))).status).toBe(200);
  }
  expect((await email(jsonPost("/api/auth/email", { email: typedEmail }))).status).toBe(429);
  expect(mocks.limit).toHaveBeenCalledWith("auth-email-recipient", typedEmail, 5, 900);
  expect(mocks.limit).toHaveBeenCalledWith("auth-email-address", "203.0.113.7", 100, 900);
  expect(mocks.otp).toHaveBeenCalledTimes(5);
});

// Each case: the call, the setup for that path, and the one event it must leave.
type Case = { name: string; setup?: () => void; call: () => Promise<Response>; kind: string; detail: string | null; subject: "email" | "user" | null };
const cases: Case[] = [
  { name: "email: code sent", call: () => email(jsonPost("/api/auth/email", { email: typedEmail })), kind: "email_requested", detail: null, subject: "email" },
  { name: "email: address limit", setup: () => { mocks.limit.mockResolvedValueOnce("limited").mockResolvedValueOnce("ok"); },
    call: () => email(jsonPost("/api/auth/email", { email: typedEmail })), kind: "email_limited", detail: "address", subject: "email" },
  { name: "email: recipient limit", setup: () => { mocks.limit.mockResolvedValueOnce("ok").mockResolvedValueOnce("limited"); },
    call: () => email(jsonPost("/api/auth/email", { email: typedEmail })), kind: "email_limited", detail: "recipient", subject: "email" },
  { name: "email: Supabase's own limit", setup: () => { mocks.otp.mockResolvedValue({ error: { status: 429 } }); },
    call: () => email(jsonPost("/api/auth/email", { email: typedEmail })), kind: "email_limited", detail: "supabase", subject: "email" },
  { name: "verify: right code", call: () => verify(jsonPost("/api/auth/verify", { email: typedEmail, code: typedCode })), kind: "code_ok", detail: null, subject: "email" },
  { name: "verify: wrong code", setup: () => { mocks.verify.mockResolvedValue({ data: { session: null }, error: { status: 403 } }); },
    call: () => verify(jsonPost("/api/auth/verify", { email: typedEmail, code: typedCode })), kind: "code_wrong", detail: null, subject: "email" },
  { name: "verify: address limit", setup: () => { mocks.limit.mockResolvedValueOnce("limited").mockResolvedValueOnce("ok"); },
    call: () => verify(jsonPost("/api/auth/verify", { email: typedEmail, code: typedCode })), kind: "code_limited", detail: "address", subject: "email" },
  { name: "verify: recipient limit", setup: () => { mocks.limit.mockResolvedValueOnce("ok").mockResolvedValueOnce("limited"); },
    call: () => verify(jsonPost("/api/auth/verify", { email: typedEmail, code: typedCode })), kind: "code_limited", detail: "recipient", subject: "email" },
  { name: "verify: Supabase's own limit", setup: () => { mocks.verify.mockResolvedValue({ data: { session: null }, error: { status: 429 } }); },
    call: () => verify(jsonPost("/api/auth/verify", { email: typedEmail, code: typedCode })), kind: "code_limited", detail: "supabase", subject: "email" },
  { name: "claim: not linked", setup: () => { mocks.rpc.mockResolvedValue({ data: { result: "not_linked" }, error: null }); },
    call: () => runMemberAction(formPost("/api/survivor/share", {}), "survivor", "share"), kind: "claim_refused", detail: "not_linked", subject: "user" },
  { name: "claim: not current", setup: () => { mocks.rpc.mockResolvedValue({ data: { result: "not_current" }, error: null }); },
    call: () => runMemberAction(formPost("/api/survivor/workout-finish", {}), "survivor", "workout-finish"), kind: "claim_refused", detail: "not_current", subject: "user" },
  { name: "claim: member-action limit", setup: () => { mocks.limit.mockResolvedValue("limited"); },
    call: () => runMemberAction(formPost("/api/survivor/share", {}), "survivor", "share"), kind: "member_limited", detail: "member-action", subject: "user" },
  { name: "recipe: not linked", setup: () => { mocks.rpc.mockResolvedValue({ data: { result: "not_linked" }, error: null }); },
    call: () => claimRecipeShare(jsonPost("/api/recipes/share", { slug: "fixture-recipe" })), kind: "claim_refused", detail: "not_linked", subject: "user" },
  { name: "recipe: invalid", setup: () => { mocks.rpc.mockResolvedValue({ data: { result: "invalid" }, error: null }); },
    call: () => claimRecipeShare(jsonPost("/api/recipes/share", { slug: "fixture-recipe" })), kind: "claim_refused", detail: "invalid", subject: "user" },
  { name: "recipe: the database's per-member limit", setup: () => { mocks.rpc.mockResolvedValue({ data: { result: "limited" }, error: null }); },
    call: () => claimRecipeShare(jsonPost("/api/recipes/share", { slug: "fixture-recipe" })), kind: "member_limited", detail: "recipe-share", subject: "user" },
  { name: "admin: key not set", setup: () => { mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey }); },
    call: () => linkQueue(adminGet()), kind: "admin_not_configured", detail: "admin", subject: null },
  { name: "admin: browser", call: () => linkQueue(adminGet({ origin: site })), kind: "admin_server_only", detail: "admin", subject: null },
  { name: "admin: wrong key", call: () => linkQueue(adminGet({ authorization: "Bearer wrong-key-0123456789abcdef0123456789" })), kind: "admin_401", detail: "admin", subject: null },
  { name: "admin: rate limit", setup: () => { mocks.limit.mockResolvedValue("limited"); }, call: () => linkQueue(adminGet()), kind: "admin_429", detail: "admin", subject: null },
  { name: "cron: secret not set", setup: () => { mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey }); }, call: () => cron(cronGet()), kind: "cron_not_configured", detail: null, subject: null },
  { name: "cron: wrong secret", call: () => cron(cronGet("wrong-secret-0123456789abcdef0123456789")), kind: "cron_401", detail: null, subject: null },
  { name: "webhook: bad signature", setup: () => { mocks.signature.mockReturnValue(false); }, call: () => webhook(hookPost()), kind: "webhook_bad_signature", detail: null, subject: null },
  { name: "webhook: rate limit", setup: () => { mocks.limit.mockResolvedValue("limited"); }, call: () => webhook(hookPost()), kind: "webhook_429", detail: null, subject: null },
];

describe("Security Watch writers", () => {
  for (const c of cases) {
    it(`${c.name}: records ${c.kind}${c.detail ? ` (${c.detail})` : ""}, never the email or code typed`, async () => {
      c.setup?.();
      await c.call();
      const rows = await recorded();
      expect(rows.map((row) => [row.p_kind, row.p_detail])).toEqual([[c.kind, c.detail]]);
      const row = rows[0]!;
      if (c.subject === "email") expect(row.p_subject).toMatch(/^e:[0-9a-f]{12}$/);
      if (c.subject === "user") { expect(row.p_subject).toMatch(/^u:[0-9a-f]{12}$/); expect(row.p_user).toBe(userId); }
      if (c.subject === null) expect(row.p_subject).toBeNull();
      const text = JSON.stringify(rows);
      expect(text).not.toContain(typedEmail);
      expect(text).not.toContain("anon0001");
      expect(text).not.toContain(typedCode);
      expect(text).not.toContain("203.0.113.7");
    });

    it(`${c.name}: a failed write never changes the answer`, async () => {
      c.setup?.();
      const normal = await answer(await c.call());
      await flush();
      vi.resetAllMocks();
      // Same setup again, with every database write throwing.
      mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey, REWARDS_ADMIN_KEY: adminKey, CRON_SECRET: cronSecret, AHP_SYNC_WEBHOOK_SECRET: "fixture-webhook-secret-0123456789abcdef" });
      mocks.limit.mockResolvedValue("ok");
      mocks.otp.mockResolvedValue({ error: null });
      mocks.verify.mockResolvedValue({ data: { session: {}, user: { id: userId, email: typedEmail } }, error: null });
      mocks.getUser.mockResolvedValue({ data: { user: { id: userId } }, error: null });
      mocks.queue.mockResolvedValue([]);
      mocks.season.mockResolvedValue({ id: "a3c1f0de-2b4e-4c6d-8e9f-0a1b2c3d4e5f" });
      mocks.awardWeek.mockResolvedValueOnce({ result: "awarded", winners: 3 }).mockResolvedValueOnce({ result: "already" });
      mocks.awardSeason.mockResolvedValue({ result: "not_finished" });
      mocks.signature.mockReturnValue(true);
      mocks.webhook.mockReturnValue({ success: true, data: { events: [] } });
      c.setup?.();
      mocks.adminRpc.mockImplementation(() => { throw new Error("database down"); });
      const broken = await answer(await c.call());
      await flush();
      expect(broken).toEqual(normal);
    });
  }

  it("the prize run leaves one cron_run with counts only (weeks awarded, members paid, season prizes)", async () => {
    const response = await cron(cronGet());
    expect(response.status).toBe(200);
    const rows = await recorded();
    expect(rows.map((row) => [row.p_kind, row.p_detail, row.p_counts])).toEqual([["cron_run", "ok", [1, 3, 0]]]);
  });

  it("a prize run with a failed week records unavailable, and still answers as before", async () => {
    mocks.awardWeek.mockReset().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce({ result: "already" });
    expect((await cron(cronGet())).status).toBe(503);
    expect((await recorded()).map((row) => [row.p_kind, row.p_detail, row.p_counts])).toEqual([["cron_run", "unavailable", [0, 0, 0]]]);
  });

  it("a prize run that fails before any week still leaves its cron_run (the dead-man check never goes silent on a crash)", async () => {
    mocks.season.mockRejectedValue(new Error("x"));
    expect((await cron(cronGet())).status).toBe(503);
    expect((await recorded()).map((row) => [row.p_kind, row.p_detail])).toEqual([["cron_run", "unavailable"]]);
  });

  it("an accepted claim or an ordinary action records nothing", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "claimed", points: 10 }, error: null });
    await claimRecipeShare(jsonPost("/api/recipes/share", { slug: "fixture-recipe" }));
    mocks.rpc.mockResolvedValue({ data: { result: "invalid" }, error: null });
    await runMemberAction(formPost("/api/community/post", { body: "hello" }), "community", "post");
    expect(await recorded()).toEqual([]);
  });

  it("an accepted admin call and a good webhook record nothing", async () => {
    await linkQueue(adminGet());
    await webhook(hookPost());
    expect(await recorded()).toEqual([]);
  });
});
