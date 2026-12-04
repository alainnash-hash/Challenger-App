import { guardAdmin, adminShareListSchema, invalidField, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Story shares for staff review (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?state=new|all&limit=  ->  { newCount, rows: [...] }, newest first, at most 50
//   ?count=1               ->  { newCount }   (the dashboard's badge)
// Rows carry the gym member number, never an email or a name.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const countOnly = params.get("count");
  if (countOnly !== null && countOnly !== "1") return reply({ error: "invalid", field: "count" }, 400);
  const query = countOnly === null
    ? adminShareListSchema.safeParse({ state: params.get("state") ?? undefined, limit: params.get("limit") ?? undefined })
    : null;
  if (query && !query.success) return invalidField(query.error);
  try {
    const store = adminStore();
    if (!query) return reply({ newCount: await store.shareNewCount() }, 200);
    const [newCount, rows] = await Promise.all([store.shareNewCount(), store.shareClaims(query.data.state, query.data.limit)]);
    return reply({ newCount, rows }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
