import { guardAdmin, reply } from "@/lib/admin/http";
import { signupList } from "@/lib/admin/signups";
import { adminStore } from "@/lib/admin/store";
import { localDate } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Every Rewards login and its state, for the dashboard's Sign-ups list (brief B, Jimmy 10 Dec). Read-only. The
// emails are for that staff screen only: nothing here logs them.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    return reply({ v: 1, ...signupList(await store.signupInputs(today)) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
