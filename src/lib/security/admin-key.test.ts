import { describe, expect, it } from "vitest";
import { adminKeyMatches } from "./admin-key";

const key = "fixture-admin-key-not-real-0123456789abcdef";

describe("dashboard admin key", () => {
  it("accepts only the exact bearer key", () => {
    expect(adminKeyMatches(`Bearer ${key}`, key)).toBe(true);
    expect(adminKeyMatches(`Bearer ${key}x`, key)).toBe(false);
    expect(adminKeyMatches(`bearer ${key}`, key)).toBe(false);
    expect(adminKeyMatches(key, key)).toBe(false);
    expect(adminKeyMatches(null, key)).toBe(false);
  });
  it("never matches when the key is missing or too short", () => {
    expect(adminKeyMatches("Bearer ", undefined)).toBe(false);
    expect(adminKeyMatches("Bearer short", "short")).toBe(false);
  });
});
