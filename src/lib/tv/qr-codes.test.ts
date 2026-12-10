// @vitest-environment node
// The QR codes the gym TV shows are pictures in public/tv/. Scan each one and check it opens the right link, so a
// replaced picture can't quietly send members somewhere else.
import { readFile } from "node:fs/promises";
import path from "node:path";
import jsQR from "jsqr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

async function scan(file: string): Promise<string | null> {
  const { data, info } = await sharp(await readFile(path.join(process.cwd(), "public", "tv", file)))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height)?.data ?? null;
}

describe("gym TV QR codes", () => {
  it("the weekly challenge QR opens the Join page", async () => {
    expect(await scan("join-qr.png")).toBe("https://assetchallengerapp.vercel.app/join");
  });

  it("the Christmas party QR opens the RSVP page", async () => {
    expect(await scan("christmas-rsvp-qr.png")).toBe("https://assethp.notion.site/7f999925f0194759a7a3dcda8db14e77?pvs=105");
  });
});
