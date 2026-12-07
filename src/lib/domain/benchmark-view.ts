import { z } from "zod";

// Benchmarks as the member sees them (Nash, 7 Dec): numbers set for a few common
// lifts and tests, to beat later. Private unless the member taps Share. This file
// is display logic only (words, which way is better, the little charts, the
// season tie-ins); the server owns what a PB is and sends `pb` on every entry.
// The shapes below are Steve's GET /api/benchmarks (claude/benchmarks).
export type Unit = "kg" | "reps" | "seconds";
export type Better = "higher" | "lower";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const point = z.object({ id: z.string().min(1).max(64), value: z.number().positive().finite(), reps: z.number().int().positive().nullable(), recordedOn: date });
export const entrySchema = z.object({
  id: z.string().min(1).max(64),
  value: z.number().positive().finite(),
  reps: z.number().int().positive().nullable(),
  recordedOn: date,
  note: z.string().max(200).nullable().default(null),
  pb: z.boolean(),
  shared: z.boolean(),
  canShare: z.boolean(),
});
export const exerciseSchema = z.object({
  id: z.string().min(1).max(64),
  slug: z.string().max(64).nullable(),
  name: z.string().trim().min(1).max(60),
  unit: z.enum(["kg", "reps", "seconds"]),
  better: z.enum(["higher", "lower"]),
  custom: z.boolean(),
  takesReps: z.boolean(),
  first: point.nullable(),
  latest: point.nullable(),
  best: point.nullable(),
  // Newest first, up to 50.
  entries: z.array(entrySchema).max(50),
});
// The week-6 retest ("Beat Your Benchmark"), worked out by the server: the member's week-1 row time (from a
// benchmark entry or the old time form, whichever is faster), whether beating it would pay right now, whether
// it has paid, and what it pays. Always sent; the fallback is "nothing to show".
export const retestSchema = z.object({
  baselineSeconds: z.number().positive().nullable(),
  baselineSource: z.enum(["benchmark", "challenge"]).nullable(),
  week6Open: z.boolean(),
  done: z.boolean(),
  points: z.number().int().nonnegative(),
});
export type RetestInfo = z.infer<typeof retestSchema>;
export const noRetest: RetestInfo = { baselineSeconds: null, baselineSource: null, week6Open: false, done: false, points: 50 };
export const exercisesReplySchema = z.object({ exercises: z.array(exerciseSchema).max(100), retest: retestSchema.default(noRetest) });

export type Entry = z.infer<typeof entrySchema>;
export type Exercise = z.infer<typeof exerciseSchema>;
export type Point = z.infer<typeof point>;
type Value = { value: number; reps: number | null };

// What the member picks when adding their own: time is the only one where less is better.
export type Measure = "weight" | "reps" | "time";
export const measures: Record<Measure, { label: string; blurb: string; unit: Unit; better: Better }> = {
  weight: { label: "Weight", blurb: "kg and reps", unit: "kg", better: "higher" },
  reps: { label: "Reps", blurb: "most in one go", unit: "reps", better: "higher" },
  time: { label: "Time", blurb: "lower is better", unit: "seconds", better: "lower" },
};

export const ROW_NAME = "1,000 m row";
export const isRow = (exercise: Pick<Exercise, "name" | "unit" | "custom">) =>
  !exercise.custom && exercise.unit === "seconds" && exercise.name.trim().toLowerCase() === ROW_NAME;

// Oldest first, for charts and the week-1 look-up.
export const oldestFirst = (entries: readonly Entry[]) => entries.slice().reverse();

// The PB badge: the number on the card is a personal best that beat an earlier one.
export const showsPb = (exercise: Pick<Exercise, "entries">) => exercise.entries.length >= 2 && exercise.entries[0]!.pb;

// ---- Words ----
const MINUS = "−";
const numbers = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 1 });

export const formatKg = (kg: number) => `${numbers.format(kg)} kg`;
export const formatReps = (reps: number) => `${numbers.format(reps)} ${reps === 1 ? "rep" : "reps"}`;

