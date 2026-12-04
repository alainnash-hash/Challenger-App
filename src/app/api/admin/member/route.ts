import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { memberNumberSchema } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Which Rewards account holds a gym member number, so reception can undo a
// wrong link by number (contract from the dashboard side, Jimmy, 2026-12-04).
// Read-only: no audit row, and the email only ever leaves masked.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const number = memberNumberSchema.safeParse(new URL(request.url).searchParams.get("memberNumber")?.trim().toUpperCase());
  if (!number.success) return reply({ error: "invalid" }, 400);
  try {
    const found = await adminStore().linkedMember(number.data);
    if (found === "several") return reply({ error: "several" }, 409);
    if (!found) return reply({ error: "not_linked" }, 404);
    return reply(found, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
