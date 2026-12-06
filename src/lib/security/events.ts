import "server-only";

import { after } from "next/server";
import { getServerEnv } from "@/lib/env.server";
import { addressOf, countryOf, emailSubject, hashKeyFrom, securityHash, userSubject } from "@/lib/security/event-hash";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/database.types";

// The generated types mark every argument as required text; the function takes null
// for all but p_kind (migration 20261208000000), so the call says so here.
type EventArgs = Database["public"]["Functions"]["record_security_event"]["Args"];

// Security Watch for Rewards, Part A (design v2, section 4). One small row per
// sign-in attempt, refusal, limit hit and prize run, read hourly by the
// dashboard. Never blocks or fails a request: the write runs after the answer
// (Next's after(), or a detached promise outside a request), with a short
// timeout, and any failure is only counted. Never stores the email or code
// typed, or a raw address: emails, user ids and addresses become a keyed hash
// (REWARDS_SECURITY_HASH_KEY); without that key they are left out.

export type SecurityEventKind =
  | "email_requested" | "email_limited" | "code_wrong" | "code_ok" | "code_limited"
  | "claim_refused" | "member_limited"
  | "admin_401" | "admin_server_only" | "admin_not_configured" | "admin_429" | "security_not_configured"
  | "cron_401" | "cron_not_configured" | "cron_run"
  | "webhook_bad_signature" | "webhook_429";

export type SecurityEventOptions = {
  /** A small closed code (letters, digits, _ and -), never free text. */
  detail?: string;
  /** Sign-in routes: the account is the typed email, kept only as "e:" + keyed hash. */
  email?: string;
  /** Member routes: stored as the member number when linked, else "u:" + keyed hash. */
  userId?: string;
  /** cron_run only: weeks awarded, members paid, season prizes. */
  counts?: [number, number, number];
};

const TIMEOUT_MS = 1500;
let failures = 0;
/** Writes that failed since this server instance started (a counter, never details). */
export const securityEventFailures = () => failures;

// A first, per-instance brake for the kinds anyone on the internet can cause (Jimmy's
// review H1): past 30 a minute from one address, or 120 a minute of one kind, this
// instance stops calling the database for the rest of that minute. The database's own
// caps are lower (10 a minute per source), so it has already counted the flood as
// dropped rows by then; this only saves the writes and the after() time.
const OPEN_KINDS = new Set<SecurityEventKind>(["email_requested", "email_limited", "code_wrong", "code_ok", "code_limited",
  "admin_401", "admin_server_only", "admin_not_configured", "admin_429", "security_not_configured",
  "cron_401", "cron_not_configured", "webhook_bad_signature", "webhook_429"]);
const PER_SOURCE_MINUTE = 30;
const PER_KIND_MINUTE = 120;
let minute = 0;
const seen = new Map<string, number>();
function brake(kind: SecurityEventKind, address: string | null, now = Date.now()): boolean {
  if (!OPEN_KINDS.has(kind)) return false;
  const current = Math.floor(now / 60_000);
  if (current !== minute) { minute = current; seen.clear(); }
  const bump = (name: string) => { const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); return n; };
  const byKind = bump(kind);
  const bySource = bump(`${kind}|${address ?? ""}`);
  return byKind > PER_KIND_MINUTE || bySource > PER_SOURCE_MINUTE;
}
/** For tests: forget this instance's counts. */
export const resetSecurityEventBrake = () => { minute = 0; seen.clear(); };

export function recordSecurityEvent(request: Request | null, kind: SecurityEventKind, options: SecurityEventOptions = {}): void {
  try {
    const headers = request?.headers;
    // Read now: the request may be gone once the answer is sent.
    const address = headers ? addressOf(headers) : null;
    const country = headers ? countryOf(headers) : null;
    if (brake(kind, address)) return;
    const write = async () => {
      try {
        const key = hashKeyFrom(getServerEnv());
        const subject = options.userId ? userSubject(key, options.userId) : options.email ? emailSubject(key, options.email) : null;
        const detail = options.detail && /^[a-z0-9_-]{1,32}$/.test(options.detail) ? options.detail : null;
        const { error } = await createAdminClient().rpc("record_security_event", {
          p_kind: kind, p_subject: subject, p_user: options.userId ?? null,
          p_ip_hash: address ? securityHash(key, address) : null, p_country: country,
          p_detail: detail, p_counts: options.counts ?? null,
        } as unknown as EventArgs).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
        if (error) failures += 1;
      } catch {
        failures += 1;
      }
    };
    try { after(write); } catch { void write(); }
  } catch {
    failures += 1;
  }
}
