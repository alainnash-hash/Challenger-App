import { z } from "zod";
import { guardAdmin, reply } from "@/lib/admin/http";
import { adminStore } from "@/lib/admin/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Recent Community posts for moderation, newest first, hidden ones included
// and flagged (shape agreed with Jimmy, 4 Dec). No emails.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const raw = new URL(request.url).searchParams.get("limit");
  const limit = z.coerce.number().int().min(1).max(100).safeParse(raw ?? 50);
  if (!limit.success) return reply({ error: "invalid" }, 400);
  try {
    return reply({ posts: await adminStore().communityPosts(limit.data) }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
