import { describe, expect, it } from "vitest";
import { formatTime, goalText, pointsReached, progressText } from "./season-goal";
import { singletReached } from "./singlet";

describe("the finisher rule in words", () => {
  it("names both targets in Evan's season, sessions only otherwise", () => {
    expect(goalText({ sessions: 0, target: 20, targetPoints: 600 })).toBe("20 sessions and 600 points");
    expect(goalText({ sessions: 0, target: 12 })).toBe("12 sessions");
  });
  it("shows points progress only when they were read", () => {
    expect(progressText({ sessions: 12, target: 20, points: 340, targetPoints: 600 })).toBe("12 of 20 sessions · 340 of 600 points");
    expect(progressText({ sessions: 12, target: 20, points: null, targetPoints: 600 })).toBe("12 of 20 sessions");
    expect(progressText({ sessions: 1, target: 12, points: 340 })).toBe("1 of 12 sessions");
    expect(progressText({ sessions: 1, target: 20, points: -20, targetPoints: 600 })).toBe("1 of 20 sessions · 0 of 600 points");
  });
  it("the singlet needs both: 20 sessions AND 600 points", () => {
    const season = { joined: true, week: 3, sessions: 20, target: 20, targetPoints: 600 };
    expect(singletReached({ ...season, points: 600 })).toBe(true);
    expect(singletReached({ ...season, points: 599 })).toBe(false);
    expect(singletReached({ ...season, points: null })).toBe(false);
    expect(singletReached({ ...season, sessions: 19, points: 900 })).toBe(false);
    expect(pointsReached({ sessions: 0, target: 12 })).toBe(true);
  });
  it("formats a row time as m:ss", () => {
    expect(formatTime(245)).toBe("4:05");
    expect(formatTime(60)).toBe("1:00");
    expect(formatTime(7200)).toBe("120:00");
  });
});
