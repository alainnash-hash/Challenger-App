import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The Summer Survivor buttons refresh the page after they act.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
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
    expect(screen.queryByText("Use the recovery room")).toBeNull();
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
    expect(screen.queryByText("Use the recovery room")).toBeNull();
  });
  it("switches panels without inventing challenge rewards or progress", async () => {
    render(<MissionsDashboard />);
    const challenges = screen.getByRole("tab", { name: "Challenges" });
    fireEvent.click(challenges);
    await waitFor(() => expect(challenges.getAttribute("aria-selected")).toBe("true"));
    const panel = screen.getByRole("tabpanel", { name: "Challenges" });
    expect(panel.textContent).toBe("Your challenges will appear once your membership is linked.");
    // The two never-built placeholders are gone (Nash, 8 Dec: the tab looked empty).
    expect(screen.queryByText(/Monthly challenge|Explore what’s included|explorer path/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Your next workout" })).toBeNull();
    expect(screen.queryByText(/free gym merch|free smoothie|earned|12 visits/i)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "This week" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Your next workout" })).toBeTruthy());
  });

  // Nash, 8 Dec ("thats good"): the season's week-by-week list lives in the Challenges tab; this week's card stays on top.
  describe("the Challenges tab holds the season list", () => {
    const challenges = [
      { id: "c1", week: 1, title: "Summer Benchmark", body: "Row 1,000 m for time.", points: 50, proof: "time" as const, from: "2026-12-07", to: "2026-12-13", status: "done" as const, resultSeconds: 245 },
      { id: "c2", week: 2, title: "Christmas Countdown 25", body: "12 exercises, 25 of each.", points: 50, proof: "scan" as const, from: "2026-12-14", to: "2026-12-20", status: "this_week" as const },
      { id: "c4", week: 4, title: "The Summer K", body: "10,000 steps on at least 5 of the 7 days.", points: 50, proof: "honour" as const, from: "2026-12-28", to: "2027-01-03", status: "upcoming" as const },
    ];
    const season = {
      label: "Summer season", name: "Summer Survivor", week: 2, weeks: 6, sessions: 3, target: 20, reward: null, startsOn: "2026-12-07",
      mission: { id: "c2", title: "Christmas Countdown 25", body: "12 exercises, 25 of each.", place: "challenge" as const, proof: "scan" as const, points: 50, done: false },
      share: { points: 10, claimed: false }, challenges,
    };
    const openChallenges = async () => {
      const tab = screen.getByRole("tab", { name: "Challenges" });
      fireEvent.click(tab);
      await waitFor(() => expect(tab.getAttribute("aria-selected")).toBe("true"));
      return screen.getByRole("tabpanel", { name: "Challenges" });
    };

    it("the list is in the tab, not above it, and this week's card stays at the top", async () => {
      render(<MissionsDashboard data={{ ...fixture, season }} />);
      expect(document.querySelector(".challenge-list")).toBeNull();
      expect(document.querySelector(".survivor")!.textContent).toContain("Christmas Countdown 25");
      const panel = await openChallenges();
      const list = panel.querySelector(".challenge-list")!;
      expect(list.textContent).toContain("Summer Benchmark");
      expect(list.querySelectorAll("[data-secret]")).toHaveLength(1);
      expect(within(panel).getByRole("button", { name: /Christmas Countdown 25, 50 points, This week/ })).toBeTruthy();
    });
    it("a member who hasn't joined is asked to join first, and a lapsed one is told why", async () => {
      const { unmount } = render(<MissionsDashboard data={{ ...fixture, season: { ...season, joined: false } }} />);
      expect((await openChallenges()).textContent).toBe("Join Summer Survivor to see the season’s challenges.");
      unmount();
      render(<MissionsDashboard data={{ ...fixture, season: { ...season, lapsed: true } }} />);
      expect((await openChallenges()).textContent).toBe("Your membership isn’t current, so challenges are paused. Please see reception.");
    });
    it("between seasons it says when they come back", async () => {
      render(<MissionsDashboard data={fixture} />);
      expect((await openChallenges()).textContent).toBe("Challenges will appear here when the next season starts.");
    });
  });
});
