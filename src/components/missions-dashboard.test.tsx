import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MissionsDashboard } from "./missions-dashboard";

afterEach(cleanup);

const fixture = {
  core: { completed: 2, target: 5, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 20 }],
};

describe("Missions presentation", () => {
  it("shows unavailable progress without sample workouts, dates, rewards or actions", () => {
    render(<MissionsDashboard />);
    expect(screen.getByLabelText("Weekly check-in count unavailable").textContent).toBe("—");
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("Lower body strength A")).toBeNull();
    expect(screen.queryByText(/Coach Dan|2 days left|free smoothie|Summer Survivor|physio/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Book|Start mission/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
  });
  it("uses supplied progress and points rather than the mockup's targets", () => {
    render(<MissionsDashboard data={fixture} />);
    expect(screen.getByRole("heading", { name: "Check in 5 times this week" })).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "Weekly check-ins" });
    expect(bar.getAttribute("aria-valuenow")).toBe("2");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
    expect(bar.firstElementChild?.getAttribute("style")).toBe("width: 40%;");
    expect(screen.getByText("+15")).toBeTruthy();
    expect(screen.getByText("+20")).toBeTruthy();
  });
  it("shows the season strip only for a member in a season", () => {
    const season = { label: "Summer season", name: "Summer Survivor", week: 3, weeks: 7, sessions: 5, target: 21, reward: "Survivor singlet" };
    const { rerender } = render(<MissionsDashboard data={{ ...fixture, season }} />);
    expect(screen.getByRole("heading", { name: "Summer Survivor" })).toBeTruthy();
    expect(screen.getByText("Summer season · Week 3 of 7")).toBeTruthy();
    expect(screen.getByText("5 of 21 sessions · missions count toward it")).toBeTruthy();
    rerender(<MissionsDashboard data={fixture} />);
    expect(screen.queryByText("Summer Survivor")).toBeNull();
    rerender(<MissionsDashboard state="loading" data={{ ...fixture, season }} />);
    expect(screen.queryByText("Summer Survivor")).toBeNull();
  });
  it.each([0, 7])("preserves the count while bounding the progress bar (%s)", (completed) => {
    render(<MissionsDashboard data={{ ...fixture, core: { ...fixture.core, completed } }} />);
    expect(screen.getByText(`${completed} / 5`)).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(String(Math.min(completed, 5)));
  });
  it("hides missions without the corresponding entitlement", () => {
    render(<MissionsDashboard data={{ ...fixture, entitlements: {} }} />);
    expect(screen.queryByText("Try the recovery room")).toBeNull();
    expect(screen.queryByText("Book a 1:1 coaching session")).toBeNull();
  });
  it("discards invalid data and hides stale values during loading and failure", () => {
    const { rerender } = render(<MissionsDashboard state="loading" data={fixture} />);
    expect(screen.getByRole("status").textContent).toBe("Loading your missions…");
    expect(screen.queryByRole("progressbar")).toBeNull();
    rerender(<MissionsDashboard data={{ ...fixture, core: { ...fixture.core, target: 0 } }} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText("+20")).toBeNull();
    rerender(<MissionsDashboard state="error" data={fixture} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("Try the recovery room")).toBeNull();
  });
  it("switches panels without inventing challenge rewards or progress", async () => {
    render(<MissionsDashboard />);
    const challenges = screen.getByRole("tab", { name: "Challenges" });
    fireEvent.click(challenges);
    await waitFor(() => expect(challenges.getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("tabpanel", { name: "Challenges" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Monthly challenge" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Your next workout" })).toBeNull();
    expect(screen.queryByText(/free gym merch|free smoothie|earned|12 visits/i)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "This week" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Your next workout" })).toBeTruthy());
  });
});
