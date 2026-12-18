import "server-only";

import { z } from "zod";
import { memberNumberSchema } from "@/lib/domain/attendance";
import { getServerEnv } from "@/lib/env.server";
import { adminKeyMatches } from "@/lib/security/admin-key";
import { recordSecurityEvent } from "@/lib/security/events";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

// Shared checks for /api/admin/* (contract agreed with the dashboard side,
// Jimmy approving for Nash, 2026-12-03). Server-to-server only: a request with
// a browser Origin or a Cookie is refused. Nothing here logs the key or emails.

export const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Each refusal leaves a Security Watch event (design v2, 4.2); the write never
// changes or delays the answer. detail says which key's routes were called.
async function guardKey(request: Request, name: "REWARDS_ADMIN_KEY" | "REWARDS_SECURITY_KEY", detail: "admin" | "security"): Promise<Response | null> {
  let key: string | undefined;
  try {
    const env = getServerEnv();
    key = env[name];
    // The read-only key must never be the admin key that can write (Jimmy's review L1).
    if (name === "REWARDS_SECURITY_KEY" && key && key === env.REWARDS_ADMIN_KEY) key = undefined;
  } catch { key = undefined; }
  if (!key) {
    // A security key not set yet is its own kind (review L7): bots probing the routes
    // before setup must not read as "the staff Rewards screen is down" (RW14c).
    if (detail === "security") recordSecurityEvent(request, "security_not_configured");
    else recordSecurityEvent(request, "admin_not_configured", { detail });
    return reply({ error: "not_configured" }, 503);
  }
  if (request.headers.has("origin") || request.headers.has("cookie")) {
    recordSecurityEvent(request, "admin_server_only", { detail });
    return reply({ error: "server_only" }, 403);
  }
  if (!adminKeyMatches(request.headers.get("authorization"), key)) {
    recordSecurityEvent(request, "admin_401", { detail });
    return reply({ error: "unauthorized" }, 401);
  }
  const limit = await takeRateLimit(detail === "admin" ? "admin-api" : "security-api", clientAddress(request), 120, 60);
  if (limit === "unavailable") return reply({ error: "unavailable" }, 503);
  if (limit === "limited") {
    recordSecurityEvent(request, "admin_429", { detail });
    return reply({ error: "rate_limited" }, 429);
  }
  return null;
}

export const guardAdmin = (request: Request) => guardKey(request, "REWARDS_ADMIN_KEY", "admin");
// Security Watch's read-only routes: their own key, never the admin key (Jimmy, 4 Dec).
export const guardSecurity = (request: Request) => guardKey(request, "REWARDS_SECURITY_KEY", "security");

