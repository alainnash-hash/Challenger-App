import { reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";
import { getServerEnv } from "@/lib/env.server";
import { runPhotoPurge } from "@/lib/photos/purge";
import { adminKeyMatches } from "@/lib/security/admin-key";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The daily photo clean-up (vercel.json: 00:30 UTC). Vercel sends "Authorization: Bearer <CRON_SECRET>"; nothing
// runs without it, or at all if the secret isn't set (same check as the weekly award run). It (1) deletes the photos
// of posts hidden for 7 days, (2) deletes every file waiting in the queue (members' deletes, unlinks and the like
// normally clear it at once; this is the backstop) and (3) deletes files in the bucket that no photo points at.
// It also closes Bring a friend invites still waiting after 60 days, erasing the friend's email and mobile. Each
// part runs even if the other fails; the answer is 503 if either did, so Vercel shows the failure.
export async function GET(request: Request) {
  let secret: string | undefined;
  try { secret = getServerEnv().CRON_SECRET; } catch { secret = undefined; }
  if (!secret) return reply({ error: "not_configured" }, 503);
  if (!adminKeyMatches(request.headers.get("authorization"), secret)) return reply({ error: "unauthorized" }, 401);
  const [photos, invites] = await Promise.allSettled([runPhotoPurge(), adminStore().closeExpiredReferralInvites()]);
  if (photos.status === "rejected") return reply({ error: "unavailable" }, 503);
  const invitesClosed = invites.status === "fulfilled" ? invites.value : null;
  const failed = photos.value.failed > 0 || invitesClosed === null;
  return reply({ ...photos.value, invitesClosed }, failed ? 503 : 200);
}
