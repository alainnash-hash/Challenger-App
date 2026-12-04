import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { CoachWorkouts } from "./coach-workouts";

afterEach(cleanup);

// Synthetic workouts.
const workout = {
  id: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21", title: "Leg day", coach: "Coach Kim", note: "Keep the weights light this week.",
  dueOn: "2026-12-10", points: 30, done: false,
  exercises: [{ name: "Goblet squat", detail: "3 x 10" }, { name: "Walking lunge", detail: null }],
};

describe("coach workouts on Missions", () => {
  it("keeps the placeholder until a coach sets one", () => {
    render(<CoachWorkouts workouts={[]} />);
    expect(screen.getByText("Your coach’s workouts will show here once they’re set.")).toBeTruthy();
  });
  it("shows the workout, its note, exercises and a done form", () => {
    render(<CoachWorkouts workouts={[workout]} />);
    expect(screen.getByRole("heading", { name: "Leg day" })).toBeTruthy();
    expect(screen.getByText("Keep the weights light this week.")).toBeTruthy();
    expect(screen.getByText("Coach Kim · just for you")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("+30")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Mark as done" });
    expect(button.closest("form")?.getAttribute("action")).toBe("/api/survivor/workout");
    expect((button.closest("form")?.querySelector("input[name=workout]") as HTMLInputElement).value).toBe(workout.id);
  });
  it("says done, with no button, once it's done", () => {
    render(<CoachWorkouts workouts={[{ ...workout, done: true, note: null, points: 0 }]} />);
    expect(screen.getByText("Done")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("+0")).toBeNull();
  });
});
