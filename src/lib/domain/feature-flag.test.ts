import { describe, expect, it } from "vitest";
import { featureMode, featureVisible, testMembers } from "./feature-flag";

describe("a feature that ships dark", () => {
  it("is off unless it is exactly on or test (any case), so a typo or an empty value hides it", () => {
    for (const raw of [undefined, null, "", "off", "true", "1", "onn", "yes"]) expect(featureMode(raw)).toBe("off");
    expect(featureMode("on")).toBe("on");
    expect(featureMode(" ON ")).toBe("on");
    expect(featureMode("test")).toBe("test");
    expect(featureMode("Test")).toBe("test");
  });

  it("reads the allowlist as member numbers split on commas, spaces or semicolons, ignoring case and blanks", () => {
    expect(testMembers("ASSE3129,1043")).toEqual(["asse3129", "1043"]);
    expect(testMembers(" ASSE3129 , 1043 ;; ")).toEqual(["asse3129", "1043"]);
    expect(testMembers("")).toEqual([]);
    expect(testMembers(undefined)).toEqual([]);
  });

  it("shows nobody when off, everybody when on, and only the allowlist when testing", () => {
    const allowed = testMembers("ASSE3129,1043");
    expect(featureVisible("off", "ASSE3129", allowed)).toBe(false);
    expect(featureVisible("on", "ASSE9999", allowed)).toBe(true);
    expect(featureVisible("on", null, [])).toBe(true);
    expect(featureVisible("test", "ASSE3129", allowed)).toBe(true);
    expect(featureVisible("test", "asse3129", allowed)).toBe(true);
    expect(featureVisible("test", " 1043 ", allowed)).toBe(true);
    expect(featureVisible("test", "ASSE3130", allowed)).toBe(false);
    expect(featureVisible("test", "10430", allowed)).toBe(false);
    expect(featureVisible("test", null, allowed)).toBe(false);
    expect(featureVisible("test", "", allowed)).toBe(false);
    expect(featureVisible("test", "ASSE3129", [])).toBe(false);
  });
});
