import "server-only";

import sharp, { type Metadata } from "sharp";
import { FULL_EDGE, MAX_INPUT_PIXELS, MAX_STORED_BYTES, MAX_UPLOAD_BYTES, PROFILE_EDGE, THUMB_EDGE } from "./limits";

// The ONE place a member's photo is turned into what we store. It reads the upload into memory,
// re-encodes it, and drops it: the original is never written anywhere. sharp removes all metadata
// (EXIF, GPS, XMP, ICC, PNG text) unless asked to keep it, and nothing here asks. Do not call
// withMetadata(), keepMetadata() or similar: a test fails if they appear in the source.
// The pixels are rotated by the photo's own orientation first, so it is not saved sideways.
export type PhotoErrorCode = "unsupported_type" | "too_large" | "too_many_pixels" | "corrupt" | "animated";
export class PhotoError extends Error {
  constructor(readonly code: PhotoErrorCode, readonly reason?: string) {
    super(code);
  }
}
export type ProcessedPhoto = { full: Buffer; thumb: Buffer; width: number; height: number };

sharp.cache(false);

type Kind = "jpeg" | "png" | "webp" | "heic";
// By the file's own first bytes, never by its name or the type the browser claimed.
function sniff(input: Buffer): Kind | null {
  if (input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return "jpeg";
  if (input.length >= 8 && input.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (input.length >= 12 && input.subarray(0, 4).toString("latin1") === "RIFF" && input.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (input.length >= 12 && input.subarray(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(input.subarray(8, 12).toString("latin1"))) return "heic";
  return null;
}

const options = { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" as const };
const classify = (error: unknown): PhotoError =>
  new PhotoError(/pixel limit|exceeds pixel/i.test(error instanceof Error ? error.message : "") ? "too_many_pixels" : "corrupt");

async function render(input: Buffer, edge: number, quality: number) {
  return sharp(input, options)
    .rotate()
    .toColourspace("srgb")
    .flatten({ background: "#ffffff" })
    .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality, progressive: true })
    .toBuffer({ resolveWithObject: true });
}

// The checks every upload passes before any re-encoding: size, real type by its bytes, pixel count, one frame.
async function checkInput(input: Buffer): Promise<void> {
  if (input.length === 0) throw new PhotoError("corrupt");
  if (input.length > MAX_UPLOAD_BYTES) throw new PhotoError("too_large");
  const kind = sniff(input);
  if (kind === "heic") throw new PhotoError("unsupported_type", "heic");
  if (!kind) throw new PhotoError("unsupported_type");

  let metadata: Metadata;
  try {
    metadata = await sharp(input, options).metadata();
  } catch (error) {
    throw classify(error);
  }
  if (!metadata.width || !metadata.height) throw new PhotoError("corrupt");
  if (metadata.width * metadata.height > MAX_INPUT_PIXELS) throw new PhotoError("too_many_pixels");
  if ((metadata.pages ?? 1) > 1) throw new PhotoError("animated");
}

export async function processPhoto(input: Buffer): Promise<ProcessedPhoto> {
  await checkInput(input);
  try {
    let rendered = await render(input, FULL_EDGE, 80);
    // Rare, very detailed photos: lower the quality until it fits the bucket's limit.
    for (const quality of [65, 50]) {
      if (rendered.data.length <= MAX_STORED_BYTES) break;
      rendered = await render(input, FULL_EDGE, quality);
    }
    if (rendered.data.length > MAX_STORED_BYTES) throw new PhotoError("too_large");
    const thumb = await render(input, THUMB_EDGE, 75);
    return { full: rendered.data, thumb: thumb.data, width: rendered.info.width, height: rendered.info.height };
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw classify(error);
  }
}

// A profile photo: the same checks, then one square crop from the middle, PROFILE_EDGE on each side. Metadata goes the
// same way as above (nothing asks to keep it).
export async function processAvatar(input: Buffer): Promise<Buffer> {
  await checkInput(input);
  try {
    const { data } = await sharp(input, options)
      .rotate()
      .toColourspace("srgb")
      .flatten({ background: "#ffffff" })
      .resize({ width: PROFILE_EDGE, height: PROFILE_EDGE, fit: "cover", position: "attention" })
      .jpeg({ quality: 82, progressive: true })
      .toBuffer({ resolveWithObject: true });
    if (data.length > MAX_STORED_BYTES) throw new PhotoError("too_large");
    return data;
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw classify(error);
  }
}
