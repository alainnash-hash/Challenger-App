// @vitest-environment node
// The member's invite QR (Bring a friend v2, 17 Dec) is drawn on the server. Scan it back and check it opens their link.
import jsQR from "jsqr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { inviteQrSvg } from "./qr";

async function scan(svg: string): Promise<string | null> {
  const { data, info } = await sharp(Buffer.from(svg)).resize(480).flatten({ background: "#ffffff" }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height)?.data ?? null;
}

describe("inviteQrSvg", () => {
  it("draws a QR that scans back to the member's link", async () => {
    const url = "https://assetchallengerapp.vercel.app/r/ABCDEFGH";
    const svg = await inviteQrSvg(url);
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
    expect(await scan(svg)).toBe(url);
  });
  it("carries no script or outside reference", async () => {
    const svg = await inviteQrSvg("https://x.test/r/ABCDEFGH");
    expect(svg).not.toMatch(/<script|href=|xlink:/i);
  });
});
