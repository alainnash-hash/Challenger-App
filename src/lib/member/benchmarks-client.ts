import { z } from "zod";
import { exercisesReplySchema, exerciseSchema, type Better, type Exercise, type RetestInfo, type Unit } from "@/lib/domain/benchmark-view";

// The browser's side of /api/benchmarks (Steve's claude/benchmarks). Every call
// answers with a plain result instead of throwing, so a screen can say what
// happened. The components take this as a prop so tests (and the stand-in used
// before the routes landed) can swap it.
export type Failure = { ok: false; error: string };
// sideQuest: this entry beat the week-1 time (the week-6 retest) and what it paid, from the server.
export type Recorded = { entryId: string; pb: boolean; challenge: "done" | "already" | null; sideQuest: { points: number } | null };

export type BenchmarksApi = {
  list(): Promise<{ ok: true; exercises: Exercise[]; retest: RetestInfo } | Failure>;
  record(input: { exerciseId: string; value: number; reps: number | null }): Promise<({ ok: true } & Recorded) | Failure>;
  addExercise(input: { name: string; unit: Unit; better: Better }): Promise<{ ok: true; exercise: Exercise } | Failure>;
  share(entryId: string): Promise<{ ok: true } | Failure>;
  remove(entryId: string): Promise<{ ok: true } | Failure>;
};

const recordedSchema = z.object({
  result: z.literal("recorded"),
  entry: z.object({ id: z.string().min(1) }),
  pb: z.boolean(),
  challenge: z.enum(["done", "already"]).nullable(),
  sideQuest: z.object({ result: z.literal("done"), points: z.number().int().nonnegative() }).nullable(),
});

async function call(path: string, init?: RequestInit): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetch(path, { ...init, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch {
    // Offline, or the server didn't answer: say so, change nothing.
    return null;
  }
}

const failure = (reply: { status: number; body: unknown } | null): Failure => {
  const error = (reply?.body as { error?: unknown } | null)?.error;
  return { ok: false, error: reply === null ? "unavailable" : reply.status === 401 ? "signed_out" : typeof error === "string" ? error : "unavailable" };
};
const post = (path: string, body: unknown) => call(path, { method: "POST", body: JSON.stringify(body) });

export const benchmarksApi: BenchmarksApi = {
  async list() {
    const reply = await call("/api/benchmarks", { cache: "no-store" });
    const parsed = reply?.status === 200 ? exercisesReplySchema.safeParse(reply.body) : null;
    return parsed?.success ? { ok: true, exercises: parsed.data.exercises, retest: parsed.data.retest } : failure(reply);
  },
  async record({ exerciseId, value, reps }) {
    const reply = await post("/api/benchmarks/record", { exerciseId, value, ...(reps === null ? {} : { reps }) });
    const parsed = reply?.status === 200 ? recordedSchema.safeParse(reply.body) : null;
    return parsed?.success ? { ok: true, entryId: parsed.data.entry.id, pb: parsed.data.pb, challenge: parsed.data.challenge, sideQuest: parsed.data.sideQuest ? { points: parsed.data.sideQuest.points } : null } : failure(reply);
  },
  async addExercise(input) {
    const reply = await post("/api/benchmarks/exercise", input);
    const parsed = reply?.status === 200 ? z.object({ result: z.literal("added"), exercise: exerciseSchema.partial({ first: true, latest: true, best: true, entries: true }) }).safeParse(reply.body) : null;
    if (!parsed?.success) return failure(reply);
    const { exercise } = parsed.data;
    return { ok: true, exercise: { ...exercise, first: exercise.first ?? null, latest: exercise.latest ?? null, best: exercise.best ?? null, entries: exercise.entries ?? [] } };
  },
  async share(entryId) {
    const reply = await post("/api/benchmarks/share", { entryId });
    return reply?.status === 200 && (reply.body as { result?: unknown } | null)?.result === "shared" ? { ok: true } : failure(reply);
  },
  async remove(entryId) {
    const reply = await call(`/api/benchmarks/entry/${encodeURIComponent(entryId)}`, { method: "DELETE" });
    return reply?.status === 200 && (reply.body as { result?: unknown } | null)?.result === "deleted" ? { ok: true } : failure(reply);
  },
};

// What a failure says to the member.
export function failureText(error: string, what: "load" | "save" | "add" | "share" | "delete") {
  switch (error) {
    case "signed_out": return "You’ve been signed out. Please sign in again.";
    case "not_linked": return "Link your gym membership first, then your benchmarks will work.";
    case "not_current": return "Your membership isn’t current, so benchmarks are paused. Please see reception.";
    case "limited": return "That’s a lot at once. Give it a minute and try again.";
    case "limit": return "You’ve added the most you can (20). Delete one to add another.";
    case "duplicate": return "You already have one with that name.";
    case "already": return "That one is already on Community.";
    case "not_an_improvement": return "Only a number that beats your earlier ones can be shared.";
    case "not_found": return "We couldn’t find that. Pull down to refresh and try again.";
    case "invalid": return "That number didn’t look right. Please check it and try again.";
    default: return what === "load" ? "We couldn’t load your benchmarks. Please try again." : `We couldn’t ${what === "save" ? "save that" : what === "add" ? "add that" : what === "share" ? "share that" : "delete that"}. Please try again.`;
  }
}
