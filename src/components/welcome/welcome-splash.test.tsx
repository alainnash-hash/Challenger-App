// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { welcomeCopy } from "@/config/welcome";
import { WELCOME_SEEN_KEY, WelcomeSplash, welcomeGate } from "./welcome-splash";

// The welcome splash (Nash, 7 Dec). CSS does the moving; this checks what the page says and remembers.
const summer = welcomeCopy(Date.parse("2026-12-07T09:00:00+11:00"));
const main = () => document.querySelector("main.welcome") as HTMLElement;
beforeEach(() => { localStorage.clear(); delete document.documentElement.dataset.welcome; vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("the welcome splash", () => {
  it("reads the two lines once as a heading, while the typed letters are hidden from screen readers", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    expect(screen.getByRole("heading", { level: 1, name: "Survive the summer. Earn your rewards." })).toBeTruthy();
    const letters = [...document.querySelectorAll<HTMLElement>(".welcome-char")];
    expect(letters.map((letter) => letter.textContent).join("")).toBe("Survivethesummer.Earnyourrewards.");
    // Each letter knows its place in the order, so they type in one after another.
    expect(letters.map((letter) => Number(letter.style.getPropertyValue("--i")))).toEqual(letters.map((_, index) => index));
    expect(letters[0]!.closest("[aria-hidden='true']")).toBeTruthy();
    // "summer" is the green word.
    expect(document.querySelector(".welcome-title em")?.textContent).toBe("summer");
  });

  it("remembers the phone has seen it, and the next first paint picks the short version", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    expect(localStorage.getItem(WELCOME_SEEN_KEY)).toBe("1");
    new Function(welcomeGate)();
    expect(document.documentElement.dataset.welcome).toBe("short");
  });

  it("plays the full version on a phone that has never seen it", () => {
    new Function(welcomeGate)();
    expect(document.documentElement.dataset.welcome).toBeUndefined();
  });

  it("takes taps once the page's scripts are running", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    expect(main().hasAttribute("data-ready")).toBe(true);
  });

  it("jumps to the end on a tap", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    expect(main().hasAttribute("data-skipped")).toBe(false);
    fireEvent.click(main());
    expect(main().hasAttribute("data-skipped")).toBe(true);
  });

  it("puts focus on Join once the buttons are in, unless the member already moved it", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    act(() => { vi.advanceTimersByTime(1200); });
    expect(document.activeElement?.textContent).toBe("Join Summer Survivor");
  });

  // QA, 8 Dec: on a first visit Join and Log in waited 2.45 s / 2.55 s for the logo (5.1 s to usable on a slow phone).
  // The buttons now come in straight away while the branding keeps animating.
  it("brings the buttons in straight away on a first visit, not after the logo", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const cls of ["join-cta", "join-secondary", "welcome-terms"]) {
      const rule = css.match(new RegExp(`(?:\\.welcome(?: \\.welcome-actions)? )?\\.${cls} \\{[^}]*animation: welcome-slide [^;]*`))![0];
      const delay = Number(rule.match(/ ([0-9.]+)s both/)![1]);
      expect(delay, cls).toBeLessThanOrEqual(0.3);
    }
  });

  it("follows the screen the form is on, and the opening never replays after Back", () => {
    render(<WelcomeSplash copy={summer} enabled />);
    expect(main().dataset.step).toBe("start");
    fireEvent.click(screen.getByRole("button", { name: "I’m already a member, log in" }));
    expect(main().dataset.step).toBe("email");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(main().dataset.step).toBe("start");
    expect(main().hasAttribute("data-skipped")).toBe(true);
  });
});
