import { describe, expect, it } from "vitest";
import {
  addBenchmarkExerciseSchema, benchmarkListSchema, benchmarkSideQuestSchema, formatBenchmark, recordBenchmarkSchema, shareBenchmarkSchema,
} from "./benchmarks";

const id = "5c1e7a42-8b3d-4f60-9a21-3d4e5f6a7b8c";
const retest = { baselineSeconds: 252, baselineSource: "benchmark", week6Open: true, done: false, points: 50 };
const point = { id, value: 100, reps: 5, recordedOn: "2026-12-07" };
const exercise = {
  id, slug: "back-squat", name: "Back squat", unit: "kg", better: "higher", custom: false, takesReps: true,
  first: point, latest: point, best: point,
  entries: [{ ...point, note: null, pb: false, shared: false, canShare: false }],
};

describe("benchmark list schema", () => {
  it("accepts the agreed shape, including a default with no entries yet", () => {
    expect(benchmarkListSchema.safeParse({ retest, exercises: [exercise] }).success).toBe(true);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, first: null, latest: null, best: null, entries: [] }] }).success).toBe(true);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, slug: null, custom: true }] }).success).toBe(true);
  });
  it("rejects a shape it was not told about: an extra key, a bad unit, a bad date, over 50 entries", () => {
    expect(benchmarkListSchema.safeParse({ retest, exercises: [], memberId: id }).success).toBe(false);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, memberId: id }] }).success).toBe(false);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, unit: "miles" }] }).success).toBe(false);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, first: { ...point, recordedOn: "7 Dec" } }] }).success).toBe(false);
    const entry = exercise.entries[0]!;
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, entries: Array.from({ length: 51 }, () => entry) }] }).success).toBe(false);
    expect(benchmarkListSchema.safeParse({ retest, exercises: [{ ...exercise, entries: [{ ...entry, memberId: id }] }] }).success).toBe(false);
  });
});

describe("retest block and side quest answer", () => {
  const list = (value: unknown) => benchmarkListSchema.safeParse({ exercises: [], retest: value }).success;
  it("accepts a baseline from either source, and the quiet no-season block", () => {
    expect(list(retest)).toBe(true);
    expect(list({ ...retest, baselineSource: "challenge" })).toBe(true);
    expect(list({ baselineSeconds: null, baselineSource: null, week6Open: false, done: false, points: 50 })).toBe(true);
  });
  it("is required, strict, and takes no guessed source or text points", () => {
    expect(benchmarkListSchema.safeParse({ exercises: [] }).success).toBe(false);
    expect(list(null)).toBe(false);
    expect(list({ ...retest, extra: 1 })).toBe(false);
    expect(list({ ...retest, baselineSource: "guess" })).toBe(false);
    expect(list({ ...retest, points: "50" })).toBe(false);
    expect(list({ ...retest, points: 12.5 })).toBe(false);
    expect(list({ ...retest, week6Open: "yes" })).toBe(false);
    expect(list({ baselineSeconds: 252, baselineSource: "benchmark", week6Open: true, done: false })).toBe(false);
  });
  it("the side quest answer is exactly {result: 'done', points}", () => {
    expect(benchmarkSideQuestSchema.safeParse({ result: "done", points: 50 }).success).toBe(true);
    for (const bad of ["done", null, { result: "done" }, { result: "no", points: 50 }, { result: "done", points: "50" }, { result: "done", points: 50, extra: 1 }]) {
      expect(benchmarkSideQuestSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("what a member may send", () => {
  it("record: trims the note, allows no reps, refuses a date or any other field (no backdating)", () => {
    expect(recordBenchmarkSchema.parse({ exerciseId: id, value: 110.5, reps: 3, note: "  ok  " })).toEqual({ exerciseId: id, value: 110.5, reps: 3, note: "ok" });
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 252 }).success).toBe(true);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, reps: null }).success).toBe(true);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, recordedOn: "2020-01-01" }).success).toBe(false);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, memberId: id }).success).toBe(false);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, reps: 1.5 }).success).toBe(false);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, note: "n".repeat(141) }).success).toBe(false);
    expect(recordBenchmarkSchema.safeParse({ exerciseId: id, value: 1, note: "n".repeat(140) }).success).toBe(true);
  });
  it("add exercise: a name of 1 to 40 characters, a known unit and direction", () => {
    expect(addBenchmarkExerciseSchema.parse({ name: "  Sled push ", unit: "kg", better: "higher" }).name).toBe("Sled push");
    for (const bad of [{ name: " ", unit: "kg", better: "higher" }, { name: "x".repeat(41), unit: "kg", better: "higher" }, { name: "a", unit: "lb", better: "higher" }, { name: "a", unit: "kg", better: "up" }, { name: "a", unit: "kg", better: "higher", slug: "a" }]) {
      expect(addBenchmarkExerciseSchema.safeParse(bad).success).toBe(false);
    }
  });
  it("share: only an entry id, nothing about the words", () => {
    expect(shareBenchmarkSchema.safeParse({ entryId: id }).success).toBe(true);
    expect(shareBenchmarkSchema.safeParse({ entryId: id, body: "New PB" }).success).toBe(false);
    expect(shareBenchmarkSchema.safeParse({ entryId: "1" }).success).toBe(false);
  });
});

describe("formatBenchmark (the same words the Community post uses)", () => {
  it("weights with and without reps, whole and half kilos", () => {
    expect(formatBenchmark("kg", 120, 5)).toBe("120 kg × 5");
    expect(formatBenchmark("kg", 102.5, 1)).toBe("102.5 kg × 1");
    expect(formatBenchmark("kg", 80, null)).toBe("80 kg");
  });
  it("reps", () => {
    expect(formatBenchmark("reps", 25, null)).toBe("25 reps");
    expect(formatBenchmark("reps", 25, 3)).toBe("25 reps");
  });
  it("times as minutes:seconds, hours only from one hour", () => {
    expect(formatBenchmark("seconds", 252, null)).toBe("4:12");
    expect(formatBenchmark("seconds", 62, null)).toBe("1:02");
    expect(formatBenchmark("seconds", 30, null)).toBe("0:30");
    expect(formatBenchmark("seconds", 3599, null)).toBe("59:59");
    expect(formatBenchmark("seconds", 3723, null)).toBe("1:02:03");
    expect(formatBenchmark("seconds", 36000, null)).toBe("10:00:00");
  });
});
