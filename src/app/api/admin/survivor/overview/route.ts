import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { survivorOverview } from "@/lib/admin/survivor-overview";
import { localDate } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Summer Survivor progress for the dashboard's Rewards tab and Retention board
// (shape agreed with Jimmy, 4 Dec). Read-only; keyed by gym member number.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    return reply(survivorOverview(await store.survivorOverviewRows(today), today), 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
