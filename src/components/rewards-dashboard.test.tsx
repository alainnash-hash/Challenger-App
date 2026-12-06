import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RewardsDashboard } from "./rewards-dashboard";

afterEach(cleanup);

// Filled states are local fixtures; the public Rewards route never supplies them.
const fixture = {
  points: 1240,
  weeklyStreak: 6,
  milestones: [
    { weeks: 4, reward: "Smoothie", claimed: true },
    { weeks: 8, reward: "Free PT session", claimed: false },
    { weeks: 12, reward: "Gym hoodie", claimed: false },
  ],
  shop: [
    { id: "pass", name: "Guest pass", cost: 300, look: "pass" },
    { id: "pt", name: "Free PT session", cost: 1500, look: "pt" },
  ],
};

describe("Rewards presentation", () => {
  it("lists rewards waiting at reception by name, and says to show the screen", () => {
    render(<RewardsDashboard data={{ ...fixture, ready: [{ reward: "Smoothie", why: "4-week streak" }, { reward: "a free recovery session", why: "November gym goal" }] }} />);
    const ready = screen.getByRole("region", { name: "Ready to collect" });
    expect(ready.querySelectorAll("strong")[1]?.textContent).toBe("Free recovery session");
    expect(screen.getByText("Show this screen at reception to collect.")).toBeTruthy();
    cleanup();
    render(<RewardsDashboard data={{ ...fixture, ready: [] }} />);
    expect(screen.queryByRole("region", { name: "Ready to collect" })).toBeNull();
  });
  it("shows unavailable totals and no invented rewards before linking", () => {
    render(<RewardsDashboard />);
    expect(screen.getByLabelText("Points unavailable").textContent).toBe("— pts");
    expect(screen.getByText(/once your gym membership is linked/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
    expect(screen.queryByText(/hoodie|Guest pass|1,240/i)).toBeNull();
    expect(screen.getByRole("list", { name: "Rewards you can spend points on will appear here." })).toBeTruthy();
    expect(screen.queryByText(/\d+ pts/)).toBeNull();
  });
  it("shows the balance, streak track and next reward from supplied data", () => {
    render(<RewardsDashboard data={fixture} />);
    expect(screen.getByLabelText("1,240 points")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "6 week streak" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Week 6 of 12: 4-week reward claimed, 8-week reward next, 12-week reward locked" })).toBeTruthy();
    expect(screen.getByText("Next reward").parentElement?.textContent).toContain("Free PT session");
    expect(screen.getByText("2").parentElement?.textContent).toBe("2weeks");
  });
  it("says what the balance covers without offering an action", () => {
    render(<RewardsDashboard data={fixture} />);
    expect(screen.getByRole("heading", { name: "Guest pass" })).toBeTruthy();
    expect(screen.getByText("300 pts")).toBeTruthy();
    expect(screen.getByText("1,500 pts · 260 to go")).toBeTruthy();
    expect(screen.getByText("Enough points")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("discards invalid data and hides stale values while loading or failing", () => {
    const { rerender } = render(<RewardsDashboard data={{ ...fixture, points: "lots" }} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText("Guest pass")).toBeNull();
    rerender(<RewardsDashboard state="loading" data={fixture} />);
    expect(screen.getByRole("status").textContent).toBe("Loading your rewards…");
    expect(screen.queryByText("1,240 pts")).toBeNull();
  });
});
