import { describe, expect, it } from "vitest";
import { ttlCache } from "./ttl-cache";

describe("ttlCache", () => {
  it("holds a value until its time is up, then forgets it", () => {
    let clock = 1_000;
    const cache = ttlCache<string>(60_000, () => clock);
    expect(cache.get()).toBeUndefined();
    cache.set("Australia/Sydney");
    clock += 59_999;
    expect(cache.get()).toBe("Australia/Sydney");
    clock += 1;
    expect(cache.get()).toBeUndefined();
  });

  it("starts the clock again when a new value is set, and can be cleared", () => {
    let clock = 0;
    const cache = ttlCache<number>(10, () => clock);
    cache.set(1);
    clock = 9;
    cache.set(2);
    clock = 18;
    expect(cache.get()).toBe(2);
    cache.clear();
    expect(cache.get()).toBeUndefined();
  });
});
