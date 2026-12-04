import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { recapBackground } from "./recap-story";

describe("recap story backgrounds", () => {
  it("moves on one each week, the same for everyone, and every file exists", () => {
    const weeks = Array.from({ length: 7 }, (_, index) => new Date(Date.UTC(2026, 11, 7 + index * 7)).toISOString().slice(0, 10));
    const picks = weeks.map(recapBackground);
    expect(new Set(picks).size).toBe(7);
    expect(recapBackground("2026-12-07")).toBe(recapBackground("2026-12-07"));
    for (const pick of picks) expect(existsSync(path.join(process.cwd(), "public", pick))).toBe(true);
  });
});
