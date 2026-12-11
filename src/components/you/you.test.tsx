import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { profileFromRows } from "@/lib/domain/profile";
import { YouProfile } from "./you-profile";

// The Try again button reads the page again (retry-button.tsx).
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

afterEach(cleanup);

const settings = { timezone: "Australia/Sydney", core_checkins_per_week: 3 };
const now = Date.parse("2026-12-10T02:00:00Z"); // Thursday 10 Dec, Sydney
const day = (local_date: string, kinds: string[] = ["gym"]) => ({ local_date, kinds });

const active = profileFromRows({
  days: [
    day("2026-11-02"), day("2026-11-03"), day("2026-11-04"),
    day("2026-11-09"),
    day("2026-11-23"), day("2026-11-24"), day("2026-11-25"),
    day("2026-11-30"), day("2026-12-01"), day("2026-12-02"),
    day("2026-12-07", ["gym", "recovery"]), day("2026-12-09", ["physio"]),
  ],
  away: [{ local_date: "2026-12-08" }], settings, holidayWeeks: ["2026-11-18"], now,
});
const newcomer = profileFromRows({ days: [], away: [], settings, now });

describe("the You screen for an active member", () => {
  it("shows the ring with this week's sessions against the target", () => {
    render(<YouProfile data={active} name="Sam" />);
    expect(screen.getByRole("heading", { level: 1, name: "You, Sam" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "3 of 3 sessions this week" })).toBeTruthy();
    expect(screen.getByText("Target met", { selector: ".you-week-note" })).toBeTruthy();
    expect(screen.getByText("2 weeks in a row")).toBeTruthy();
  });
  it("has a chart for the past 12 weeks with the same numbers in a table for screen readers", () => {
    render(<YouProfile data={active} />);
    const table = screen.getByRole("table", { name: /Session days per week/ });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(12);
    expect(within(rows[6]!).getByRole("cell", { name: "3" })).toBeTruthy();
    expect(within(rows[6]!).getByRole("cell", { name: "target met" })).toBeTruthy();
    expect(within(rows[8]!).getByRole("cell", { name: "holiday week" })).toBeTruthy();
    // This week: 2 check-ins plus an away workout on another day makes 3 (away workouts count).
    expect(within(rows[11]!).getByRole("cell", { name: "target met" })).toBeTruthy();
    expect(screen.getByText("On target in 4 of your last 5 weeks.")).toBeTruthy();
  });
  it("shows the training log with a bubble a day, today picked, in neutral words", () => {
    render(<YouProfile data={active} />);
    const log = screen.getByRole("region", { name: "Training log" });
    const buttons = within(log).getAllByRole("button");
    expect(buttons).toHaveLength(7);
    expect(buttons[0]?.getAttribute("aria-label")).toBe("Monday 7 Dec: Gym and Recovery");
    expect(buttons[1]?.getAttribute("aria-label")).toBe("Tuesday 8 Dec: Away workout");
    expect(buttons[2]?.getAttribute("aria-label")).toBe("Wednesday 9 Dec: Session");
    expect(buttons[3]?.getAttribute("aria-label")).toBe("Thursday 10 Dec: nothing yet");
    expect(buttons[5]?.getAttribute("aria-label")).toBe("Saturday 12 Dec: still to come");
    expect(buttons[3]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(buttons[0]!);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
    expect(within(log).getByRole("status").textContent).toBe("Monday 7 Dec: Gym and Recovery");
    expect(document.body.textContent).not.toMatch(/physio|coaching/i);
    const bubbles = [...document.querySelectorAll(".you-bubble")].map((bubble) => bubble.getAttribute("data-level"));
    expect(bubbles).toEqual(["2", "1", "1", "0", "0", "0", "0"]);
  });
  it("links on to the Account page", () => {
    render(<YouProfile data={active} />);
    expect(screen.getByRole("link", { name: "Account and membership" }).getAttribute("href")).toBe("/account");
  });
});

describe("the streak calendar", () => {
  it("opens on this month with a dot under each day trained, and the count", () => {
    render(<YouProfile data={active} />);
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
    // 1, 2, 7, 8 (away), 9 December.
    expect(screen.getByText("5 training days")).toBeTruthy();
    expect(document.querySelectorAll(".you-month td:not([data-outside]) .you-dot[data-on]")).toHaveLength(5);
    expect(screen.getByText("10 December, today")).toBeTruthy();
    expect(screen.getByText("7 December, trained")).toBeTruthy();
  });
  it("moves between months with the arrows, from the first month to this one", () => {
    render(<YouProfile data={active} />);
    const back = screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement;
    const next = screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(back);
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
    expect(screen.getByText("8 training days")).toBeTruthy();
    expect(screen.getByText("16 November, holiday week")).toBeTruthy();
    // The first training day was in November: nothing earlier to see.
    expect(back.disabled).toBe(true);
    fireEvent.click(next);
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
  });
  it("moves a month on a sideways swipe, and ignores a scroll", () => {
    render(<YouProfile data={active} />);
    // The month is replaced as it changes, so find it again each time.
    const touch = (type: "touchStart" | "touchEnd", x: number, y: number) => fireEvent[type](document.querySelector(".you-month")!, type === "touchStart" ? { touches: [{ clientX: x, clientY: y }] } : { changedTouches: [{ clientX: x, clientY: y }] });
    touch("touchStart", 100, 100); touch("touchEnd", 110, 220);
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
    touch("touchStart", 100, 100); touch("touchEnd", 200, 110);
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
    touch("touchStart", 200, 100); touch("touchEnd", 100, 110);
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
    // Swiping on past this month does nothing.
    touch("touchStart", 200, 100); touch("touchEnd", 100, 110);
    expect(screen.getByRole("heading", { name: "December 2026" })).toBeTruthy();
  });
});

describe("the You screen for a new member", () => {
  it("shows honest empty states: no sessions, no chart, no dots, rest days", () => {
    render(<YouProfile data={newcomer} />);
    expect(screen.getByRole("img", { name: "0 of 3 sessions this week" })).toBeTruthy();
    expect(screen.getByText("No sessions yet")).toBeTruthy();
    expect(screen.getByText("Your streak starts when you hit your weekly target.")).toBeTruthy();
    expect(screen.getByText(/Your weeks will fill in as you train/)).toBeTruthy();
    expect(screen.queryByRole("table", { name: /Session days per week/ })).toBeNull();
    expect(screen.getByText("No training days")).toBeTruthy();
    expect(screen.getByText("A dot appears under every day you train.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Your sessions this week will show here.")).toBeTruthy();
  });
});

describe("the You screen without a linked member", () => {
  it("invites a signed-out or unlinked member to link, without any numbers", () => {
    render(<YouProfile />);
    expect(screen.getByRole("heading", { level: 1, name: "You" })).toBeTruthy();
    expect(screen.getByText(/Link your gym membership/)).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /account/i }).map((link) => link.getAttribute("href"))).toEqual(["/account", "/account"]);
    expect(screen.queryByRole("img")).toBeNull();
  });
  it("says so plainly when the training can't be loaded", () => {
    render(<YouProfile state="error" />);
    expect(screen.getByRole("alert").textContent).toBe("We couldn’t load your training. Please try again.");
  });
});

describe("a holiday week", () => {
  it("is shown as a holiday, not a miss", () => {
    const holiday = profileFromRows({ days: [day("2026-12-01")], away: [], settings, holidayWeeks: ["2026-12-09"], now });
    render(<YouProfile data={holiday} />);
    expect(screen.getByText("Holiday week: your streak is safe")).toBeTruthy();
    expect(document.querySelector('.you-bar[data-bar="holiday"]')).toBeTruthy();
    expect(screen.getByText("9 December, holiday week")).toBeTruthy();
  });
});
