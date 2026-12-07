import "server-only";

import type { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse, readAuthJson } from "@/lib/auth/http";
import { addBenchmarkExerciseSchema, benchmarkListSchema, benchmarkSideQuestSchema, recordBenchmarkSchema, shareBenchmarkSchema } from "@/lib/domain/benchmarks";
import { isSameOriginPost } from "@/lib/domain/auth";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// Member Benchmarks routes (migration 20261208030000). Every route is the signed-in member's own: a
// same-origin check on writes, the member's own session for the database (never the server key), the
// member rate limit, then one database function that checks and does it. Success is {result: ...},
// failure {error: ...} with the status.
//   401 signed_out   403 forbidden (another site) | not_linked | not_current   400 invalid (+ field)
//   404 not_found    409 limit | duplicate | already | not_an_improvement   429 limited   503 unavailable
//
// PRIVACY: benchmarks are never a security signal, so unlike the claim routes nothing here is written to
// the security events: no refusal, limit or failure of a benchmark is reported anywhere.
const json = (body: unknown, status: number) => privateAuthResponse(Response.json(body, { status }));
const unavailable = () => json({ error: "unavailable" }, 503);

type Client = Awaited<ReturnType<typeof createClient>>;
type Context = { client: Client; userId: string };

async function signedIn(request: Request, write: boolean): Promise<Context | Response> {
  if (write) {
    let siteUrl: string | undefined;
    try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
    if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) return json({ error: "forbidden" }, 403);
  }
  const client = await createClient();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return json({ error: "signed_out" }, 401);
  // Reading the list is generous (a page loads it); writing is the usual 30 a minute.
  const limit = await takeRateLimit(write ? "member-action" : "member-benchmarks", data.user.id, write ? 30 : 120, 60);
  if (limit !== "ok") return limit === "limited" ? json({ error: "limited" }, 429) : unavailable();
  return { client, userId: data.user.id };
}

async function bodyOf<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S> | Response> {
  let body: unknown;
  try { body = await readAuthJson(request); } catch { return json({ error: "invalid" }, 400); }
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  const first = parsed.error.issues[0];
  return json({ error: "invalid", field: String(first?.path[0] ?? "body") }, 400);
}

// The shape every function answers: an object with a text "result".
function answerOf(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data) && typeof (data as { result?: unknown }).result === "string" ? data as Record<string, unknown> : null;
}
// Answers the functions share for a member who cannot do this.
function commonFailure(result: unknown): Response | null {
  if (result === "not_linked") return json({ error: "not_linked" }, 403);
  if (result === "not_current") return json({ error: "not_current" }, 403);
  if (result === "limited") return json({ error: "limited" }, 429);
  return null;
}

// GET /api/benchmarks: the member's exercises with their entries.
export async function getBenchmarks(request: Request): Promise<Response> {
  try {
    const context = await signedIn(request, false);
    if (context instanceof Response) return context;
    const { data, error } = await context.client.rpc("benchmark_list");
    const answer = answerOf(data);
    if (error || !answer) return unavailable();
    if (answer.result !== "ok") return commonFailure(answer.result) ?? unavailable();
    const parsed = benchmarkListSchema.safeParse({ exercises: answer.exercises, retest: answer.retest });
    return parsed.success ? json(parsed.data, 200) : unavailable();
  } catch {
    return unavailable();
  }
}

