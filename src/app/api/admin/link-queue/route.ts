import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Members who were sent to reception, for the dashboard's queue.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    return reply({ members: await adminStore().linkQueue() }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