// 245 -> 4:05, 3725 -> 1:02:05
export function formatDuration(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

// The big number: "120 kg × 5", "4:05", "18 reps".
export function formatValue(unit: Unit, entry: Value) {
  if (unit === "seconds") return formatDuration(entry.value);
  if (unit === "reps") return formatReps(entry.value);
  return entry.reps && entry.reps > 1 ? `${formatKg(entry.value)} × ${entry.reps}` : formatKg(entry.value);
}

const shortDay = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
// "7 Dec", or "7 Dec 2026" when it isn't this year.
export function formatDay(recordedOn: string, today?: string) {
  const day = new Date(`${recordedOn}T00:00:00Z`);
  const text = (!today || today.slice(0, 4) === recordedOn.slice(0, 4) ? shortDay : longDay).format(day);
  return text.replace(/\bSept\b/, "Sep");
}

// First against best: "+10 kg since 7 Dec", "−0:22 since 7 Dec", "+3 reps since 7 Dec".
// Null while there is nothing to compare, or the first number is still the best.
export function changeSince(exercise: Pick<Exercise, "unit" | "first" | "best">, today?: string): { text: string; since: string } | null {
  const { first, best, unit } = exercise;
  if (!first || !best || first.id === best.id) return null;
  let text: string;
  if (unit === "seconds") text = `${MINUS}${formatDuration(first.value - best.value)}`;
  else if (unit === "reps") text = `+${formatReps(best.value - first.value)}`;
  else if (best.value !== first.value) text = `+${formatKg(best.value - first.value)}`;
  else text = `+${formatReps((best.reps ?? 1) - (first.reps ?? 1))}`;
  return { text, since: formatDay(first.recordedOn, today) };
}

// ---- Entering a number (the server holds the same limits; these save a round trip) ----
export const limits = {
  kg: { min: 1, max: 500, step: 2.5 },
  liftReps: { min: 1, max: 20 },
  reps: { min: 1, max: 500 },
  seconds: { min: 30, max: 36000 },
  name: { min: 1, max: 40 },
  custom: 20,
} as const;

export type EntryInput = { kg?: string | number; reps?: string | number; minutes?: string | number; seconds?: string | number };
export type EntryResult = { ok: true; value: number; reps: number | null } | { ok: false; message: string };

const whole = (raw: string | number | undefined) => {
  if (raw === undefined || String(raw).trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : Number.NaN;
};

export function validateEntry(unit: Unit, input: EntryInput): EntryResult {
  if (unit === "seconds") {
    const minutes = whole(input.minutes) ?? 0;
    const seconds = whole(input.seconds) ?? 0;
    if (Number.isNaN(minutes) || Number.isNaN(seconds) || minutes < 0 || seconds < 0 || seconds > 59) return { ok: false, message: "Enter whole minutes and seconds (seconds 0 to 59)." };
    const total = minutes * 60 + seconds;
    if (total < limits.seconds.min || total > limits.seconds.max) return { ok: false, message: "That time looks off. It needs to be between 0:30 and 10:00:00." };
    return { ok: true, value: total, reps: null };
  }
  const reps = whole(input.reps);
  if (unit === "reps") {
    if (reps === null || Number.isNaN(reps) || reps < limits.reps.min || reps > limits.reps.max) return { ok: false, message: `Enter your reps, ${limits.reps.min} to ${limits.reps.max}.` };
    return { ok: true, value: reps, reps: null };
  }
  const kg = input.kg === undefined || String(input.kg).trim() === "" ? Number.NaN : Number(input.kg);
  if (!Number.isFinite(kg) || kg < limits.kg.min || kg > limits.kg.max || Math.round(kg * 2) !== kg * 2) return { ok: false, message: `Enter the weight in kg, ${limits.kg.min} to ${limits.kg.max} (halves are fine).` };
  if (reps === null || Number.isNaN(reps) || reps < limits.liftReps.min || reps > limits.liftReps.max) return { ok: false, message: `Enter how many reps you did, ${limits.liftReps.min} to ${limits.liftReps.max}.` };
  return { ok: true, value: kg, reps };
}

export type ExerciseResult = { ok: true; name: string; unit: Unit; better: Better } | { ok: false; message: string };

export function validateExercise(input: { name: string; measure: Measure | "" }, existing: readonly Pick<Exercise, "name" | "custom">[]): ExerciseResult {
  const name = input.name.replace(/\s+/g, " ").trim();
  if (name.length < limits.name.min) return { ok: false, message: "Give it a name." };
  if (name.length > limits.name.max) return { ok: false, message: `Keep the name to ${limits.name.max} characters.` };
  if (!input.measure) return { ok: false, message: "Choose how it is measured." };
  if (existing.some((item) => item.name.trim().toLowerCase() === name.toLowerCase())) return { ok: false, message: "You already have one with that name." };
  if (existing.filter((item) => item.custom).length >= limits.custom) return { ok: false, message: `You can add up to ${limits.custom} of your own.` };
  const { unit, better } = measures[input.measure];
  return { ok: true, name, unit, better };
}

export const timeParts = (seconds: number) => ({ minutes: Math.floor(seconds / 60), seconds: seconds % 60 });

// ---- The charts ----
export type ChartPoint = { x: number; y: number; entry: Entry };
export type Chart = { points: ChartPoint[]; path: string; area: string; flat: boolean };

// Entries oldest to newest, spaced evenly. Better is always UP, so a time chart
// is drawn upside down: a falling time climbs. One number sits mid-height.
export function chartOf(exercise: Pick<Exercise, "better" | "entries">, width: number, height: number, pad = 6): Chart {
  const sorted = oldestFirst(exercise.entries);
  if (sorted.length === 0) return { points: [], path: "", area: "", flat: true };
  const values = sorted.map((entry) => entry.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const flat = high === low;
  const inner = height - pad * 2;
  const up = (value: number) => (flat ? 0.5 : exercise.better === "lower" ? 1 - (value - low) / (high - low) : (value - low) / (high - low));
  const points = sorted.map((entry, index) => ({
    x: sorted.length === 1 ? width / 2 : pad + (index / (sorted.length - 1)) * (width - pad * 2),
    y: pad + (1 - up(entry.value)) * inner,
    entry,
  }));
  const round = (n: number) => Math.round(n * 10) / 10;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${round(p.x)} ${round(p.y)}`).join(" ");
  const area = points.length > 1 ? `${path} L${round(points.at(-1)!.x)} ${height} L${round(points[0]!.x)} ${height} Z` : "";
  return { points, path, area, flat };
}

// ---- The season tie-ins ----
export type SeasonBits = { week: number; weeks: number; running: boolean; joined: boolean };

// What the retest card says, or null when there is nothing to say: a week-1 time to beat and the retest open
// and unpaid ("open"), or already beaten and paid ("done").
export type RetestPrompt = { state: "open" | "done"; baselineSeconds: number; points: number };
export function retestPrompt(retest: RetestInfo): RetestPrompt | null {
  if (retest.baselineSeconds === null) return null;
  if (retest.done) return { state: "done", baselineSeconds: retest.baselineSeconds, points: retest.points };
  return retest.week6Open ? { state: "open", baselineSeconds: retest.baselineSeconds, points: retest.points } : null;
}

// Week 1 of the running season: a row time logged now also does the Summer Benchmark challenge.
export const inWeekOne = (season: SeasonBits | undefined) => !!season && season.running && season.joined && season.week === 1;
