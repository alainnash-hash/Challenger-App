// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { BenchmarksApi } from "@/lib/member/benchmarks-client";
import { noRetest, type Entry, type Exercise, type RetestInfo } from "@/lib/domain/benchmark-view";
import { BenchmarksSection } from "./benchmarks-section";
import { OpenRowButton } from "./open-benchmark";

afterEach(() => { cleanup(); document.documentElement.style.overflow = ""; });

const entry = (id: string, value: number, recordedOn: string, extra: Partial<Entry> = {}): Entry =>
  ({ id, value, reps: null, recordedOn, note: null, pb: false, shared: false, canShare: false, ...extra });
const pt = (e: Entry) => ({ id: e.id, value: e.value, reps: e.reps, recordedOn: e.recordedOn });
function exercise(id: string, name: string, unit: Exercise["unit"], entries: Entry[] = [], extra: Partial<Exercise> = {}): Exercise {
  const oldest = entries.slice().reverse();
  const better = unit === "seconds" ? "lower" : "higher";
  const best = oldest.reduce<Entry | undefined>((b, e) => (!b || (better === "lower" ? e.value < b.value : e.value > b.value) ? e : b), undefined);
  return { id, slug: null, name, unit, better, custom: false, takesReps: unit === "kg", first: oldest[0] ? pt(oldest[0]) : null, latest: entries[0] ? pt(entries[0]) : null, best: best ? pt(best) : null, entries, ...extra };
}

const defaults = (overrides: Record<string, Exercise> = {}): Exercise[] => [
  overrides.squat ?? exercise("squat", "Back squat", "kg"),
  exercise("bench", "Bench press", "kg"),
  exercise("dead", "Deadlift", "kg"),
  overrides.pull ?? exercise("pull", "Max pull-ups", "reps"),
  exercise("push", "Max push-ups", "reps"),
  exercise("run", "5 km run", "seconds"),
  overrides.row ?? exercise("row", "1,000 m row", "seconds"),
];

function fakeApi(list: Exercise[], parts: Partial<BenchmarksApi> = {}, retest: RetestInfo = noRetest): BenchmarksApi {
  return {
    list: vi.fn(async () => ({ ok: true as const, exercises: list, retest })),
    record: vi.fn(async () => ({ ok: true as const, entryId: "new", pb: false, challenge: null, sideQuest: null })),
    addExercise: vi.fn(async ({ name, unit, better }) => { const added = exercise("custom1", name, unit, [], { custom: true, better }); list.push(added); return { ok: true as const, exercise: added }; }),
    share: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async () => ({ ok: true as const })),
    ...parts,
  };
}

const ready = async () => { await screen.findByText("Back squat"); };

describe("the Benchmarks grid", () => {
  it("shows a card per exercise with 'Set your first number' while empty, and an add card", async () => {
    render(<BenchmarksSection api={fakeApi(defaults())} />);
    await ready();
    for (const name of ["Back squat", "Bench press", "Deadlift", "Max pull-ups", "Max push-ups", "5 km run", "1,000 m row", "Add an exercise"]) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getAllByText("Set your first number")).toHaveLength(7);
    expect(screen.getByLabelText("0 of 7 set")).toBeTruthy();
  });

  it("shows the latest number big with its date, and the PB badge only when the latest is a best", async () => {
    const squat = exercise("squat", "Back squat", "kg", [
      entry("s3", 120, "2027-01-15", { reps: 5, pb: true }), entry("s2", 110, "2026-12-20", { reps: 5, pb: true }), entry("s1", 100, "2026-12-07", { reps: 5, pb: true })]);
    const pull = exercise("pull", "Max pull-ups", "reps", [entry("p2", 6, "2027-01-02"), entry("p1", 8, "2026-12-07", { pb: true })]);
    const row = exercise("row", "1,000 m row", "seconds", [entry("r1", 245, "2026-12-09", { pb: true })]);
    render(<BenchmarksSection api={fakeApi(defaults({ squat, pull, row }))} />);
    await ready();
    const card = (name: string) => screen.getByText(name).closest("button")!;
    expect(within(card("Back squat")).getByText("120 kg × 5")).toBeTruthy();
    expect(within(card("Back squat")).getByText("Set 15 Jan")).toBeTruthy();
    expect(within(card("Back squat")).getByText("PB")).toBeTruthy();
    expect(within(card("Max pull-ups")).getByText("6 reps")).toBeTruthy();
    expect(within(card("Max pull-ups")).queryByText("PB")).toBeNull();
    expect(within(card("1,000 m row")).getByText("4:05")).toBeTruthy();
    expect(within(card("1,000 m row")).queryByText("PB")).toBeNull();
    expect(screen.getByLabelText("3 of 7 set")).toBeTruthy();
  });

  it("says so, with a retry, when the numbers can't be loaded", async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: "unavailable" })
      .mockResolvedValueOnce({ ok: true, exercises: defaults(), retest: noRetest });
    render(<BenchmarksSection api={fakeApi([], { list })} />);
    expect((await screen.findByRole("alert")).textContent).toContain("couldn’t load your benchmarks");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await ready();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("every card and the add card are real buttons that open something", async () => {
    render(<BenchmarksSection api={fakeApi(defaults())} />);
    await ready();
    const buttons = within(document.querySelector(".bm-grid-cards")!).getAllByRole("button");
    expect(buttons).toHaveLength(8);
    for (const button of buttons) {
      fireEvent.click(button);
      expect(screen.getByRole("dialog")).toBeTruthy();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });
});

