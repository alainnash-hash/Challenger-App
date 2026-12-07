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
    localStorage.setItem("ahp-intro", new Date(Date.now() - 86_400_000).toDateString());
    run(introGate);
    expect(document.documentElement.dataset.intro).toBeUndefined();
    localStorage.setItem("ahp-intro", new Date().toDateString());
    run(introGate);
    expect(document.documentElement.dataset.intro).toBe("seen");
  });
  it("skip the water on a phone's very first open (the walkthrough opens instead), and count today as played", () => {
    run(introGate);
    expect(document.documentElement.dataset.intro).toBe("seen");
    expect(localStorage.getItem("ahp-intro")).toBe(new Date().toDateString());
  });
  it("still play the water for someone who has opened or put away the walkthrough before", () => {
    for (const [key, value] of [["ahp-how-to-start", "dismissed"], ["ahp-how-to-start-auto", "1"]]) {
      localStorage.clear(); delete document.documentElement.dataset.intro;
      localStorage.setItem(key!, value!);
      run(introGate);
      expect(document.documentElement.dataset.intro, key).toBeUndefined();
    }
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
