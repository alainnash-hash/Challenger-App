import { guardSecurity, reply } from "@/lib/admin/http";
import { KNOWN_LEDGER_SOURCES } from "@/lib/security/known-sources";
import { parseSince, SIGNALS_MAX_ROWS, signalsSchema } from "@/lib/security/signals";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Security Watch's hourly read (design v2, 5.1). Read-only, behind its own key
// (REWARDS_SECURITY_KEY), server-to-server only, no-store. ?since= at most 48
// hours back. At most 2,000 event rows; past that the answer says truncated.
// The answer is checked against the exact shape before it is sent.
export async function GET(request: Request) {
  const refused = await guardSecurity(request);
  if (refused) return refused;
  const since = parseSince(new URL(request.url).searchParams.get("since"));
  if (!since) return reply({ error: "invalid", field: "since" }, 400);
  try {
    const { data, error } = await createAdminClient().rpc("security_signals", {
      p_since: since.toISOString(), p_known: [...KNOWN_LEDGER_SOURCES], p_limit: SIGNALS_MAX_ROWS,
    }).abortSignal(AbortSignal.timeout(8000));
    if (error) return reply({ error: "unavailable" }, 503);
    const parsed = signalsSchema.safeParse(data);
    if (!parsed.success) return reply({ error: "unavailable" }, 503);
    return reply(parsed.data, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
