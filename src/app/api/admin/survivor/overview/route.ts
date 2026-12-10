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
    const [progress, rewardsSignedIn] = await Promise.all([
      store.gymTimeZone().then(async (timeZone) => {
        const today = localDate(Date.now(), timeZone);
        return survivorOverview(await store.survivorOverviewRows(today), today);
      }),
      store.rewardsSignedInCount().catch(() => null),
    ]);
    return reply({ ...progress, rewardsSignedIn }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
