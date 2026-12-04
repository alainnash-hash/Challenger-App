import { guardSecurity, reply } from "@/lib/admin/http";
import { getServerEnv } from "@/lib/env.server";
import { hashKeyFrom } from "@/lib/security/event-hash";
import { securityEventFailures } from "@/lib/security/events";
import { KNOWN_LEDGER_SOURCES } from "@/lib/security/known-sources";
import { parseSince, SIGNALS_PER_KIND, signalsSchema } from "@/lib/security/signals";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Security Watch's hourly read (design v2, 5.1). Read-only, behind its own key
// (REWARDS_SECURITY_KEY), server-to-server only, no-store. ?since= at most 48
// hours back. At most 125 events of each kind, the newest; past that the answer
// says truncated, and kindCounts still has every kind's total. A missing or reused
// hash key is said in couldNot (review M2), never left silent. The answer is
// checked against the exact shape before it is sent.
export async function GET(request: Request) {
  const refused = await guardSecurity(request);
  if (refused) return refused;
  const since = parseSince(new URL(request.url).searchParams.get("since"));
  if (!since) return reply({ error: "invalid", field: "since" }, 400);
  try {
    const { data, error } = await createAdminClient().rpc("security_signals", {
      p_since: since.toISOString(), p_known: [...KNOWN_LEDGER_SOURCES], p_per_kind: SIGNALS_PER_KIND,
    }).abortSignal(AbortSignal.timeout(8000));
    if (error || !data || typeof data !== "object" || Array.isArray(data)) return reply({ error: "unavailable" }, 503);
    const answer = data as Record<string, unknown>;
    const couldNot = Array.isArray(answer.couldNot) ? [...answer.couldNot] : answer.couldNot;
    if (Array.isArray(couldNot) && !hashKeyFrom(getServerEnv())) couldNot.push({ check: "ip_hash", why: "no_hash_key" });
    const parsed = signalsSchema.safeParse({ ...answer, couldNot, writeFailures: securityEventFailures() });
    if (!parsed.success) return reply({ error: "unavailable" }, 503);
    return reply(parsed.data, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
