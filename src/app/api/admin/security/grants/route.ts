import { guardSecurity, reply } from "@/lib/admin/http";
import expected from "@/lib/security/expected-grants.json";
import { grantsAnswer, grantsReportSchema } from "@/lib/security/grants";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The weekly drift check (design v2, section 7): the live database's grants,
// row-level security and policies against what this deployment's migrations
// expect. Names and counts only, never rows. Same key and guard as signals.
export async function GET(request: Request) {
  const refused = await guardSecurity(request);
  if (refused) return refused;
  try {
    const want = grantsReportSchema.parse(expected.report);
    const { data, error } = await createAdminClient().rpc("security_grants_report").abortSignal(AbortSignal.timeout(8000));
    if (error) return reply({ error: "unavailable" }, 503);
    const live = grantsReportSchema.safeParse(data);
    if (!live.success) return reply({ error: "unavailable" }, 503);
    return reply(grantsAnswer(want, live.data, expected.generatedFrom), 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