const MAX_BYTES = 8192;
export async function readAdminJson(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return undefined;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return undefined;
  const text = await request.text();
  if (text.length > MAX_BYTES) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

export const actorSchema = z.object({ staffId: z.uuid(), name: z.string().trim().min(1).max(80) }).strict();
// Story-share review (shapes agreed with Jimmy, 4 Dec).
export const adminShareReviewSchema = z.object({
  id: z.uuid(),
  action: z.enum(["seen", "reverse"]),
  note: z.string().trim().max(200).optional(),
  actor: actorSchema,
  requestId: z.uuid(),
}).strict();
export const adminShareListSchema = z.object({
  state: z.enum(["new", "all"]).default("new"),
  // Capped at 50 here and again in the database.
  limit: z.coerce.number().int().min(1).transform((value) => Math.min(value, 50)).default(50),
});
// The leaderboard read: one week (a season week start) or the season so far.
export const adminLeaderboardQuerySchema = z.union([
  z.object({ scope: z.literal("season") }).strict(),
  z.object({ week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict(),
]);
// The weekly top-3 bonus, 1st to 3rd, each 0 to 500 (the database checks it too).
const bonus = z.number().int().min(0).max(500);
export const adminBonusSchema = z.object({ points: z.tuple([bonus, bonus, bonus]), actor: actorSchema, requestId: z.uuid() }).strict();
// "invalid" with the first failing field's name (never its value).
export const invalidField = (error: z.ZodError) => reply({ error: "invalid", field: error.issues[0]?.path.join(".") || "body" }, 400);
export const adminLinkSchema = z.object({
  memberId: z.uuid(),
  memberNumber: memberNumberSchema,
  actor: actorSchema,
  requestId: z.uuid(),
}).strict();
export const adminUnlinkSchema = z.object({
  memberId: z.uuid(),
  actor: actorSchema,
  requestId: z.uuid(),
  reason: z.string().trim().min(1).max(200),
}).strict();

// Phase 3 (shapes agreed with Jimmy, 4 Dec).
const write = { actor: actorSchema, requestId: z.uuid() };
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const adminHideSchema = z.object({ postId: z.uuid(), reason: z.string().trim().min(1).max(200), ...write }).strict();
export const adminHideReplySchema = z.object({ replyId: z.uuid(), reason: z.string().trim().min(1).max(200), ...write }).strict();
export const adminMissionSchema = z.object({
  weekStart: day,
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
  place: z.enum(["app", "gym"]),
  points: z.number().int().min(1).max(200),
  ...write,
}).strict();
export const adminArchiveSchema = z.object(write).strict();
// Earned rewards and the community goal (shapes agreed with Jimmy, 4 Dec).
export const adminRewardListSchema = z.object({
  state: z.enum(["waiting", "all"]).default("waiting"),
  // At most 200, here and in the database.
  limit: z.coerce.number().int().min(1).transform((value) => Math.min(value, 200)).default(50),
});
export const adminRewardGivenSchema = z.object({ id: z.uuid(), ...write }).strict();
// A month is its first day, a real date (2026-12-01).
export const monthStart = z.string().regex(/^\d{4}-\d{2}-01$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Not a real month");
export const adminCommunityGoalSchema = z.object({
  month: monthStart,
  target: z.number().int().min(1).max(1_000_000),
  reward: z.string().trim().min(1).max(80),
  minVisits: z.number().int().min(1).max(31),
  ...write,
}).strict();
// Staff-ticked challenges, the Bring the Fam bonus and the Game Plan goals (shapes agreed with Jimmy, 4 Dec).
export const adminChallengeCompleteSchema = z.object({
  mission: z.uuid(),
  memberNumber: memberNumberSchema,
  note: z.string().trim().max(200).optional(),
  ...write,
}).strict();
export const adminFamBonusSchema = z.object({ memberNumber: memberNumberSchema, guestMemberNumber: memberNumberSchema, ...write }).strict();
export const adminChallengeListSchema = z.object({
  week: z.coerce.number().int().min(1).max(6).optional(),
  state: z.enum(["waiting", "done", "all"]).default("all"),
  // At most 200, here and in the database.
  limit: z.coerce.number().int().min(1).transform((value) => Math.min(value, 200)).default(100),
});
export const adminWorkoutSchema = z.object({
  title: z.string().trim().min(1).max(80),
  coachName: z.string().trim().min(1).max(80),
  note: z.string().trim().max(500).optional(),
  dueOn: day,
  points: z.number().int().min(0).max(300),
  exercises: z.array(z.object({ name: z.string().trim().min(1).max(80), detail: z.string().trim().max(120).optional() }).strict()).min(1).max(20),
  assignTo: z.union([z.object({ memberNumbers: z.array(memberNumberSchema).min(1).max(1000) }).strict(), z.object({ all: z.literal(true) }).strict()]),
  ...write,
}).strict();
// A staff action on one member by number: reset their display name, remove their profile photo (Nash, 7 Dec).
export const adminMemberActionSchema = z.object({ memberNumber: memberNumberSchema, ...write }).strict();
// Take a member off the competition or put them back, by number (Nash, 8 Dec: "use app, never compete").
export const adminCompetesSchema = z.object({ memberNumber: memberNumberSchema, competes: z.boolean(), ...write }).strict();
// Bring a friend v2 (Nash, 17-18 Dec). Staff: the members whose friend signed up (due: the gym's free session not yet
// handed over), given / undo, and take_back (the friend cancelled and was refunded). At most 200 rows.
const listLimit = z.coerce.number().int().min(1).transform((value) => Math.min(value, 200)).default(100);
export const adminReferralListSchema = z.object({ state: z.enum(["due", "all"]).default("due"), limit: listLimit });
export const adminReferralStepSchema = z.object({ id: z.uuid(), step: z.enum(["payout_given", "undo_payout", "take_back"]), ...write }).strict();
// The sync: friends' invites by state, oldest first, page after page (after: the last id of the previous page), and
// one step on one invite. "joined" needs the friend's new member number and the day their paid trial or membership
// started; no other step takes either.
export const adminReferralInviteListSchema = z.object({
  state: z.enum(["new", "lead_created"]).default("new"),
  limit: listLimit,
  after: z.uuid().nullable().default(null),
});
export const adminReferralInviteStepSchema = z.object({
  id: z.uuid(),
  step: z.enum(["not_new", "lead_created", "joined"]),
  memberNumber: memberNumberSchema.optional(),
  joinedOn: day.refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Not a real date").optional(),
  ...write,
}).strict().refine((body) => [body.memberNumber, body.joinedOn].every((value) => (value !== undefined) === (body.step === "joined")), { path: ["memberNumber"] });
// Staff undo a member's own recovery room log (contract with the sync, 10 Dec): the member and the log's day, a real date.
export const adminRecoveryRemoveSchema = z.object({
  memberNumber: memberNumberSchema,
  day: day.refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Not a real date"),
  ...write,
}).strict();