// POST /api/benchmarks/record {exerciseId, value, reps?, note?}
//   200 {result: "recorded", entry: {id, value, reps, recordedOn, note}, pb, challenge: "done"|"already"|null,
//        sideQuest: {result: "done", points} | null}   (points come from the server)
export async function recordBenchmark(request: Request): Promise<Response> {
  try {
    const context = await signedIn(request, true);
    if (context instanceof Response) return context;
    const body = await bodyOf(request, recordBenchmarkSchema);
    if (body instanceof Response) return body;
    const { data, error } = await context.client.rpc("benchmark_record", {
      p_exercise: body.exerciseId, p_value: body.value, p_reps: (body.reps ?? null) as number, p_note: (body.note || null) as string,
    });
    const answer = answerOf(data);
    if (error || !answer) return unavailable();
    switch (answer.result) {
      case "recorded": {
        const sideQuest = benchmarkSideQuestSchema.safeParse(answer.sideQuest);
        return json({
          result: "recorded", entry: answer.entry, pb: answer.pb === true,
          challenge: answer.challenge === "done" || answer.challenge === "already" ? answer.challenge : null,
          sideQuest: sideQuest.success ? sideQuest.data : null,
        }, 200);
      }
      case "invalid": return json({ error: "invalid", field: typeof answer.field === "string" ? answer.field : "value" }, 400);
      case "not_found": return json({ error: "not_found" }, 404);
      default: return commonFailure(answer.result) ?? unavailable();
    }
  } catch {
    return unavailable();
  }
}

// POST /api/benchmarks/exercise {name, unit, better}   200 {result: "added", exercise}
export async function addBenchmarkExercise(request: Request): Promise<Response> {
  try {
    const context = await signedIn(request, true);
    if (context instanceof Response) return context;
    const body = await bodyOf(request, addBenchmarkExerciseSchema);
    if (body instanceof Response) return body;
    const { data, error } = await context.client.rpc("benchmark_add_exercise", { p_name: body.name, p_unit: body.unit, p_better: body.better });
    const answer = answerOf(data);
    if (error || !answer) return unavailable();
    switch (answer.result) {
      case "added": {
        const exercise = answer.exercise as { id?: string; name?: string; unit?: string; better?: string } | undefined;
        return json({ result: "added", exercise: { id: exercise?.id, slug: null, name: exercise?.name, unit: exercise?.unit, better: exercise?.better, custom: true, takesReps: exercise?.unit === "kg" } }, 200);
      }
      case "invalid": return json({ error: "invalid" }, 400);
      case "limit": return json({ error: "limit" }, 409);
      case "duplicate": return json({ error: "duplicate" }, 409);
      default: return commonFailure(answer.result) ?? unavailable();
    }
  } catch {
    return unavailable();
  }
}

// POST /api/benchmarks/share {entryId}   200 {result: "shared", postId}: a Community post, only on the member's tap
export async function shareBenchmark(request: Request): Promise<Response> {
  try {
    const context = await signedIn(request, true);
    if (context instanceof Response) return context;
    const body = await bodyOf(request, shareBenchmarkSchema);
    if (body instanceof Response) return body;
    const { data, error } = await context.client.rpc("benchmark_share", { p_entry: body.entryId });
    const answer = answerOf(data);
    if (error || !answer) return unavailable();
    switch (answer.result) {
      case "shared": return typeof answer.id === "string" ? json({ result: "shared", postId: answer.id }, 200) : unavailable();
      case "already": return json({ error: "already" }, 409);
      case "not_an_improvement": return json({ error: "not_an_improvement" }, 409);
      case "not_found": return json({ error: "not_found" }, 404);
      default: return commonFailure(answer.result) ?? unavailable();
    }
  } catch {
    return unavailable();
  }
}

// DELETE /api/benchmarks/entry/<id>   200 {result: "deleted"}: the member's own entries only
export async function deleteBenchmarkEntry(request: Request, id: string): Promise<Response> {
  try {
    const context = await signedIn(request, true);
    if (context instanceof Response) return context;
    const entry = shareBenchmarkSchema.shape.entryId.safeParse(id);
    if (!entry.success) return json({ error: "not_found" }, 404);
    const { data, error } = await context.client.rpc("benchmark_delete_entry", { p_id: entry.data });
    const answer = answerOf(data);
    if (error || !answer) return unavailable();
    switch (answer.result) {
      case "deleted": return json({ result: "deleted" }, 200);
      case "not_found": return json({ error: "not_found" }, 404);
      default: return commonFailure(answer.result) ?? unavailable();
    }
  } catch {
    return unavailable();
  }
}
