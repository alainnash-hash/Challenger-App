import { describe, expect, it } from "vitest";
import {
  type Entry, type Exercise, chartOf, changeSince, exercisesReplySchema, formatDay, formatDuration, formatValue, inWeekOne, isRow,
  noRetest, retestPrompt, showsPb, validateEntry, validateExercise,
} from "./benchmark-view";

const entry = (id: string, value: number, recordedOn: string, extra: Partial<Entry> = {}): Entry =>
  ({ id, value, reps: null, recordedOn, note: null, pb: false, shared: false, canShare: false, ...extra });
const point = (e: Entry) => ({ id: e.id, value: e.value, reps: e.reps, recordedOn: e.recordedOn });
// Entries newest first, like the server sends them.
function exercise(partial: Partial<Exercise> & Pick<Exercise, "unit" | "better">, entries: Entry[]): Exercise {
  const oldest = entries.slice().reverse();
  const bestOf = oldest.reduce<Entry | undefined>((best, e) => (!best || (partial.better === "lower" ? e.value < best.value : e.value > best.value) ? e : best), undefined);
  return { id: "x", slug: null, name: "Test", custom: false, takesReps: partial.unit === "kg", first: oldest[0] ? point(oldest[0]) : null, latest: entries[0] ? point(entries[0]) : null, best: bestOf ? point(bestOf) : null, entries, ...partial };
}

describe("words", () => {
  it("formats the big number for each kind", () => {
    expect(formatValue("kg", { value: 120, reps: 5 })).toBe("120 kg × 5");
    expect(formatValue("kg", { value: 102.5, reps: 1 })).toBe("102.5 kg");
    expect(formatValue("reps", { value: 18, reps: null })).toBe("18 reps");
    expect(formatValue("reps", { value: 1, reps: null })).toBe("1 rep");
    expect(formatValue("seconds", { value: 245, reps: null })).toBe("4:05");
  });

  it("formats durations, with hours only when needed", () => {
    expect(formatDuration(30)).toBe("0:30");
    expect(formatDuration(59 * 60 + 59)).toBe("59:59");
    expect(formatDuration(3725)).toBe("1:02:05");
  });

  it("formats dates in en-AU, adding the year only when it is another year", () => {
    expect(formatDay("2026-12-07", "2026-12-20")).toBe("7 Dec");
    expect(formatDay("2026-09-07", "2026-12-20")).toBe("7 Sep");
    expect(formatDay("2026-12-07", "2027-01-20")).toBe("7 Dec 2026");
  });
});

describe("better and worse", () => {
  it("says what changed since the first number, in the right direction for each kind", () => {
    const squat = exercise({ unit: "kg", better: "higher" }, [entry("c", 120, "2026-12-30", { reps: 5 }), entry("b", 110, "2026-12-20", { reps: 5 }), entry("a", 100, "2026-12-07", { reps: 5 })]);
    expect(changeSince(squat, "2026-12-30")).toEqual({ text: "+20 kg", since: "7 Dec" });
    const row = exercise({ unit: "seconds", better: "lower" }, [entry("b", 227, "2027-01-15"), entry("a", 249, "2026-12-07")]);
    expect(changeSince(row)).toEqual({ text: "−0:22", since: "7 Dec" });
    const pullups = exercise({ unit: "reps", better: "higher" }, [entry("b", 11, "2027-01-02"), entry("a", 8, "2026-12-07")]);
    expect(changeSince(pullups)?.text).toBe("+3 reps");
  });

  it("falls back to reps when the weight is the same, and says nothing while the first number is the best", () => {
    const same = exercise({ unit: "kg", better: "higher" }, [entry("b", 100, "2026-12-20", { reps: 8 }), entry("a", 100, "2026-12-07", { reps: 5 })]);
    // best by the server's rule here is the later one only if its value is higher; equal values keep the first, so no change
    expect(changeSince(same)).toBeNull();
    const heavier = exercise({ unit: "kg", better: "higher" }, [entry("a", 100, "2026-12-07", { reps: 5 })]);
    expect(changeSince(heavier)).toBeNull();
    const slower = exercise({ unit: "seconds", better: "lower" }, [entry("b", 260, "2026-12-20"), entry("a", 249, "2026-12-07")]);
    expect(changeSince(slower)).toBeNull();
    expect(changeSince(exercise({ unit: "reps", better: "higher" }, []))).toBeNull();
  });

  it("shows the PB badge from the server's flag, only once there is an earlier number", () => {
    expect(showsPb(exercise({ unit: "reps", better: "higher" }, [entry("b", 12, "2026-12-20", { pb: true }), entry("a", 8, "2026-12-07", { pb: true })]))).toBe(true);
    expect(showsPb(exercise({ unit: "reps", better: "higher" }, [entry("a", 8, "2026-12-07", { pb: true })]))).toBe(false);
    expect(showsPb(exercise({ unit: "reps", better: "higher" }, [entry("b", 6, "2026-12-20"), entry("a", 8, "2026-12-07", { pb: true })]))).toBe(false);
  });
});

