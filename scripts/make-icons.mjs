import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../design/assets/ahp-logo.png", import.meta.url));
const output = new URL("../public/icons/", import.meta.url);
await mkdir(output, { recursive: true });

for (const [name, size, fraction] of [
  ["icon-192.png", 192, 0.7],
  ["icon-512.png", 512, 0.7],
  ["maskable-512.png", 512, 0.55],
  ["apple-touch-icon.png", 180, 0.7],
]) {
  const logo = await sharp(source).resize({ width: Math.round(size * fraction) }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: "#0E0F12" } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(fileURLToPath(new URL(name, output)));
  console.log(`Generated ${name} (${size}x${size}).`);
}
