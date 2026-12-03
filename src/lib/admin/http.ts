import "server-only";

import { z } from "zod";
import { memberNumberSchema } from "@/lib/domain/attendance";
import { getServerEnv } from "@/lib/env.server";
import { adminKeyMatches } from "@/lib/security/admin-key";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

// Shared checks for /api/admin/* (contract agreed with the dashboard side,
// Jimmy approving for Nash, 2026-12-03). Server-to-server only: a request with
// a browser Origin or a Cookie is refused. Nothing here logs the key or emails.

export const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function guardAdmin(request: Request): Promise<Response | null> {
  let key: string | undefined;
  try { key = getServerEnv().REWARDS_ADMIN_KEY; } catch { key = undefined; }
  if (!key) return reply({ error: "not_configured" }, 503);
  if (request.headers.has("origin") || request.headers.has("cookie")) return reply({ error: "server_only" }, 403);
  if (!adminKeyMatches(request.headers.get("authorization"), key)) return reply({ error: "unauthorized" }, 401);
  const limit = await takeRateLimit("admin-api", clientAddress(request), 120, 60);
  if (limit === "unavailable") return reply({ error: "unavailable" }, 503);
  if (limit === "limited") return reply({ error: "rate_limited" }, 429);
  return null;
}

const MAX_BYTES = 8192;
export async function readAdminJson(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return undefined;
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return undefined;
  const text = await request.text();
  if (text.length > MAX_BYTES) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

const actorSchema = z.object({ staffId: z.uuid(), name: z.string().trim().min(1).max(80) }).strict();
export const adminLinkSchema = z.object({
  memberId: z.uuid(),
  memberNumber: memberNumberSchema,
  actor: actorSchema,
  requestId: z.uuid(),
}).strict();
export const adminUnlinkSchema = z.object({
  memberId: z.uuid(),
  actor: actorSchema,
  requestId: z.uuid(),
  reason: z.string().trim().min(1).max(200),
}).strict();