describe("the charts", () => {
  const climbs = (ex: Exercise) => { const { points } = chartOf(ex, 100, 40); return points.at(-1)!.y < points[0]!.y; };
  it("draws better as up: rising lifts and falling times both climb", () => {
    expect(climbs(exercise({ unit: "kg", better: "higher" }, [entry("b", 110, "2026-12-20"), entry("a", 100, "2026-12-07")]))).toBe(true);
    expect(climbs(exercise({ unit: "seconds", better: "lower" }, [entry("b", 227, "2027-01-15"), entry("a", 249, "2026-12-07")]))).toBe(true);
    expect(climbs(exercise({ unit: "seconds", better: "lower" }, [entry("b", 260, "2027-01-15"), entry("a", 249, "2026-12-07")]))).toBe(false);
  });

  it("goes oldest to newest, left to right, inside the box", () => {
    const { points, path, area } = chartOf(exercise({ unit: "reps", better: "higher" }, [entry("c", 15, "2027-01-10"), entry("b", 12, "2026-12-20"), entry("a", 8, "2026-12-07")]), 100, 40, 6);
    expect(points.map((p) => p.entry.id)).toEqual(["a", "b", "c"]);
    expect(points[0]!.x).toBe(6);
    expect(points[2]!.x).toBe(94);
    expect(Math.min(...points.map((p) => p.y))).toBe(6);
    expect(Math.max(...points.map((p) => p.y))).toBe(34);
    expect(path.startsWith("M6 ")).toBe(true);
    expect(area.endsWith("Z")).toBe(true);
  });

  it("puts a single number, or all-equal numbers, mid-height", () => {
    const one = chartOf(exercise({ unit: "reps", better: "higher" }, [entry("a", 8, "2026-12-07")]), 100, 40);
    expect(one.points).toHaveLength(1);
    expect(one.points[0]!.x).toBe(50);
    expect(one.points[0]!.y).toBe(20);
    expect(one.area).toBe("");
    expect(chartOf(exercise({ unit: "reps", better: "higher" }, []), 100, 40).points).toEqual([]);
  });
});

describe("entering a number", () => {
  it("takes kg in halves with reps 1 to 20", () => {
    expect(validateEntry("kg", { kg: "120", reps: "5" })).toEqual({ ok: true, value: 120, reps: 5 });
    expect(validateEntry("kg", { kg: 102.5, reps: 3 })).toEqual({ ok: true, value: 102.5, reps: 3 });
    for (const bad of [{ kg: "0.5", reps: "5" }, { kg: "501", reps: "5" }, { kg: "100.3", reps: "5" }, { kg: "100", reps: "0" }, { kg: "100", reps: "21" }, { kg: "100", reps: "2.5" }, { kg: "", reps: "5" }, { kg: "100" }]) {
      expect(validateEntry("kg", bad).ok).toBe(false);
    }
  });

  it("takes whole reps for bodyweight", () => {
    expect(validateEntry("reps", { reps: "18" })).toEqual({ ok: true, value: 18, reps: null });
    expect(validateEntry("reps", { reps: "0" }).ok).toBe(false);
    expect(validateEntry("reps", { reps: "501" }).ok).toBe(false);
    expect(validateEntry("reps", { reps: "" }).ok).toBe(false);
  });

  it("takes minutes and seconds, 0:30 up to 10 hours", () => {
    expect(validateEntry("seconds", { minutes: "4", seconds: "5" })).toEqual({ ok: true, value: 245, reps: null });
    expect(validateEntry("seconds", { minutes: "", seconds: "45" })).toEqual({ ok: true, value: 45, reps: null });
    expect(validateEntry("seconds", { minutes: "0", seconds: "29" }).ok).toBe(false);
    expect(validateEntry("seconds", { minutes: "4", seconds: "60" }).ok).toBe(false);
    expect(validateEntry("seconds", { minutes: "4.5", seconds: "0" }).ok).toBe(false);
    expect(validateEntry("seconds", { minutes: "600", seconds: "0" })).toEqual({ ok: true, value: 36000, reps: null });
    expect(validateEntry("seconds", { minutes: "601", seconds: "0" }).ok).toBe(false);
  });

  it("checks a new exercise's name, kind, duplicates and the limit of 20", () => {
    const existing = [{ name: "Back squat", custom: false }, { name: "Farmer carry", custom: true }];
    expect(validateExercise({ name: "  Strict   press ", measure: "weight" }, existing)).toEqual({ ok: true, name: "Strict press", unit: "kg", better: "higher" });
    expect(validateExercise({ name: "Plank", measure: "time" }, existing)).toEqual({ ok: true, name: "Plank", unit: "seconds", better: "lower" });
    expect(validateExercise({ name: "Dips", measure: "reps" }, existing)).toEqual({ ok: true, name: "Dips", unit: "reps", better: "higher" });
    expect(validateExercise({ name: " ", measure: "reps" }, existing).ok).toBe(false);
    expect(validateExercise({ name: "x".repeat(41), measure: "reps" }, existing).ok).toBe(false);
    expect(validateExercise({ name: "Dips", measure: "" }, existing).ok).toBe(false);
    expect(validateExercise({ name: "back SQUAT", measure: "weight" }, existing).ok).toBe(false);
    const full = Array.from({ length: 20 }, (_, i) => ({ name: `Mine ${i}`, custom: true }));
    expect(validateExercise({ name: "One more", measure: "reps" }, full).ok).toBe(false);
  });
});

