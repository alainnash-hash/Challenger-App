// The "Last week" story image (Nash, 4 Dec: the recap "they can share the image
// to their story and tag us ... really aesthetically good like the spotify
// screenshots"). 1080×1920, drawn on the phone from the member's own recap;
// nothing is uploaded. The background is /story/recap-bg.jpg when it exists
// (Nash's Firefly art, no text on it), else a placeholder gradient. Text stays
// inside Instagram's safe area (clear of the top 220px and bottom 240px).

export type RecapStory = {
  weekStart: string; days: boolean[]; visits: number; target: number; streak: number; points: number;
  missionsDone?: number; headline: string;
};

const W = 1080, H = 1920;
const lime = "#C8F04B", ink = "#0E0F12", white = "#FFFFFF";
const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const addDays = (value: string, days: number) => new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000);
const numbers = new Intl.NumberFormat("en-AU");

function load(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// The app's own fonts (next/font gives them generated family names).
function fontFamily(variable: string, fallback: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value ? `${value}, ${fallback}` : fallback;
}

function cover(ctx: CanvasRenderingContext2D, image: HTMLImageElement) {
  const scale = Math.max(W / image.width, H / image.height);
  const w = image.width * scale, h = image.height * scale;
  ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h);
}

// Placeholder until the Firefly background arrives: liquid colour on deep navy.
function placeholder(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = "#071A2B";
  ctx.fillRect(0, 0, W, H);
  const blob = (x: number, y: number, r: number, colour: string) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, colour);
    g.addColorStop(1, "rgba(7,26,43,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  blob(180, 260, 760, "rgba(31,140,160,0.85)");
  blob(980, 820, 640, "rgba(200,240,75,0.55)");
  blob(120, 1500, 720, "rgba(255,111,97,0.6)");
  blob(900, 1800, 560, "rgba(44,110,158,0.8)");
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// Wraps text to a width; returns the lines.
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function drawRecapStory(recap: RecapStory): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas");
  await document.fonts?.ready;
  const display = fontFamily("--font-space-grotesk", "sans-serif");
  const body = fontFamily("--font-inter", "sans-serif");

  const [background, logo] = await Promise.all([load("/story/recap-bg.jpg"), load("/ahp-logo.png")]);
  if (background) cover(ctx, background); else placeholder(ctx);
  // A soft shade so white type reads on any background.
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, "rgba(0,0,0,0.25)");
  shade.addColorStop(0.5, "rgba(0,0,0,0.05)");
  shade.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  const left = 96;
  ctx.textBaseline = "alphabetic";

  // Top: the gym and the week.
  if (logo) ctx.drawImage(logo, left, 236, 150, 150 * (logo.height / logo.width));
  ctx.fillStyle = white;
  ctx.textAlign = "right";
  ctx.font = `600 40px ${body}`;
  ctx.fillText("Last week", W - left, 290);
  ctx.globalAlpha = 0.8;
  ctx.font = `500 34px ${body}`;
  ctx.fillText(`${shortDate.format(addDays(recap.weekStart, 0))} – ${shortDate.format(addDays(recap.weekStart, 6))}`, W - left, 340);
  ctx.globalAlpha = 1;

  // The headline: the one true, kind line.
  ctx.textAlign = "left";
  ctx.font = `700 92px ${display}`;
  const lines = wrap(ctx, recap.headline, W - left * 2).slice(0, 3);
  lines.forEach((line, index) => ctx.fillText(line, left, 540 + index * 96));

  // The hero number.
  const heroY = 540 + (lines.length - 1) * 96 + 380;
  ctx.font = `700 380px ${display}`;
  ctx.fillStyle = lime;
  const visits = numbers.format(recap.visits);
  ctx.fillText(visits, left - 12, heroY);
  const heroWidth = ctx.measureText(visits).width;
  ctx.fillStyle = white;
  ctx.font = `700 72px ${display}`;
  ctx.fillText(recap.visits === 1 ? "visit" : "visits", left + heroWidth + 24, heroY - 40);

  // The week, day by day.
  const dayY = heroY + 80, size = 96, gap = (W - left * 2 - size * 7) / 6;
  ["M", "T", "W", "T", "F", "S", "S"].forEach((letter, index) => {
    const x = left + index * (size + gap);
    const on = recap.days[index];
    ctx.beginPath();
    ctx.arc(x + size / 2, dayY + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = on ? lime : "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.fillStyle = on ? ink : "rgba(255,255,255,0.75)";
    ctx.font = `700 38px ${body}`;
    ctx.textAlign = "center";
    ctx.fillText(letter, x + size / 2, dayY + size / 2 + 13);
  });
  ctx.textAlign = "left";

  // Three numbers worth sharing.
  const tiles = [
    { value: `${recap.points > 0 ? "+" : ""}${numbers.format(recap.points)}`, label: "points" },
    recap.streak > 0 ? { value: numbers.format(recap.streak), label: recap.streak === 1 ? "week streak" : "week streak" } : null,
    recap.missionsDone !== undefined ? { value: numbers.format(recap.missionsDone), label: recap.missionsDone === 1 ? "mission" : "missions" } : null,
  ].filter((tile): tile is { value: string; label: string } => tile !== null);
  const tileY = dayY + size + 48, tileGap = 24, tileW = (W - left * 2 - tileGap * (tiles.length - 1)) / tiles.length, tileH = 190;
  tiles.forEach((tile, index) => {
    const x = left + index * (tileW + tileGap);
    roundRect(ctx, x, tileY, tileW, tileH, 36);
    ctx.fillStyle = "rgba(10,20,30,0.45)";
    ctx.fill();
    ctx.fillStyle = white;
    ctx.font = `700 84px ${display}`;
    ctx.fillText(tile.value, x + 32, tileY + 108);
    ctx.globalAlpha = 0.8;
    ctx.font = `500 34px ${body}`;
    ctx.fillText(tile.label, x + 32, tileY + 162);
    ctx.globalAlpha = 1;
  });

  // Bottom: the tag.
  ctx.fillStyle = white;
  ctx.font = `700 56px ${display}`;
  ctx.fillText("@assethp", left, H - 330);
  ctx.globalAlpha = 0.8;
  ctx.font = `500 34px ${body}`;
  ctx.fillText("Asset Health & Performance", left, H - 280);
  ctx.globalAlpha = 1;

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("No image"))), "image/png"));
}

// Hands the image to the phone's share sheet (Instagram is one of its
// choices); where a browser can't share files, it downloads instead.
export async function shareImage(blob: Blob, name: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: "image/png" });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      return "shared";
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    throw error;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return "saved";
}
