// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { HomeDashboardData } from "@/lib/domain/home";

const refresh = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
import { GamePlanGoals } from "./game-plan-goals";
import { SurvivorMissions } from "./survivor-missions";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); refresh.mockReset(); });

const answer = (outcome: string) => vi.fn(async () => Response.json({ outcome }));
const fill = (a = "Squat 100 kg", b = "Train 4 times a week", c = "Sleep 8 hours") => {
  fireEvent.change(screen.getByLabelText("Goal 1"), { target: { value: a } });
  fireEvent.change(screen.getByLabelText("Goal 2"), { target: { value: b } });
  fireEvent.change(screen.getByLabelText("Goal 3"), { target: { value: c } });
};
const save = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save my goals" })); }); };

describe("writing the three goals", () => {
  it("asks for three goals, each up to 140 characters, with the coach line and the privacy note", () => {
    render(<GamePlanGoals />);
    expect(screen.getByText("Write your 3 goals for the next 8 weeks")).toBeTruthy();
    for (const label of ["Goal 1", "Goal 2", "Goal 3"]) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect(input.maxLength).toBe(140);
      expect(input.required).toBe(true);
    }
    expect(screen.getByText("Book a short coach check-in; your coach ticks it off.")).toBeTruthy();
    expect(screen.getByText("Only you and your coach can see your goals.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /share/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /share/i })).toBeNull();
  });

  it("sends goal1 to goal3 to the Game Plan action, then shows 'Your goals ✓ · Edit' with what was written", async () => {
    const fetchMock = answer("saved");
    vi.stubGlobal("fetch", fetchMock);
    render(<GamePlanGoals />);
    fill();
    await save();
    await waitFor(() => expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body: FormData }];
    expect(url).toBe("/api/survivor/game-plan");
    expect([init.body.get("goal1"), init.body.get("goal2"), init.body.get("goal3")]).toEqual(["Squat 100 kg", "Train 4 times a week", "Sleep 8 hours"]);
    expect(screen.getByText("Your goals")).toBeTruthy();
    expect(screen.getByText("Goals saved.")).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Squat 100 kg", "Train 4 times a week", "Sleep 8 hours"]);
    expect(screen.queryByLabelText("Goal 1")).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("explains a blank goal next to it and sends nothing", async () => {
    const fetchMock = answer("saved");
    vi.stubGlobal("fetch", fetchMock);
    render(<GamePlanGoals />);
    fill("Squat 100 kg", "   ", "Sleep 8 hours");
    await save();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Write all three goals, up to 140 characters each.")).toBeTruthy();
    expect(screen.getByLabelText("Goal 2").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it.each([
    ["invalid", "Write all three goals, up to 140 characters each."],
    ["not_joined", "Join Survivor first"],
    ["not_current", "Your membership isn’t current, so Survivor is paused. Please see reception."],
    ["not_running", "Summer Survivor isn’t running right now."],
    ["limited", "That’s a lot at once. Please wait a minute."],
    ["unavailable", "That didn’t go through. Please try again."],
    ["something_new", "That didn’t go through. Please try again."],
  ])("says '%s' in plain words and keeps what was typed", async (outcome, words) => {
    vi.stubGlobal("fetch", answer(outcome));
    render(<GamePlanGoals />);
    fill();
    await save();
    await waitFor(() => expect(screen.getByText(words)).toBeTruthy());
    expect((screen.getByLabelText("Goal 1") as HTMLInputElement).value).toBe("Squat 100 kg");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByText("Goals saved.")).toBeNull();
  });
});

describe("goals already written", () => {
  const written = ["Run 5 km", "Squat 100 kg", "Eat well"];

  it("shows 'Your goals ✓ · Edit' and the three goals, not the form", () => {
    render(<GamePlanGoals goals={written} />);
    expect(screen.getByText("Your goals")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(written);
    expect(screen.queryByLabelText("Goal 1")).toBeNull();
    expect(screen.getByText("Book a short coach check-in; your coach ticks it off.")).toBeTruthy();
  });

  it("Edit opens the form with them filled in, Cancel puts it back, and saving replaces them", async () => {
    vi.stubGlobal("fetch", answer("saved"));
    render(<GamePlanGoals goals={written} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect((screen.getByLabelText("Goal 2") as HTMLInputElement).value).toBe("Squat 100 kg");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Goal 2"), { target: { value: "Squat 110 kg" } });
    await save();
    await waitFor(() => expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Run 5 km", "Squat 110 kg", "Eat well"]));
  });

  it("ignores a list that isn't exactly three goals", () => {
    render(<GamePlanGoals goals={["only one"]} />);
    expect(screen.getByLabelText("Goal 1")).toBeTruthy();
  });
});

// The week-6 challenge on Missions: the card and the same action in the challenge's own sheet.
describe("on the week-6 challenge", () => {
  const season = {
    challenges: [{ id: "c6", week: 6, title: "2027 Game Plan", body: "Set 3 goals.", points: 50, proof: "goals" as const, from: "2027-01-11", to: "2027-01-17", status: "this_week" as const }] as NonNullable<HomeDashboardData["season"]>["challenges"],
    label: "Summer season", name: "Summer Survivor", week: 6, weeks: 6, sessions: 12, target: 20, reward: "singlet", targetPoints: 600, points: 400,
    joined: true, running: true, startsOn: "2026-12-07", lapsed: false,
    mission: { id: "c6", title: "2027 Game Plan", body: "Set 3 goals.", place: "challenge" as const, points: 50, done: false, proof: "goals" as const },
    share: { points: 10, claimed: false },
    holiday: { on: false, weeksUsed: 0, weeksMax: 2, awayThisWeek: 0, awayMax: 3, loggedToday: false },
  };

  it("shows the form on the card, and the same form in the challenge's sheet", () => {
    render(<SurvivorMissions season={season} />);
    expect(screen.getAllByLabelText("Goal 1")).toHaveLength(1);
    expect(screen.getByText("Write your 3 goals for the next 8 weeks")).toBeTruthy();
  });

  it("shows 'Your goals ✓ · Edit' with the member's own goals once written", () => {
    render(<SurvivorMissions season={{ ...season, gamePlan: ["Run 5 km", "Squat 100 kg", "Eat well"] }} />);
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.getByText("Squat 100 kg")).toBeTruthy();
  });

  it("when the coach has ticked it, the challenge just says done (no form)", () => {
    render(<SurvivorMissions season={{ ...season, mission: { ...season.mission, done: true } }} />);
    expect(screen.queryByLabelText("Goal 1")).toBeNull();
    expect(screen.getByText("Done this week")).toBeTruthy();
  });

  it("is not on the page before the week opens", () => {
    render(<SurvivorMissions season={{ ...season, running: false }} />);
    expect(screen.queryByLabelText("Goal 1")).toBeNull();
    const sheetFacts = within(document.body);
    expect(sheetFacts.queryByRole("button", { name: "Save my goals" })).toBeNull();
  });
});
