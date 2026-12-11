import "server-only";

import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { sessionEnded } from "@/lib/auth/session";
import { isSameOriginPost } from "@/lib/domain/auth";
import { recoveryLogAnswerSchema, recoveryTodaySchema, recoveryUndoAnswerSchema, type RecoveryToday } from "@/lib/domain/recovery";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// The member's own recovery room log (migration 20261211010000), with their session: the database works out who they
// are, whether their plan has the Recovery Room, and today's Melbourne day; nothing in the request chooses any of it.
//   POST /api/recovery/log {source: "qr" | "app"}  ->  200 {result: "logged", points} | 200 {result: "already"}
//   POST /api/recovery/undo {}                     ->  200 {result: "removed" | "none"}
//   either: 401 signed_out | 403 forbidden | not_linked | not_eligible | staff | 400 invalid | 429 limited | 503 unavailable
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const logBody = z.object({ source: z.enum(["qr", "app"]) }).strict();
const undoBody = z.object({}).strict();

async function member(request: Request) {
  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return { refused: json({ error: "forbidden" }, 403) };
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return { refused: json({ error: "signed_out" }, 401) };
  const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
  if (limit !== "ok") return { refused: limit === "limited" ? json({ error: "limited" }, 429) : json({ error: "unavailable" }, 503) };
  let raw: unknown;
  try { raw = await request.json(); } catch { raw = undefined; }
  return { client, raw };
}

export async function postRecoveryLog(request: Request): Promise<Response> {
  try {
    const got = await member(request);
    if ("refused" in got) return got.refused!;
    const input = logBody.safeParse(got.raw);
    if (!input.success) return json({ error: "invalid" }, 400);
    const { data, error } = await got.client.rpc("recovery_log_today", { p_source: input.data.source });
    const answer = recoveryLogAnswerSchema.safeParse(data);
    if (error || !answer.success) return json({ error: "unavailable" }, 503);
    if (answer.data.result === "logged") return json({ result: "logged", points: answer.data.points }, 200);
    if (answer.data.result === "already") return json({ result: "already" }, 200);
    return json({ error: answer.data.result }, 403);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

export async function postRecoveryUndo(request: Request): Promise<Response> {
  try {
    const got = await member(request);
    if ("refused" in got) return got.refused!;
    if (!undoBody.safeParse(got.raw).success) return json({ error: "invalid" }, 400);
    const { data, error } = await got.client.rpc("recovery_undo_today");
    const answer = recoveryUndoAnswerSchema.safeParse(data);
    if (error || !answer.success) return json({ error: "unavailable" }, 503);
    if (answer.data.result === "not_linked") return json({ error: "not_linked" }, 403);
    return json({ result: answer.data.result }, 200);
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

// Today's state for Home and the QR page. Never throws: anything unreadable is "unavailable" (Home then leaves the
// card out; the QR page says to try again).
export async function loadRecoveryToday(): Promise<RecoveryToday> {
  try {
    const client = await createClient();
    const { data: auth, error: authError } = await client.auth.getClaims();
    if (authError) return sessionEnded(authError) ? "signed_out" : "unavailable";
    if (!auth?.claims?.sub) return "signed_out";
    const { data, error } = await client.rpc("my_recovery_today");
    const answer = recoveryTodaySchema.safeParse(data);
    return error || !answer.success ? "unavailable" : answer.data.state;
  } catch {
    return "unavailable";
  }
}
