import { MAX_UPLOAD_BYTES } from "./limits";

// Shrinking a photo in the browser before it is sent (the photo design, section 2).
// The app host limits a request body to 4.5 MB, so a phone photo (3 to 8 MB, often more) is redrawn on a
// canvas: long edge 1600 px, JPEG at about 0.82, which lands at roughly 300 to 600 KB. A canvas carries no
// metadata, so the location never leaves the phone from an honest browser; the server re-encodes again
// and is the step we rely on. Nothing here touches the server or the page, so it can be tested on its own.

export const LONG_EDGE = 1600;
export const QUALITY = 0.82;
// The biggest file a member may pick; checked before anything is decoded.
export const MAX_CHOSEN_BYTES = 15 * 1024 * 1024;
// A little under the server's ceiling, so the caption and the other form fields still fit.
export const TARGET_BYTES = MAX_UPLOAD_BYTES - 128 * 1024;

// If the first try is still too big (a very detailed photo), step down: a lower quality, then a smaller photo.
const ATTEMPTS: readonly (readonly [edge: number, quality: number])[] = [
  [LONG_EDGE, QUALITY], [LONG_EDGE, 0.7], [LONG_EDGE, 0.55], [1280, 0.7], [1024, 0.6], [800, 0.6],
];

export type PrepareFailure = "heic" | "type" | "too_big" | "unreadable";
export class PhotoPrepareError extends Error {
  constructor(readonly code: PrepareFailure) {
    super(code);
    this.name = "PhotoPrepareError";
  }
}

// The size to draw at: the long edge no more than `edge`, never enlarged, in whole pixels.
export function fitWithin(width: number, height: number, edge: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!(longest > 0)) return { width: 1, height: 1 };
  const scale = Math.min(1, edge / longest);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type Decoded = { width: number; height: number; release(): void };
export type Deps = {
  decode(file: Blob): Promise<Decoded>;
  // Draws the picture at this size on a white ground (a PNG's see-through parts would turn black in a JPEG).
  encode(picture: Decoded, width: number, height: number, quality: number): Promise<Blob | null>;
};

const accepted = ["image/jpeg", "image/png", "image/webp"];

export async function downscalePhoto(file: Blob & { name?: string }, deps: Deps = browserDeps): Promise<Blob> {
  const type = (file.type ?? "").toLowerCase();
  if (type === "image/heic" || type === "image/heif" || /\.(heic|heif)$/i.test(file.name ?? "")) throw new PhotoPrepareError("heic");
  if (type !== "" && !accepted.includes(type)) throw new PhotoPrepareError("type");
  if (file.size > MAX_CHOSEN_BYTES) throw new PhotoPrepareError("too_big");

  let picture: Decoded;
  try { picture = await deps.decode(file); } catch { throw new PhotoPrepareError("unreadable"); }
  try {
    if (!(picture.width > 0 && picture.height > 0)) throw new PhotoPrepareError("unreadable");
    let produced = false;
    for (const [edge, quality] of ATTEMPTS) {
      const size = fitWithin(picture.width, picture.height, edge);
      const blob = await deps.encode(picture, size.width, size.height, quality);
      if (!blob || blob.size === 0) continue;
      produced = true;
      if (blob.size <= TARGET_BYTES) return blob;
    }
    throw new PhotoPrepareError(produced ? "too_big" : "unreadable");
  } finally {
    picture.release();
  }
}

// The real thing, in a browser. The photo's own orientation is applied as it is drawn.
const browserDeps: Deps = {
  async decode(file) {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return Object.assign({ width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }, { bitmap });
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return Object.assign({ width: image.naturalWidth, height: image.naturalHeight, release: () => {} }, { bitmap: image });
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  async encode(picture, width, height, quality) {
    const source = (picture as Decoded & { bitmap?: CanvasImageSource }).bitmap;
    if (!source) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, width, height);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  },
};