describe("the detail sheet", () => {
  const squat = exercise("squat", "Back squat", "kg", [
    entry("s3", 120, "2027-01-15", { reps: 5, pb: true, canShare: true }), entry("s2", 110, "2026-12-20", { reps: 5, pb: true, shared: true }), entry("s1", 100, "2026-12-07", { reps: 5, pb: true })]);

  it("shows the big number, first against best, the chart and the history, newest first", async () => {
    render(<BenchmarksSection api={fakeApi(defaults({ squat }))} />);
    await ready();
    fireEvent.click(screen.getByText("Back squat").closest("button")!);
    const dialog = screen.getByRole("dialog", { name: "Back squat" });
    expect(within(dialog).getByText("Weight · kg and reps")).toBeTruthy();
    expect(within(dialog).getByText("+20 kg")).toBeTruthy();
    expect(dialog.textContent).toContain("since 7 Dec");
    expect(dialog.querySelector(".bm-chart svg")).toBeTruthy();
    expect(within(dialog).getByText("History")).toBeTruthy();
    const rows = [...dialog.querySelectorAll(".bm-history li")].map((li) => li.querySelector(".bm-history-value")!.textContent);
    expect(rows).toEqual(["120 kg × 5", "110 kg × 5", "100 kg × 5"]);
    expect(dialog.textContent).toContain("On Community");
    expect(document.documentElement.style.overflow).toBe("hidden");
  });

  it("closes with the close button and gives focus back to the card", async () => {
    render(<BenchmarksSection api={fakeApi(defaults({ squat }))} />);
    await ready();
    const card = screen.getByText("Back squat").closest("button")!;
    card.focus();
    fireEvent.click(card);
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(card);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("keeps Tab inside the sheet", async () => {
    render(<BenchmarksSection api={fakeApi(defaults({ squat }))} />);
    await ready();
    fireEvent.click(screen.getByText("Back squat").closest("button")!);
    const dialog = screen.getByRole("dialog");
    const items = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")];
    items.at(-1)!.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(items.at(-1));
  });

  it("deletes your own entry after asking, and tells the list to reload", async () => {
    const api = fakeApi(defaults({ squat }));
    render(<BenchmarksSection api={api} />);
    await ready();
    fireEvent.click(screen.getByText("Back squat").closest("button")!);
    fireEvent.click(screen.getByRole("button", { name: "Delete 100 kg × 5 from 7 Dec" }));
    expect(api.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByRole("button", { name: "Keep" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete 100 kg × 5 from 7 Dec" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Delete" })); });
    expect(api.remove).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  });
});

