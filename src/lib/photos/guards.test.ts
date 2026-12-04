// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCsp } from "@/lib/security/csp";

// Source-text guards for the photo rules (they fail at review time if someone breaks a rule by accident):
// metadata is never kept, only one module talks to Storage, members are never handed a Storage address,
// and the browser's content-security policy still only allows this app's own images and connections.
const root = path.resolve(process.cwd(), "src");
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}
const sources = walk(root)
  .filter((file) => /\.(ts|tsx)$/.test(file) && !/\.test\.(ts|tsx)$/.test(file))
  .map((file) => ({ file: path.relative(process.cwd(), file).replace(/\\/g, "/"), text: readFileSync(file, "utf8") }));
const filesWith = (pattern: RegExp) => sources.filter((source) => pattern.test(source.text)).map((source) => source.file);

describe("photo source guards", () => {
  it("nothing keeps a photo's metadata: no withMetadata, keepMetadata, withExif, withIccProfile, withXmp or keep* call anywhere", () => {
    expect(filesWith(/\.(withMetadata|keepMetadata|withExif|withExifMerge|withIccProfile|withXmp|keepExif|keepXmp|keepIccProfile)\s*\(/)).toEqual([]);
  });
  it("sharp is imported only by the one image-processing module", () => {
    expect(filesWith(/from\s+["']sharp["']|require\(["']sharp["']\)/)).toEqual(["src/lib/photos/process.ts"]);
  });
  it("only the storage module talks to Storage (upload, download, remove, signed or public URLs, the bucket's name)", () => {
    expect(filesWith(/\.storage\b|createSignedUrl|createSignedUploadUrl|getPublicUrl/)).toEqual(["src/lib/photos/storage.ts"]);
    expect(filesWith(/community-photos/)).toEqual(["src/lib/photos/limits.ts"]);
  });
  it("no code builds or returns a Storage address, and the viewing route never redirects", () => {
    expect(filesWith(/storage\/v1/)).toEqual([]);
    const serve = sources.find((source) => source.file === "src/lib/photos/serve.ts")!.text;
    expect(serve).not.toMatch(/redirect|Location|createSignedUrl/);
  });
  it("every photo reaches a member only through the viewing route: the feed's photo address is a same-origin path", () => {
    const upload = sources.find((source) => source.file === "src/lib/photos/upload.ts")!.text;
    expect(upload).toContain("`/api/community/photo/${photoId}`");
    expect(upload).not.toMatch(/https?:\/\//);
  });
  it("the content-security policy is unchanged: images and connections only from this app (plus blob and data for previews)", () => {
    const csp = buildCsp({ nonce: "n", dev: false, https: true });
    expect(csp).toContain("img-src 'self' blob: data:");
    expect(csp).toContain("connect-src 'self'");
    expect(csp.toLowerCase()).not.toContain("supabase");
  });
  it("the originals are never written: the upload handler does not write files and the processing module has no file or storage calls", () => {
    const upload = sources.find((source) => source.file === "src/lib/photos/upload.ts")!.text;
    const process_ = sources.find((source) => source.file === "src/lib/photos/process.ts")!.text;
    for (const text of [upload, process_]) expect(text).not.toMatch(/node:fs|writeFile|createWriteStream|\.toFile\(/);
  });
  it("the daily clean-up is on the schedule: vercel.json runs the photo purge once a day, next to the weekly award run, and both routes exist", () => {
    const config = JSON.parse(readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(config.crons.map((cron) => cron.path).sort()).toEqual(["/api/cron/photo-purge", "/api/cron/week-bonus"]);
    for (const cron of config.crons) {
      expect(cron.schedule).toMatch(/^\d+ \d+ \* \* \*$/);
      expect(walk(root).some((file) => file.replace(/\\/g, "/").endsWith(`${cron.path}/route.ts`))).toBe(true);
    }
  });
});
