import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { memberNumberSchema } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A member's three 2027 Game Plan goals, for coaches (shape agreed with Jimmy, 4 Dec). Read-only.
//   ?memberNumber=  ->  { goals: [string, string, string], updatedAt }
//   404 not_found (no such member) | 404 none (the member has not entered goals yet)
// The goals are private to the member and the coaches: this is the only staff route that returns their words, it is
// key-only, and the challenge list says only whether goals are set.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const number = memberNumberSchema.safeParse(new URL(request.url).searchParams.get("memberNumber"));
  if (!number.success) return reply({ error: "invalid", field: "memberNumber" }, 400);
  try {
    const result = await adminStore().gamePlan(number.data);
    if (result.result === "ok") return reply({ goals: result.goals, updatedAt: result.updatedAt }, 200);
    return reply({ error: result.result === "none" ? "none" : "not_found" }, 404);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