describe("logging a number", () => {
  const openSheet = async (api: BenchmarksApi, name: string) => {
    render(<BenchmarksSection api={api} />);
    await ready();
    fireEvent.click(screen.getByText(name).closest("button")!);
    return screen.getByRole("dialog");
  };

  it("takes kg and reps with steppers, and sends them", async () => {
    const api = fakeApi(defaults());
    const dialog = await openSheet(api, "Back squat");
    fireEvent.click(within(dialog).getByRole("button", { name: "More weight" }));
    expect((within(dialog).getByLabelText(/Weight/) as HTMLInputElement).value).toBe("20");
    fireEvent.change(within(dialog).getByLabelText(/Weight/), { target: { value: "120" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "More weight" }));
    expect((within(dialog).getByLabelText(/Weight/) as HTMLInputElement).value).toBe("122.5");
    fireEvent.click(within(dialog).getByRole("button", { name: "More reps" }));
    expect((within(dialog).getByLabelText("Reps") as HTMLInputElement).value).toBe("5");
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(api.record).toHaveBeenCalledWith({ exerciseId: "squat", value: 122.5, reps: 5 });
    expect(within(dialog).getByText("Saved")).toBeTruthy();
    expect(within(dialog).getByText("122.5 kg × 5")).toBeTruthy();
  });

  it("takes minutes and seconds for a time", async () => {
    const api = fakeApi(defaults());
    const dialog = await openSheet(api, "5 km run");
    fireEvent.change(within(dialog).getByLabelText("Minutes"), { target: { value: "24" } });
    fireEvent.change(within(dialog).getByLabelText("Seconds"), { target: { value: "5" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(api.record).toHaveBeenCalledWith({ exerciseId: "run", value: 1445, reps: null });
    expect(within(dialog).getByText("24:05")).toBeTruthy();
  });

  it("takes whole reps for a bodyweight number", async () => {
    const api = fakeApi(defaults());
    const dialog = await openSheet(api, "Max pull-ups");
    fireEvent.change(within(dialog).getByLabelText("Reps"), { target: { value: "18" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(api.record).toHaveBeenCalledWith({ exerciseId: "pull", value: 18, reps: null });
  });

  it("explains a bad number and sends nothing", async () => {
    const api = fakeApi(defaults());
    const dialog = await openSheet(api, "5 km run");
    fireEvent.change(within(dialog).getByLabelText("Seconds"), { target: { value: "75" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect((within(dialog).getByRole("alert")).textContent).toContain("seconds 0 to 59");
    expect(api.record).not.toHaveBeenCalled();
  });

  it("reports a failed save and keeps what was typed", async () => {
    const record = vi.fn(async () => ({ ok: false as const, error: "limited" }));
    const dialog = await openSheet(fakeApi(defaults(), { record }), "Max push-ups");
    fireEvent.change(within(dialog).getByLabelText("Reps"), { target: { value: "30" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(within(dialog).getByRole("alert").textContent).toContain("a lot at once");
    expect((within(dialog).getByLabelText("Reps") as HTMLInputElement).value).toBe("30");
  });

  it("celebrates a personal best and offers 'Share my PB', which posts only when tapped", async () => {
    const pull = exercise("pull", "Max pull-ups", "reps", [entry("p1", 8, "2026-12-07", { pb: true })]);
    const record = vi.fn(async () => ({ ok: true as const, entryId: "p2", pb: true, challenge: null, sideQuest: null }));
    const api = fakeApi(defaults({ pull }), { record });
    const dialog = await openSheet(api, "Max pull-ups");
    expect(api.share).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText("Reps"), { target: { value: "11" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(within(dialog).getByText("New personal best")).toBeTruthy();
    expect(within(dialog).getByText("Your best was 8 reps on 7 Dec.")).toBeTruthy();
    expect(api.share).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Share my PB" })); });
    expect(api.share).toHaveBeenCalledWith("p2");
    expect(within(dialog).getByText("Shared to Community")).toBeTruthy();
    // The Share button is gone, so focus is on the page: Escape must still close the sheet.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("doesn't celebrate a first number, or one that isn't a best", async () => {
    const record = vi.fn(async () => ({ ok: true as const, entryId: "x", pb: true, challenge: null, sideQuest: null }));
    const dialog = await openSheet(fakeApi(defaults(), { record }), "Max pull-ups");
    fireEvent.change(within(dialog).getByLabelText("Reps"), { target: { value: "9" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(within(dialog).queryByText("New personal best")).toBeNull();
    expect(within(dialog).getByText(/first number is set/)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Share my PB" })).toBeNull();
  });
});

describe("adding an exercise", () => {
  it("asks for a name and a kind, adds it, and opens it ready for a first number", async () => {
    const api = fakeApi(defaults());
    render(<BenchmarksSection api={api} />);
    await ready();
    fireEvent.click(screen.getByText("Add an exercise").closest("button")!);
    const dialog = screen.getByRole("dialog", { name: "Add an exercise" });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add exercise" })); });
    expect(within(dialog).getByRole("alert").textContent).toContain("Give it a name");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Plank hold" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add exercise" })); });
    expect(within(dialog).getByRole("alert").textContent).toContain("how it is measured");
    fireEvent.click(within(dialog).getByLabelText(/Time/));
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add exercise" })); });
    expect(api.addExercise).toHaveBeenCalledWith({ name: "Plank hold", unit: "seconds", better: "lower" });
    expect(await screen.findByRole("dialog", { name: "Plank hold" })).toBeTruthy();
    expect(screen.getByText("Time · lower is better")).toBeTruthy();
  });

  it("refuses a name that's already there", async () => {
    render(<BenchmarksSection api={fakeApi(defaults())} />);
    await ready();
    fireEvent.click(screen.getByText("Add an exercise").closest("button")!);
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "deadlift" } });
    fireEvent.click(within(dialog).getByLabelText(/Weight/));
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Add exercise" })); });
    expect(within(dialog).getByRole("alert").textContent).toContain("already have one");
  });
});

describe("the season tie-ins", () => {
  const season = (week: number, extra = {}) => ({ week, weeks: 6, running: true, joined: true, mission: null, ...extra });

  it("week 1: invites the row, and the row's sheet says it does the challenge", async () => {
    render(<BenchmarksSection api={fakeApi(defaults())} season={season(1, { mission: { proof: "time", done: false, points: 50 } })} />);
    await ready();
    expect(screen.getByText(/Log your 1,000 m row time and the Summer Benchmark is done \(\+50\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Log my row" }));
    expect(screen.getByRole("dialog", { name: "1,000 m row" }).textContent).toContain("also does the Summer Benchmark challenge (+50)");
  });

  it("week 1: shows 'Summer Benchmark challenge done +50' when the row is saved", async () => {
    const record = vi.fn(async () => ({ ok: true as const, entryId: "r1", pb: true, challenge: "done" as const, sideQuest: null }));
    render(<BenchmarksSection api={fakeApi(defaults(), { record })} season={season(1, { mission: { proof: "time", done: false, points: 50 } })} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Log my row" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Minutes"), { target: { value: "3" } });
    fireEvent.change(within(dialog).getByLabelText("Seconds"), { target: { value: "42" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(within(dialog).getByText("Summer Benchmark challenge done +50")).toBeTruthy();
    expect(within(dialog).getByText("3:42")).toBeTruthy();
  });

  it("doesn't invite the row once the challenge is done through the old time form, or outside week 1", async () => {
    render(<BenchmarksSection api={fakeApi(defaults())} season={season(1, { mission: { proof: "time", done: true, points: 50 } })} />);
    await ready();
    expect(screen.queryByText(/Week 1 challenge/)).toBeNull();
    cleanup();
    render(<BenchmarksSection api={fakeApi(defaults())} season={season(3)} />);
    await ready();
    expect(screen.queryByText(/Week 1 challenge/)).toBeNull();
  });

  it("the last week: asks for a retest against the server's week-1 time, with the server's points", async () => {
    const row = exercise("row", "1,000 m row", "seconds", [entry("r1", 249, "2026-12-09", { pb: true })]);
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: true, done: false, points: 40 };
    render(<BenchmarksSection api={fakeApi(defaults({ row }), {}, retest)} season={season(6)} />);
    await ready();
    expect(screen.getByText(/Beat your week-1 time of 4:09 for \+40/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retest now" })).toBeTruthy();
    expect(screen.getByText("Retest +40")).toBeTruthy();
  });

  it("the retest also shows for a member who did week 1 through the old time form (no benchmark entry)", async () => {
    const retest: RetestInfo = { baselineSeconds: 262, baselineSource: "challenge", week6Open: true, done: false, points: 50 };
    render(<BenchmarksSection api={fakeApi(defaults(), {}, retest)} season={season(6)} />);
    await ready();
    expect(screen.getByText(/Beat your week-1 time of 4:22 for \+50/)).toBeTruthy();
  });

  it("says it's beaten and paid once the server says done, and hides the retest button", async () => {
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: true, done: true, points: 50 };
    render(<BenchmarksSection api={fakeApi(defaults(), {}, retest)} season={season(6)} />);
    await ready();
    expect(screen.getByText("You beat your week-1 row.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retest now" })).toBeNull();
  });

  it("no retest prompt when it wouldn't pay now (not week 6, holiday) or there is no week-1 time", async () => {
    const closed: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: false, done: false, points: 50 };
    render(<BenchmarksSection api={fakeApi(defaults(), {}, closed)} season={season(6)} />);
    await ready();
    expect(screen.queryByText(/Retest your row/)).toBeNull();
    cleanup();
    render(<BenchmarksSection api={fakeApi(defaults(), {}, noRetest)} season={season(6)} />);
    await ready();
    expect(screen.queryByText(/Retest your row/)).toBeNull();
  });

  it("week 1: doesn't invite the row when the server already has a week-1 time", async () => {
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "challenge", week6Open: false, done: false, points: 50 };
    render(<BenchmarksSection api={fakeApi(defaults(), {}, retest)} season={season(1, { mission: { proof: "time", done: false, points: 50 } })} />);
    await ready();
    expect(screen.queryByText(/Week 1 challenge/)).toBeNull();
  });

  it("shows 'Beat Your Benchmark done +N' with the points the server paid", async () => {
    const row = exercise("row", "1,000 m row", "seconds", [entry("r1", 249, "2026-12-09", { pb: true })]);
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: true, done: false, points: 40 };
    const record = vi.fn(async () => ({ ok: true as const, entryId: "r2", pb: true, challenge: null, sideQuest: { points: 40 } }));
    render(<BenchmarksSection api={fakeApi(defaults({ row }), { record }, retest)} season={season(6)} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Retest now" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Minutes"), { target: { value: "3" } });
    fireEvent.change(within(dialog).getByLabelText("Seconds"), { target: { value: "47" } });
    await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Save number" })); });
    expect(within(dialog).getByText("Beat Your Benchmark done +40")).toBeTruthy();
    expect(within(dialog).getByText("New personal best")).toBeTruthy();
  });

  it("the challenge card can open the row from anywhere on the page", async () => {
    render(<><OpenRowButton /><BenchmarksSection api={fakeApi(defaults())} /></>);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Log my row time" }));
    expect(await screen.findByRole("dialog", { name: "1,000 m row" })).toBeTruthy();
  });
});

// Nash, 7 Dec: "transfer the custom benchmark to the account page. but the week 1 benchmark keep it there".
describe("where the benchmarks live", () => {
  const season = (week: number, extra = {}) => ({ week, weeks: 6, running: true, joined: true, mission: null, ...extra });

  it("Missions (view row): only the 1,000 m row, its week-1 prompt, no add card, and a way to the rest in Account", async () => {
    render(<BenchmarksSection view="row" api={fakeApi(defaults())} season={season(1, { mission: { proof: "time", done: false, points: 50 } })} />);
    await screen.findByText("1,000 m row");
    expect(screen.getByRole("heading", { name: "Summer benchmark" })).toBeTruthy();
    for (const name of ["Back squat", "Bench press", "Deadlift", "Max pull-ups", "Max push-ups", "5 km run"]) expect(screen.queryByText(name)).toBeNull();
    expect(screen.queryByRole("button", { name: /add/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Log my row" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Your other benchmarks are in your account" }).getAttribute("href")).toBe("/account#bm-heading");
  });

  it("Missions (view row): the week-6 retest still shows there", async () => {
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: true, done: false, points: 40 };
    render(<BenchmarksSection view="row" api={fakeApi(defaults(), {}, retest)} season={season(6)} />);
    await screen.findByText("1,000 m row");
    expect(screen.getByRole("button", { name: "Retest now" })).toBeTruthy();
  });

  it("Account (no season): every exercise and the add card, without the week-1 or retest prompts", async () => {
    const retest: RetestInfo = { baselineSeconds: 249, baselineSource: "benchmark", week6Open: true, done: false, points: 40 };
    render(<BenchmarksSection api={fakeApi(defaults(), {}, retest)} />);
    await ready();
    for (const name of ["Back squat", "Bench press", "Deadlift", "Max pull-ups", "Max push-ups", "5 km run", "1,000 m row"]) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retest now" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Log my row" })).toBeNull();
    expect(screen.queryByRole("link", { name: /other benchmarks/ })).toBeNull();
  });
});
