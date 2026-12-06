import { z } from "zod";

// GET /api/admin/security/signals (design v2, 5.1): what the dashboard's hourly
// Security Watch reads. The answer is built by security_signals() in the database
// and checked here against this exact shape before it leaves: every key, nothing
// else. Member numbers only; no names (except the staff name on a take-back),
// emails, phones, typed text, raw addresses, or a member's points by source type.

export const SIGNALS_MAX_ROWS = 2000;
// The newest of each kind, so a flood of one kind never crowds out another (review H1).
// 16 kinds (cron_run is reported apart) x 125 = 2,000 at most.
export const SIGNALS_PER_KIND = 125;
export const SINCE_MAX_MS = 48 * 60 * 60 * 1000;

/** The `since` query value as a time no more than 48 hours back and not in the future, else null. */
export function parseSince(value: string | null, now = Date.now()): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const at = Date.parse(value);
  if (!Number.isFinite(at) || at > now || now - at > SINCE_MAX_MS) return null;
  return new Date(at);
}

const time = z.string().min(1).max(40);
const count = z.number().int().min(0);
const memberNumber = z.string().regex(/^[A-Za-z0-9-]{1,32}$/).nullable();
const subject = z.string().regex(/^([A-Za-z0-9-]{1,32}|[ue]:[0-9a-f]{12})$/).nullable();

export const signalsSchema = z.object({
  generatedAt: time,
  since: time,
  until: time,
  truncated: z.boolean(),
  events: z.array(z.object({
    at: time,
    kind: z.string().regex(/^[a-z0-9_]{1,32}$/),
    subject,
    ipHash: z.string().regex(/^[0-9a-f]{12}$/).nullable(),
    country: z.string().regex(/^[A-Z]{2}$/).nullable(),
    detail: z.string().regex(/^[a-z0-9_-]{1,32}$/).nullable(),
  }).strict()).max(SIGNALS_MAX_ROWS),
  kindCounts: z.array(z.object({ kind: z.string().regex(/^[a-z0-9_]{1,32}$/), stored: count, dropped: count }).strict()),
  // Events with no address hash (all of them when the hash key is missing; review M2).
  nullHashRows: count,
  // Event writes that failed on the server instance that answered (a counter only).
  writeFailures: count,
  pointJumps: z.array(z.object({ memberNumber, points60m: z.number().int(), points24h: z.number().int(), rows24h: count }).strict()),
  claimBursts: z.array(z.object({ memberNumber, claims5m: count, refused60m: count }).strict()),
  takeBacks: z.object({
    today: count,
    avg14d: z.number().min(0),
    byStaffToday: z.array(z.object({ staffName: z.string().max(80), count }).strict()),
    repeatMembers: z.array(z.object({ memberNumber, count7d: count }).strict()),
  }).strict(),
  ledgerSources: z.object({ unknown: z.array(z.object({ sourceType: z.string().max(64), rows24h: count }).strict()), badSourceIds: count }).strict(),
  cronRuns: z.array(z.object({
    at: time, result: z.enum(["ok", "unavailable"]).nullable(), weeks: count.nullable(), membersPaid: count.nullable(),
    pointsPaid: z.number().int(), seasonPrizes: count.nullable(),
  }).strict()).max(3),
  prizeCheck: z.array(z.object({
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), paid: z.number().int(), expected: z.number().int(), ok: z.boolean(),
    issues: z.array(z.enum(["awarded_twice", "no_award", "preseason", "not_a_winner", "amount", "paid_after_award"])),
  }).strict()),
  couldNot: z.array(z.object({ check: z.string().regex(/^[a-z_]{1,40}$/), why: z.string().regex(/^[a-z_]{1,40}$/) }).strict()),
}).strict();

export type Signals = z.infer<typeof signalsSchema>;
