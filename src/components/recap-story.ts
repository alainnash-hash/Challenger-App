// The "Last week" story image (Nash, 4 Dec: the recap "they can share the image
// to their story and tag us ... really aesthetically good like the spotify
// screenshots"). 1080×1920, drawn on the phone from the member's own recap;
// nothing is uploaded. Layout after Nash's Wrapped references (pattern only):
// glowing art across the top with the gym's mark in a dark circle, then the
// numbers in two columns on near-black. The art is Nash's Firefly set in
// Asset and summer colours (public/story/recap-bg-1..7.jpg), one per week, the
// same for everyone that week.

export type RecapStory = {
  weekStart: string; days: boolean[]; visits: number; target: number; streak: number; points: number;
  missionsDone?: number; headline: string;
};

const W = 1080, H = 1920;
const lime = "#C8F04B", dim = "rgba(200,240,75,0.72)", charcoal = "#0D0D0D";
const BACKGROUNDS = 7;
const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const addDays = (value: string, days: number) => new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000);
const numbers = new Intl.NumberFormat("en-AU");

// Which background a week gets: every week moves on one, so a member never
// posts the same art two weeks running.
export function recapBackground(weekStart: string) {
  const week = Math.floor(Date.parse(`${weekStart}T00:00:00Z`) / (7 * 86_400_000));
  return `/story/recap-bg-${(((week % BACKGROUNDS) + BACKGROUNDS) % BACKGROUNDS) + 1}.jpg`;
}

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

  const [background, logo] = await Promise.all([load(recapBackground(recap.weekStart)), load("/ahp-logo.png")]);
  ctx.fillStyle = charcoal;
  ctx.fillRect(0, 0, W, H);
  if (background) cover(ctx, background);

  // The gym's mark in a dark circle over the art (where Wrapped puts the cover).
  const cx = W / 2, cy = 430, r = 210;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 60;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = charcoal;
  ctx.fill();
  ctx.restore();
  if (logo) {
    const w = 250, h = w * (logo.height / logo.width);
    ctx.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
  }

  const left = 84, right = 560, width = W - left * 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const label = (text: string, x: number, y: number) => { ctx.fillStyle = dim; ctx.font = `500 38px ${body}`; ctx.fillText(text, x, y); };
  const value = (text: string, x: number, y: number, size = 92) => { ctx.fillStyle = lime; ctx.font = `700 ${size}px ${display}`; ctx.fillText(text, x, y); };

  // The week and its one true, kind line.
  let y = 1000;
  label(`Last week · ${shortDate.format(addDays(recap.weekStart, 0))} – ${shortDate.format(addDays(recap.weekStart, 6))}`, left, y);
  ctx.font = `700 84px ${display}`;
  const lines = wrap(ctx, recap.headline, width).slice(0, 2);
  ctx.fillStyle = lime;
  lines.forEach((line, index) => ctx.fillText(line, left, y + 100 + index * 88));
  y += 100 + (lines.length - 1) * 88;

  // Two columns, label over value.
  const pairs: [string, string][] = [
    ["Visits", numbers.format(recap.visits)],
    ["Points", `${recap.points > 0 ? "+" : ""}${numbers.format(recap.points)}`],
    ...(recap.streak > 0 ? [["Streak", `${numbers.format(recap.streak)} ${recap.streak === 1 ? "week" : "weeks"}`] as [string, string]] : []),
    ...(recap.missionsDone !== undefined ? [["Missions", numbers.format(recap.missionsDone)] as [string, string]] : []),
  ];
  for (let index = 0; index < pairs.length; index += 2) {
    y += 150;
    pairs.slice(index, index + 2).forEach(([name, amount], column) => {
      const x = column === 0 ? left : right;
      label(name, x, y);
      value(amount, x, y + 100);
    });
    y += 100;
  }

  // The week, day by day, while there's room above the footer.
  if (y + 220 <= H - 170) {
    y += 130;
    label("Days", left, y);
    const size = 72, gap = (width - size * 7) / 6;
    ["M", "T", "W", "T", "F", "S", "S"].forEach((letter, index) => {
      const x = left + index * (size + gap), on = recap.days[index];
      ctx.beginPath();
      ctx.arc(x + size / 2, y + 40 + size / 2, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = on ? lime : "rgba(255,255,255,0.1)";
      ctx.fill();
      ctx.fillStyle = on ? charcoal : "rgba(255,255,255,0.5)";
      ctx.font = `700 30px ${body}`;
      ctx.textAlign = "center";
      ctx.fillText(letter, x + size / 2, y + 40 + size / 2 + 11);
      ctx.textAlign = "left";
    });
  }

  // Footer: the tag and the season hashtag (Nash, 4 Dec: #summersurvivor; the handle stays @assethp).
  ctx.fillStyle = lime;
  ctx.font = `700 52px ${display}`;
  ctx.fillText("@assethp", left, H - 110);
  ctx.fillStyle = dim;
  ctx.font = `500 34px ${body}`;
  ctx.fillText("#summersurvivor", left, H - 62);
  ctx.textAlign = "right";
  ctx.font = `500 34px ${body}`;
  ctx.fillStyle = dim;
  ctx.fillText("Asset Health & Performance", W - left, H - 112);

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
