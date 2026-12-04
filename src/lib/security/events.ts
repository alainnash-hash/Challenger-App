import "server-only";

import { after } from "next/server";
import { getServerEnv } from "@/lib/env.server";
import { addressOf, countryOf, emailSubject, securityHash, userSubject } from "@/lib/security/event-hash";
import { createAdminClient } from "@/lib/supabase/admin";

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
  | "admin_401" | "admin_server_only" | "admin_not_configured" | "admin_429"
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

export function recordSecurityEvent(request: Request | null, kind: SecurityEventKind, options: SecurityEventOptions = {}): void {
  try {
    const headers = request?.headers;
    // Read now: the request may be gone once the answer is sent.
    const address = headers ? addressOf(headers) : null;
    const country = headers ? countryOf(headers) : null;
    const write = async () => {
      try {
        const key = getServerEnv().REWARDS_SECURITY_HASH_KEY;
        const subject = options.userId ? userSubject(key, options.userId) : options.email ? emailSubject(key, options.email) : null;
        const detail = options.detail && /^[a-z0-9_-]{1,32}$/.test(options.detail) ? options.detail : null;
        const { error } = await createAdminClient().rpc("record_security_event", {
          p_kind: kind, p_subject: subject, p_user: options.userId ?? null,
          p_ip_hash: address ? securityHash(key, address) : null, p_country: country,
          p_detail: detail, p_counts: options.counts ?? null,
        }).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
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