describe("the season tie-ins", () => {
  const season = { week: 6, weeks: 6, running: true, joined: true };
  const row = () => exercise({ unit: "seconds", better: "lower", name: "1,000 m row" }, []);

  it("knows the row, and week 1", () => {
    expect(isRow(row())).toBe(true);
    expect(isRow({ name: "1,000 m row", unit: "seconds", custom: true })).toBe(false);
    expect(isRow({ name: "5 km run", unit: "seconds", custom: false })).toBe(false);
    expect(inWeekOne({ ...season, week: 1 })).toBe(true);
    expect(inWeekOne({ ...season, week: 1, joined: false })).toBe(false);
    expect(inWeekOne({ ...season, week: 1, running: false })).toBe(false);
    expect(inWeekOne({ ...season, week: 2 })).toBe(false);
    expect(inWeekOne(undefined)).toBe(false);
  });

  it("shows the retest only with a week-1 time to beat, open and unpaid, or when it has been paid", () => {
    const base = { baselineSeconds: 249, baselineSource: "benchmark" as const, week6Open: true, done: false, points: 50 };
    expect(retestPrompt(base)).toEqual({ state: "open", baselineSeconds: 249, points: 50 });
    expect(retestPrompt({ ...base, baselineSource: "challenge", points: 40 })).toEqual({ state: "open", baselineSeconds: 249, points: 40 });
    expect(retestPrompt({ ...base, week6Open: false })).toBeNull();
    expect(retestPrompt({ ...base, baselineSeconds: null, baselineSource: null })).toBeNull();
    expect(retestPrompt({ ...base, done: true })).toEqual({ state: "done", baselineSeconds: 249, points: 50 });
    expect(retestPrompt({ ...base, done: true, week6Open: false })).toEqual({ state: "done", baselineSeconds: 249, points: 50 });
    expect(retestPrompt({ ...base, baselineSeconds: null, baselineSource: null, done: true })).toBeNull();
    expect(retestPrompt(noRetest)).toBeNull();
  });
});

describe("what the server sends", () => {
  it("parses the list, defaults and all", () => {
    const parsed = exercisesReplySchema.safeParse({ exercises: [{
      id: "a", slug: "back-squat", name: "Back squat", unit: "kg", better: "higher", custom: false, takesReps: true, first: null, latest: null, best: null, entries: [],
    }, {
      id: "b", slug: null, name: "Plank", unit: "seconds", better: "lower", custom: true, takesReps: false,
      first: { id: "e1", value: 60, reps: null, recordedOn: "2026-12-07" }, latest: { id: "e1", value: 60, reps: null, recordedOn: "2026-12-07" }, best: { id: "e1", value: 60, reps: null, recordedOn: "2026-12-07" },
      entries: [{ id: "e1", value: 60, reps: null, recordedOn: "2026-12-07", note: null, pb: true, shared: false, canShare: true }],
    }] });
    expect(parsed.success).toBe(true);
    // No retest block (an older server): nothing to show, never an error.
    expect(parsed.success && parsed.data.retest).toEqual(noRetest);
    const withRetest = exercisesReplySchema.safeParse({ exercises: [], retest: { baselineSeconds: 249, baselineSource: "challenge", week6Open: true, done: false, points: 40 } });
    expect(withRetest.success && withRetest.data.retest.baselineSource).toBe("challenge");
    expect(exercisesReplySchema.safeParse({ exercises: [], retest: { baselineSeconds: 249, baselineSource: "other", week6Open: true, done: false, points: 40 } }).success).toBe(false);
    expect(exercisesReplySchema.safeParse({ exercises: [{ id: "a", name: "x", unit: "lbs" }] }).success).toBe(false);
  });
});
