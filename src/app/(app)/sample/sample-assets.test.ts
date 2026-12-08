// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const page = readFileSync(join(root, "src/app/(app)/sample/page.tsx"), "utf8");

describe("sample page images", () => {
  it("points only at images that exist", () => {
    const used = [...new Set(page.match(/\/sample\/[a-z0-9-]+\.(?:jpg|png|svg)/g) ?? [])];
    expect(used.length).toBeGreaterThan(0);
    for (const src of used) expect(existsSync(join(root, "public", src)), src).toBe(true);
  });

  // Nash, 8 Dec: "jess on the leg press is stock photo remove it".
  it("no longer ships the stock leg-press photo", () => {
    expect(existsSync(join(root, "public/sample/member-photo.jpg"))).toBe(false);
    expect(page).not.toMatch(/member-photo|leg press/i);
  });
});
