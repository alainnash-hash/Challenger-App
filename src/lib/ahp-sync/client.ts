import "server-only";

import { z } from "zod";
import { attendanceDaySchema, memberNumberSchema, type AttendanceDay } from "@/lib/domain/attendance";

// Server-side calls to ahp-sync's /api/rewards/* endpoints (contract:
// ahp-sync outputs/rewards-connect/BRIEF-rewards-connect-build-2026-12-03.md and
// its agreed amendments). The browser never calls ahp-sync. Responses are
// checked; fields we don't use are dropped.

const memberClass = z.enum(["customer", "family", "staff"]);
const lookupSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("one"),
    member: z.object({
      memberNumber: memberNumberSchema,
      firstName: z.string().trim().max(80).nullable().optional(),
      status: z.string().max(40),
      memberClass,
    }),
  }),
  z.object({ state: z.literal("several") }),
  z.object({ state: z.literal("none") }),
  z.object({ state: z.literal("inactive") }),
]);
export type MemberLookup = z.infer<typeof lookupSchema>;

const membershipSchema = z.object({
  memberNumber: memberNumberSchema,
  status: z.string().max(40),
  current: z.boolean(),
  memberClass,
  planKind: z.enum(["membership", "trial", "class_pack", "family", "staff"]),
  plan: z.string().max(160),
  // Optional: lets a reception link (which has no email lookup) keep the name.
  firstName: z.string().trim().max(80).nullable().optional(),
  recoveryAccess: z.boolean().nullable(),
  classAccess: z.boolean().nullable(),
  includedSessionsPerWeek: z.number().int().nonnegative().max(14).nullable(),
  asOf: z.string().max(40),
});
export type Membership = z.infer<typeof membershipSchema>;

const attendanceSchema = z.object({ days: z.array(attendanceDaySchema).max(5000) });

export class AhpSyncUnavailable extends Error {}

export type LinkContext = { rewardsAccountId: string } & ({ kind: "self"; email: string } | { kind: "staff"; staffName: string });

export type AhpSyncClient = {
  lookup(email: string): Promise<MemberLookup>;
  // "ok", or why ahp-sync refused to link that member number.
  // who: for linked:true, the Rewards account and who is linking. A self-link
  // sends the sign-in email, and ahp-sync re-checks it matches this number.
  link(memberNumber: string, linked: boolean, who?: LinkContext): Promise<"ok" | "not_found" | "not_current" | "email_mismatch">;
  membership(memberNumber: string): Promise<Membership | null>;
  attendance(memberNumber: string, from: string): Promise<AttendanceDay[]>;
};

const TIMEOUT_MS = 8000;
// Past visits can be a few thousand days: give that one call longer.
const ATTENDANCE_TIMEOUT_MS = 25_000;

// Null when ahp-sync isn't set up in this environment yet.
export function createAhpSyncClient(
  env: { AHP_SYNC_BASE_URL?: string; AHP_SYNC_API_KEY?: string },
  fetchImpl: typeof fetch = fetch,
): AhpSyncClient | null {
  if (!env.AHP_SYNC_BASE_URL || !env.AHP_SYNC_API_KEY) return null;
  const base = env.AHP_SYNC_BASE_URL.replace(/\/+$/, "");
  const key = env.AHP_SYNC_API_KEY;

  async function call(path: string, init: { method: "GET" | "POST"; body?: unknown; timeoutMs?: number }) {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        headers: { "x-ahp-sync-key": key, ...(init.body ? { "content-type": "application/json" } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
      });
    } catch {
      throw new AhpSyncUnavailable("ahp-sync could not be reached");
    }
    let body: unknown = null;
    try { body = await response.json(); } catch { /* checked below */ }
    return { status: response.status, body };
  }
  const parsed = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const result = schema.safeParse(body);
    if (!result.success) throw new AhpSyncUnavailable("ahp-sync sent an unexpected response");
    return result.data;
  };

  return {
    async lookup(email) {
      const { status, body } = await call("/api/rewards/member-lookup", { method: "POST", body: { email } });
      if (status !== 200) throw new AhpSyncUnavailable(`member lookup failed (${status})`);
      return parsed(lookupSchema, body);
    },
    async link(memberNumber, linked, who) {
      const extra = !who ? {} : who.kind === "self"
        ? { email: who.email, linkedBy: { kind: "self" }, rewardsAccountId: who.rewardsAccountId }
        : { linkedBy: { kind: "staff", staffName: who.staffName }, rewardsAccountId: who.rewardsAccountId };
      const { status, body } = await call("/api/rewards/link", { method: "POST", body: { memberNumber, linked, ...extra } });
      if (status === 200) return "ok";
      // Only the agreed answers count; anything else (a misrouted URL, say) is
      // an outage, never a final "not found" (review M5).
      const code = (body as { error?: unknown } | null)?.error;
      if (status === 404 && code === "not_found") return "not_found";
      if (status === 409 && code === "not_current") return "not_current";
      if (status === 409 && code === "email_mismatch") return "email_mismatch";
      throw new AhpSyncUnavailable(`link failed (${status})`);
    },
    async membership(memberNumber) {
      const { status, body } = await call(`/api/rewards/membership?member=${encodeURIComponent(memberNumber)}`, { method: "GET" });
      if (status === 404) return null;
      if (status !== 200) throw new AhpSyncUnavailable(`membership failed (${status})`);
      return parsed(membershipSchema, body);
    },
    async attendance(memberNumber, from) {
      const query = `member=${encodeURIComponent(memberNumber)}&from=${encodeURIComponent(from)}`;
      const { status, body } = await call(`/api/rewards/attendance?${query}`, { method: "GET", timeoutMs: ATTENDANCE_TIMEOUT_MS });
      if (status !== 200) throw new AhpSyncUnavailable(`attendance failed (${status})`);
      return parsed(attendanceSchema, body).days;
    },
  };
}
