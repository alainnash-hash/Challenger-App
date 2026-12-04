import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Scripted edits have twice dropped the backslash from a regex (\d became d),
// once breaking Home for every linked member. This fails if any regex literal
// in src has a bare d, s or w followed by a quantifier.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("regex literals", () => {
  it("keep their backslashes", () => {
    const bad: string[] = [];
    for (const file of files(path.resolve(process.cwd(), "src"))) {
      readFileSync(file, "utf8").split(/\r?\n/).forEach((line, index) => {
        if (!/\.regex\(\/|\/\^/.test(line) || line.includes("regex-guard")) return;
        if (/(^|[^\\A-Za-z])[dsw](\{\d|\+|\*)/.test(line.slice(line.search(/\.regex\(\/|\/\^/)))) bad.push(`${path.relative(process.cwd(), file)}:${index + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
