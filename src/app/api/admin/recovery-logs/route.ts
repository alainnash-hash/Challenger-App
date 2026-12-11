import { guardAdmin, reply } from "@/lib/admin/http";
import { feedPage, feedQuery } from "@/lib/admin/recovery-logs";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The sync's pull of members' own recovery room logs (contract with the sync, 10 Dec; see src/lib/admin/recovery-logs.ts).
//   GET ?since=<seq>&limit=<n>  ->  200 { v: 1, logs, next } | 400 { code: "invalid_query" } | 503 unavailable
// Read-only, admin key, like the nightly export: no audit row, and the log says only how many rows went out.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const query = feedQuery(new URL(request.url).searchParams);
  if (!query) return reply({ code: "invalid_query" }, 400);
  try {
    const page = feedPage(await adminStore().recoveryLogs(query.since, query.limit), query.since);
    console.info("recovery-logs", page.logs.length);
    return reply(page, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
