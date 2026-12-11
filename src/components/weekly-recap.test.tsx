import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HomeDashboard } from "./home-dashboard";
import { WeeklyRecap } from "./weekly-recap";

// The Try again button reads the page again (retry-button.tsx).
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

// Local fixtures. Each test uses its own week so a dismissal kept for the
// visit (the in-memory fallback) never leaks into the next one.
const recap = (weekStart: string, extra: object = {}) => ({
  weekStart, days: [true, false, true, false, true, false, false], visits: 3, target: 3, streak: 4, points: 85,
  highlight: { kind: "streak", weeks: 4 }, ...extra,
}) as Parameters<typeof WeeklyRecap>[0]["recap"];

const homeFixture = {
  weeklyStreak: 4, points: 500, history: ["completed"],
  core: { completed: 1, target: 3, days: [true, false, false, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
};

describe("Last week recap card", () => {
  it("shows the week, visit days, target, points and streak", () => {
    render(<WeeklyRecap recap={recap("2026-11-02")} />);
    const card = screen.getByRole("region", { name: "Last week" });
    expect(within(card).getByText("2 Nov to 8 Nov")).toBeTruthy();
    expect(within(card).getByText("4 weeks in a row.")).toBeTruthy();
    expect(within(card).getByLabelText("Visits last week, 3 days")).toBeTruthy();
    expect(within(card).getByLabelText("Monday: visit recorded")).toBeTruthy();
    expect(within(card).getByLabelText("Tuesday: no visit recorded")).toBeTruthy();
    expect(within(card).getByText("Target of 3 met")).toBeTruthy();
    expect(within(card).getByText("+85")).toBeTruthy();
    expect(within(card).getByText("Weeks in a row")).toBeTruthy();
    // Not in Survivor: no missions tile.
    expect(within(card).queryByText("Survivor missions")).toBeNull();
  });

  it("shows Survivor missions when the member is in Survivor, even at zero", () => {
    render(<WeeklyRecap recap={recap("2026-11-09", { missionsDone: 0 })} />);
    const tile = screen.getByText("Survivor missions").closest("div");
    expect(tile?.textContent).toContain("0");
  });

  it("stays kind after a week with no visits: no streak tile, no guilt", () => {
    render(<WeeklyRecap recap={recap("2026-11-16", { days: Array(7).fill(false), visits: 0, streak: 0, points: 0, highlight: { kind: "fresh" } })} />);
    expect(screen.getByText("A fresh week is ahead of you.")).toBeTruthy();
    expect(screen.queryByText("Streak")).toBeNull();
    expect(screen.getByText("Target 3")).toBeTruthy();
    expect(screen.getByLabelText("Visits last week, 0 days")).toBeTruthy();
    // Visits and points both read a plain 0, not "+0".
    expect(screen.getAllByText("0", { selector: "dd" })).toHaveLength(2);
    expect(screen.queryByText("+0")).toBeNull();
    expect(document.body.textContent).not.toMatch(/miss|only|fail|behind|lazy/i);
  });

  it.each([
    [{ kind: "personal_best" }, /^Your best week yet: \d+ visits?\.$/],
    [{ kind: "best_since", since: "2026-10-12" }, "Your best week since the week of 12 Oct."],
    [{ kind: "streak", weeks: 2 }, "2 weeks in a row."],
    [{ kind: "target_met" }, "You hit your target of 3."],
    [{ kind: "showed_up" }, "You showed up 3 times. A good base for this week."],
  ])("says the %j line", (highlight, text) => {
    render(<WeeklyRecap recap={recap("2026-11-23", { highlight })} />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("is dismissed for that week, remembers it, and comes back for the next week", () => {
    const { unmount } = render(<WeeklyRecap recap={recap("2026-11-30")} />);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss last week’s recap" }));
    expect(screen.queryByRole("region", { name: "Last week" })).toBeNull();
    expect(localStorage.getItem("ahp-recap-dismissed:2026-11-30")).toBe("1");
    unmount();

    // A new visit to Home (same week): still dismissed. Next Monday's recap: shown.
    render(<WeeklyRecap recap={recap("2026-11-30")} />);
    expect(screen.queryByRole("region", { name: "Last week" })).toBeNull();
    cleanup();
    render(<WeeklyRecap recap={recap("2026-12-07")} />);
    expect(screen.getByRole("region", { name: "Last week" })).toBeTruthy();
  });

  it("still dismisses for the visit when storage is blocked", () => {
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    vi.stubGlobal("localStorage", blocked);
    render(<WeeklyRecap recap={recap("2026-12-14")} />);
    expect(screen.getByRole("region", { name: "Last week" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss last week’s recap" }));
    expect(screen.queryByRole("region", { name: "Last week" })).toBeNull();
  });

  it("keeps the dismiss button a 44px tap target class and labelled for screen readers", () => {
    render(<WeeklyRecap recap={recap("2026-12-21")} />);
    expect(screen.getByRole("button", { name: "Dismiss last week’s recap" }).className).toBe("recap-dismiss");
  });
});

describe("Home with the recap", () => {
  it("puts the recap after the season card and before the progress card", () => {
    const season = { label: "Summer season", name: "Summer Survivor", week: 2, weeks: 7, sessions: 3, target: 21, reward: null };
    render(<HomeDashboard data={{ ...homeFixture, season, recap: recap("2026-12-28") }} />);
    const season_ = screen.getByRole("heading", { name: "Summer Survivor" });
    const card = screen.getByRole("heading", { name: "Last week" });
    const progress = screen.getByText("Weekly streak");
    expect(season_.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no recap card without recap data, or when the data is invalid", () => {
    render(<HomeDashboard data={homeFixture} />);
    expect(screen.queryByRole("heading", { name: "Last week" })).toBeNull();
    cleanup();
    render(<HomeDashboard data={{ ...homeFixture, recap: { ...recap("2027-01-04"), days: [true] } }} />);
    expect(screen.queryByRole("heading", { name: "Last week" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
  });
});
