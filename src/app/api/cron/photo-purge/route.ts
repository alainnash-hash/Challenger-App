import { reply } from "@/lib/admin/http";
import { getServerEnv } from "@/lib/env.server";
import { runPhotoPurge } from "@/lib/photos/purge";
import { adminKeyMatches } from "@/lib/security/admin-key";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The daily photo clean-up (vercel.json: 00:30 UTC). Vercel sends "Authorization: Bearer <CRON_SECRET>"; nothing
// runs without it, or at all if the secret isn't set (same check as the weekly award run). It (1) deletes the photos
// of posts hidden for 7 days, (2) deletes every file waiting in the queue (members' deletes, unlinks and the like
// normally clear it at once; this is the backstop) and (3) deletes files in the bucket that no photo points at.
export async function GET(request: Request) {
  let secret: string | undefined;
  try { secret = getServerEnv().CRON_SECRET; } catch { secret = undefined; }
  if (!secret) return reply({ error: "not_configured" }, 503);
  if (!adminKeyMatches(request.headers.get("authorization"), secret)) return reply({ error: "unauthorized" }, 401);
  try {
    const result = await runPhotoPurge();
    return reply(result, result.failed > 0 ? 503 : 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
