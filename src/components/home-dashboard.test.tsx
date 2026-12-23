import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HomeDashboard } from "./home-dashboard";

// The Try again button reads the page again (retry-button.tsx).
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

afterEach(cleanup);

// Filled states are local test fixtures; the public Home route never supplies them.
const fixture = {
  displayName: "Member One", weeklyStreak: 6, points: 1240,
  history: ["completed", "protected", "missed"],
  core: { completed: 2, target: 5, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 20 }],
};

describe("Home dashboard presentation", () => {
  it("shows unknown values without sample names, totals or rewards", () => {
    render(<HomeDashboard />);
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();
    expect(screen.getByLabelText("Points unavailable").textContent).toBe("—");
    expect(screen.getByLabelText("Weekly streak unavailable").textContent).toBe("—");
    expect(screen.getByText("Link your gym membership to see your check-ins, streak and points.")).toBeTruthy();
    expect(screen.queryByText("1,240")).toBeNull();
    expect(screen.queryByText("Summer Survivor")).toBeNull();
    expect(screen.queryByText(/free PT/)).toBeNull();
    expect(screen.queryByText("Use the recovery room")).toBeNull();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
    expect(screen.getByRole("img", { name: "Weekly streak unavailable" })).toBeTruthy();
  });
  // Nash, 8 Dec: "can you just have like a empty one so it doesnt look empty".
  it("always shows 8 week bars, empty ones for weeks with no history yet", () => {
    const { container, unmount } = render(<HomeDashboard data={{ ...fixture, history: [] }} />);
    const bars = () => [...container.querySelectorAll(".home-history li")];
    expect(bars()).toHaveLength(8);
    expect(bars().every((bar) => !bar.hasAttribute("data-status"))).toBe(true);
    unmount();
    const again = render(<HomeDashboard data={fixture} />);
    const filled = [...again.container.querySelectorAll(".home-history li")];
    expect(filled).toHaveLength(8);
    expect(filled.slice(5).map((bar) => bar.getAttribute("data-status"))).toEqual(["completed", "protected", "missed"]);
    expect(filled.slice(0, 5).every((bar) => !bar.hasAttribute("data-status"))).toBe(true);
  });
  it("renders supplied values, local attendance and eligible missions", () => {
    render(<HomeDashboard data={fixture} />);
    expect(screen.getByRole("heading", { name: "Hi, Member One" })).toBeTruthy();
    expect(screen.getByText("1,240")).toBeTruthy();
    expect(screen.getByRole("img", { name: "2 of 5 check-ins this week" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Check in 5 times this week" })).toBeTruthy();
    expect(screen.getByLabelText("Monday: check-in recorded")).toBeTruthy();
    expect(screen.getByLabelText("Tuesday: no check-in recorded")).toBeTruthy();
    expect(screen.getByLabelText("2 weeks ago: protected (holiday or streak saver)")).toBeTruthy();
    expect(screen.getByLabelText("Last week: core mission not met")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Use the recovery room/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Book a 1:1 coaching session/ })).toBeTruthy();
  });
  it("the recovery room mission counts days and never looks finished", () => {
    render(<HomeDashboard data={{ ...fixture, bonusMissions: [{ kind: "recovery", points: 15, doneOn: "2026-12-21", daysThisWeek: 2 }] }} />);
    const card = screen.getByRole("button", { name: /Use the recovery room/ });
    expect(card.textContent).toContain("2 days this week · +15 every recovery day");
    expect(card.querySelector("[data-done]")).toBeNull();
    expect(card.textContent).toContain("+15");
    fireEvent.click(card);
    expect(screen.getByRole("dialog", { name: "Use the recovery room" }).textContent).toContain("2 recovery days this week.");
  });
  it("no dead clicks: the progress card opens Rewards and the check-in ring opens Missions", () => {
    render(<HomeDashboard data={fixture} />);
    expect(screen.getByRole("link", { name: /Open Rewards/ }).getAttribute("href")).toBe("/rewards");
    expect(screen.getByRole("link", { name: /Open Missions/ }).getAttribute("href")).toBe("/missions");
  });
  it("a tap on a bonus mission opens its details, and Escape closes them (Nash, 7 Dec: it didn't click)", () => {
    render(<HomeDashboard data={fixture} />);
    fireEvent.click(screen.getByRole("button", { name: /Use the recovery room/ }));
    const sheet = screen.getByRole("dialog", { name: "Use the recovery room" });
    // Nash, 23 Dec (Reece: "don't you get points every time you use the recovery room?"): daily, never a weekly tick.
    expect(sheet.textContent).toContain("Scan the Recovery Room door with the ClubFit app and it counts automatically");
    expect(sheet.textContent).toContain("Once a day.");
    expect(screen.getByText("+15 every recovery day")).toBeTruthy();
    expect(sheet.textContent).toContain("+15 every day you use it, on top of your visit points.");
    expect(sheet.textContent).toContain("Not yet this week.");
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("the 1:1 coaching card and sheet say every PT day pays and it counts on the board (Nash, 15 Dec)", () => {
    render(<HomeDashboard data={fixture} />);
    const card = screen.getByRole("button", { name: /Book a 1:1 coaching session/ });
    expect(card.textContent).toMatch(/\+\d+ for every PT day/);
    fireEvent.click(card);
    const sheet = screen.getByRole("dialog", { name: /Book a 1:1 coaching session/ });
    expect(sheet.textContent).toContain("Counted automatically once you've attended. Every PT day counts.");
    expect(sheet.textContent).toMatch(/\+\d+ for every PT day\. Counts on the board\./);
    expect(sheet.textContent).not.toMatch(/once a week/i);
  });
  it("shows how many streak savers are banked, and a kind note only when one was used for last week", () => {
    const { rerender } = render(<HomeDashboard data={{ ...fixture, savers: 2 }} />);
    expect(screen.getByLabelText("2 streak savers").textContent).toBe("2");
    expect(screen.queryByText("We used a streak saver for last week")).toBeNull();
    rerender(<HomeDashboard data={{ ...fixture, savers: 0, savedLastWeek: true }} />);
    expect(screen.getByLabelText("0 streak savers").textContent).toBe("0");
    const note = screen.getByText("We used a streak saver for last week");
    expect(note.closest("[role='status']")).toBeTruthy();
  });
  it("shows no savers line when there is no progress to show", () => {
    render(<HomeDashboard />);
    expect(screen.queryByLabelText(/streak savers$/)).toBeNull();
    expect(screen.queryByText(/streak saver/)).toBeNull();
  });
  // Nash, 8 Dec: "lessen the descriptions ... just add a fire before the number that changes color".
  it("shows the streak as a fire and a number, the fire hotter as the streak grows, with no extra lines", () => {
    const fire = (weeks: number) => {
      cleanup();
      const { container } = render(<HomeDashboard data={{ ...fixture, weeklyStreak: weeks }} />);
      return container.querySelector(".home-streak-fire")?.getAttribute("data-heat");
    };
    expect([0, 1, 3, 4, 7, 8, 11, 12, 30].map(fire)).toEqual(["cold", "warm", "warm", "hot", "hot", "hotter", "hotter", "blue", "blue"]);
    cleanup();
    render(<HomeDashboard data={{ ...fixture, weeklyStreak: 6, pointsFrom: "2026-12-07" }} />);
    expect(screen.getByLabelText("6-week streak").textContent).toBe("6");
    expect(screen.queryByText(/weeks? in a row/)).toBeNull();
    expect(screen.queryByText("Keep checking in to build your weekly streak.")).toBeNull();
    expect(screen.queryByText(/Points count from/)).toBeNull();
  });
  // Nash, 23 Dec: in a season the number is the season total, and says so.
  it("calls the number season points during a season", () => {
    render(<HomeDashboard data={{ ...fixture, points: 685, pointsScope: "season" }} />);
    expect(screen.getByText("Season points").nextElementSibling?.textContent).toBe("685");
    cleanup();
    render(<HomeDashboard data={fixture} />);
    expect(screen.getByText("Points").nextElementSibling?.textContent).toBe("1,240");
    expect(screen.queryByText("Season points")).toBeNull();
  });
  it("labels a protected week as holiday or saver", () => {
    render(<HomeDashboard data={fixture} />);
    expect(screen.getByLabelText("2 weeks ago: protected (holiday or streak saver)")).toBeTruthy();
  });
  it("keeps zero distinct from unavailable and preserves ledger totals", () => {
    render(<HomeDashboard data={{ ...fixture, weeklyStreak: 0, points: -40 }} />);
    expect(screen.getByLabelText("0-week streak").textContent).toBe("0");
    expect(screen.getByText("-40")).toBeTruthy();
    expect(screen.queryByLabelText("Points unavailable")).toBeNull();
  });
  it("hides offers that are outside the member's entitlement snapshot", () => {
    render(<HomeDashboard data={{ ...fixture, entitlements: { recovery_access: false, included_coaching_per_week: 0 } }} />);
    expect(screen.queryByText("Use the recovery room")).toBeNull();
    expect(screen.queryByText("Book a 1:1 coaching session")).toBeNull();
  });
  it("discards invalid payloads without exposing any values", () => {
    render(<HomeDashboard data={{ ...fixture, displayName: "fixture-private-name", points: NaN }} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText(/fixture-private-name/)).toBeNull();
    expect(screen.queryByText("1,240")).toBeNull();
  });
  it("hides stale values and offers during loading or errors", () => {
    const { rerender } = render(<HomeDashboard state="loading" data={fixture} />);
    expect(screen.getByRole("status").textContent).toBe("Loading your progress…");
    expect(screen.queryByText("1,240")).toBeNull();
    rerender(<HomeDashboard state="error" data={fixture} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText("Use the recovery room")).toBeNull();
  });
});
