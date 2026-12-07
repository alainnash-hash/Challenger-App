// Welcome splash: the AHP logo as two images, the "A" mark (with the swoosh) and the ASSET wordmark,
// so they can appear one after the other. The small HEALTH AND PERFORMANCE line is left out.
// Usage: node scripts/welcome/split-logo.mjs   (reads public/ahp-logo.png, writes public/welcome/mark.png and wordmark.png)
import sharp from "sharp";

const SRC = "public/ahp-logo.png";
// Rows in the 480x380 source: the mark is 0-250, the wordmark 284-357, the small line 365 on.
const parts = { mark: { top: 0, height: 252 }, wordmark: { top: 282, height: 78 } };
const { width } = await sharp(SRC).metadata();
for (const [name, rows] of Object.entries(parts)) {
  const out = `public/welcome/${name}.png`;
  const cut = await sharp(SRC).extract({ left: 0, top: rows.top, width, height: rows.height }).png().toBuffer();
  const info = await sharp(cut).trim({ threshold: 1 }).png({ compressionLevel: 9 }).toFile(out);
  console.log(out, `${info.width}x${info.height}`, `${(info.size / 1024).toFixed(1)} KB`);
}
