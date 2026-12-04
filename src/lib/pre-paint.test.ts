// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { holidayGate, introGate } from "./pre-paint";

// The layout writes these strings into the page as scripts. They must be real
// text (a "use client" export once arrived as a broken stub), and must run.
const run = (script: string) => new Function(script)();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

afterEach(() => { localStorage.clear(); delete document.documentElement.dataset.intro; delete document.documentElement.dataset.holiday; });

describe("pre-paint scripts", () => {
  it("are plain strings", () => {
    expect(typeof introGate).toBe("string");
    expect(typeof holidayGate).toBe("string");
    expect(holidayGate).toContain("/^\\d{4}-\\d{2}-\\d{2}$/");
  });
  it("skip the intro once it played today", () => {
    run(introGate);
    expect(document.documentElement.dataset.intro).toBeUndefined();
    localStorage.setItem("ahp-intro", new Date().toDateString());
    run(introGate);
    expect(document.documentElement.dataset.intro).toBe("seen");
  });
  it("paint the holiday look until the week's last day, and not after", () => {
    localStorage.setItem("ahp-holiday-until", today());
    run(holidayGate);
    expect(document.documentElement.dataset.holiday).toBe("on");
    delete document.documentElement.dataset.holiday;
    localStorage.setItem("ahp-holiday-until", "2000-01-01");
    run(holidayGate);
    expect(document.documentElement.dataset.holiday).toBeUndefined();
    localStorage.setItem("ahp-holiday-until", "not a date");
    run(holidayGate);
    expect(document.documentElement.dataset.holiday).toBeUndefined();
  });
});
