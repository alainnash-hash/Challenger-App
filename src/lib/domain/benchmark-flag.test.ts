import { describe, expect, it } from "vitest";
import { benchmarksMode, benchmarksVisible, testMembers } from "./benchmark-flag";

describe("the Benchmarks switch", () => {
  it("is off unless it is exactly on or test (any case), so a typo or an empty value hides it", () => {
    expect(benchmarksMode(undefined)).toBe("off");
    expect(benchmarksMode(null)).toBe("off");
    expect(benchmarksMode("")).toBe("off");
    expect(benchmarksMode("off")).toBe("off");
    expect(benchmarksMode("true")).toBe("off");
    expect(benchmarksMode("1")).toBe("off");
    expect(benchmarksMode("onn")).toBe("off");
    expect(benchmarksMode("on")).toBe("on");
    expect(benchmarksMode(" ON ")).toBe("on");
    expect(benchmarksMode("test")).toBe("test");
    expect(benchmarksMode("Test")).toBe("test");
  });

  it("reads the allowlist as member numbers split on commas, spaces or semicolons, ignoring case and blanks", () => {
    expect(testMembers("ASSE3129,1043")).toEqual(["asse3129", "1043"]);
    expect(testMembers(" ASSE3129 , 1043 ;; ")).toEqual(["asse3129", "1043"]);
    expect(testMembers("")).toEqual([]);
    expect(testMembers(undefined)).toEqual([]);
  });

  it("shows nobody when off, everybody when on, and only the allowlist when testing", () => {
    const allowed = testMembers("ASSE3129,1043");
    expect(benchmarksVisible("off", "ASSE3129", allowed)).toBe(false);
    expect(benchmarksVisible("on", "ASSE9999", allowed)).toBe(true);
    expect(benchmarksVisible("on", null, [])).toBe(true);
    expect(benchmarksVisible("test", "ASSE3129", allowed)).toBe(true);
    expect(benchmarksVisible("test", "asse3129", allowed)).toBe(true);
    expect(benchmarksVisible("test", " 1043 ", allowed)).toBe(true);
    expect(benchmarksVisible("test", "ASSE3130", allowed)).toBe(false);
    expect(benchmarksVisible("test", "10430", allowed)).toBe(false);
    expect(benchmarksVisible("test", null, allowed)).toBe(false);
    expect(benchmarksVisible("test", "", allowed)).toBe(false);
    expect(benchmarksVisible("test", "ASSE3129", [])).toBe(false);
  });
});
