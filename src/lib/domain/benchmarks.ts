import { z } from "zod";

// Member Benchmarks (migration 20261208030000): the member's own numbers for a few
// workouts, with the date they set each one, so they can test again after the summer.
// PRIVATE to the member: these never go on the board, the dashboard or any signal. The
// only way a number becomes public is the member tapping Share on a personal best.
export const benchmarkUnits = ["kg", "reps", "seconds"] as const;
export type BenchmarkUnit = (typeof benchmarkUnits)[number];
export const benchmarkDirections = ["higher", "lower"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const point = z.object({ id: z.uuid(), value: z.number(), reps: z.number().int().nullable(), recordedOn: isoDate }).strict();

// What GET /api/benchmarks returns: every exercise the member can use (the seven defaults even
// when empty, then their own), each with its first, latest and best entry and the history
// (newest first, up to 50 entries).
export const benchmarkExerciseSchema = z.object({
  id: z.uuid(),
  slug: z.string().nullable(),
  name: z.string().min(1).max(40),
  unit: z.enum(benchmarkUnits),
  better: z.enum(benchmarkDirections),
  custom: z.boolean(),
  // True for kg exercises: each entry also takes the reps done at that weight (1 to 20).
  takesReps: z.boolean(),
  first: point.nullable(),
  latest: point.nullable(),
  best: point.nullable(),
  entries: z.array(z.object({
    id: z.uuid(),
    value: z.number(),
    reps: z.number().int().nullable(),
    recordedOn: isoDate,
    note: z.string().nullable(),
    // This entry beat every earlier one when it was set.
    pb: z.boolean(),
    shared: z.boolean(),
    // pb and not yet shared: the Share button.
    canShare: z.boolean(),
  }).strict()).max(50),
}).strict();
// The running season's Beat Your Benchmark (the 1,000 m row): the member's week-1 time (from a benchmark entry
// or the week-1 challenge form: the faster of the two, and which one it was), whether beating it would pay right
// now (week 6, joined, not on holiday), whether it already paid, and what it pays (from the server, never a
// constant in the app). No season running: nulls, false, and the points.
export const benchmarkRetestSchema = z.object({
  baselineSeconds: z.number().nullable(),
  baselineSource: z.enum(["benchmark", "challenge"]).nullable(),
  week6Open: z.boolean(),
  done: z.boolean(),
  points: z.number().int(),
}).strict();
export const benchmarkListSchema = z.object({ exercises: z.array(benchmarkExerciseSchema), retest: benchmarkRetestSchema }).strict();
export type BenchmarkRetest = z.infer<typeof benchmarkRetestSchema>;
// What POST /api/benchmarks/record says about the side quest when this entry paid it.
export const benchmarkSideQuestSchema = z.object({ result: z.literal("done"), points: z.number().int() }).strict();
export type BenchmarkExercise = z.infer<typeof benchmarkExerciseSchema>;
export type BenchmarkList = z.infer<typeof benchmarkListSchema>;

// What the member sends (the database checks the same rules again): value by unit, reps for kg only.
export const recordBenchmarkSchema = z.object({
  exerciseId: z.uuid(),
  value: z.number().finite(),
  reps: z.number().int().nullable().optional(),
  note: z.string().trim().max(140).optional(),
}).strict();
export const addBenchmarkExerciseSchema = z.object({
  name: z.string().trim().min(1).max(40),
  unit: z.enum(benchmarkUnits),
  better: z.enum(benchmarkDirections),
}).strict();
export const shareBenchmarkSchema = z.object({ entryId: z.uuid() }).strict();

// A value as the member would say it, the same words the Community post uses:
// "120 kg × 5", "25 reps", "4:12" or "1:02:03".
export function formatBenchmark(unit: BenchmarkUnit, value: number, reps: number | null): string {
  if (unit === "kg") return `${Number.isInteger(value) ? value : value.toFixed(1)} kg${reps ? ` × ${reps}` : ""}`;
  if (unit === "reps") return `${Math.trunc(value)} reps`;
  const total = Math.trunc(value);
  const seconds = String(total % 60).padStart(2, "0");
  return total >= 3600 ? `${Math.floor(total / 3600)}:${String(Math.floor((total % 3600) / 60)).padStart(2, "0")}:${seconds}` : `${Math.floor(total / 60)}:${seconds}`;
}
