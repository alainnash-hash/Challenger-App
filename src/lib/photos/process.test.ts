// @vitest-environment node
import { deflateSync, crc32 } from "node:zlib";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { MAX_STORED_BYTES, MAX_UPLOAD_BYTES } from "./limits";
import { PhotoError, processPhoto, type ProcessedPhoto } from "./process";

// Synthetic fixtures only, built here (no real photos, no member data). Every metadata field we plant carries a
// SENTINEL string or an odd date, so a leak is visible to a plain byte search as well as to a parser.
const SENTINELS = ["SENTINEL-MAKE-9F3", "SENTINEL-MODEL-7B2", "SENTINEL-DESC-1", "SENTINEL-COPY-5", "SENTINEL-XMP-4", "SENTINEL-IPTC-2", "SENTINEL-COMMENT-3", "SENTINEL-PNGTEXT-8", "SENTINEL-ITXT-6", "1999:09:09"];
const solid = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: { r: 200, g: 120, b: 60, alpha: 1 } } });

const exif = {
  IFD0: { Make: "SENTINEL-MAKE-9F3", Model: "SENTINEL-MODEL-7B2", ImageDescription: "SENTINEL-DESC-1", Copyright: "SENTINEL-COPY-5" },
  // GPS block: a hemisphere, a position and a date stamp (the date is plain text, so it can be found in the bytes).
  IFD3: { GPSLatitudeRef: "S", GPSLatitude: "37/1 48/1 30/1", GPSLongitudeRef: "E", GPSLongitude: "144/1 57/1 0/1", GPSDateStamp: "1999:09:09" },
};

// Put a JPEG marker segment right after the start-of-image marker.
function addJpegSegment(jpeg: Buffer, marker: number, payload: Buffer): Buffer {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, marker]), length, payload, jpeg.subarray(2)]);
}
const jpegWithEverything = async () => {
  let jpeg: Buffer = await solid(64, 48).jpeg().withExif(exif).toBuffer();
  jpeg = addJpegSegment(jpeg, 0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>SENTINEL-XMP-4</x:xmpmeta>", "latin1"));
  jpeg = addJpegSegment(jpeg, 0xed, Buffer.from("Photoshop 3.0\0SENTINEL-IPTC-2", "latin1"));
  return addJpegSegment(jpeg, 0xfe, Buffer.from("SENTINEL-COMMENT-3", "latin1"));
};

// PNG chunks are length, type, data, CRC; insert text and EXIF chunks before IEND.
function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}
const pngWithEverything = async () => {
  const png = await solid(64, 48).png().toBuffer();
  const iend = png.length - 12;
  return Buffer.concat([png.subarray(0, iend),
    pngChunk("tEXt", Buffer.from("Comment\0SENTINEL-PNGTEXT-8", "latin1")),
    pngChunk("iTXt", Buffer.from("XML:com.adobe.xmp\0\0\0\0\0SENTINEL-ITXT-6", "latin1")),
    pngChunk("eXIf", await sharp({ create: { width: 2, height: 2, channels: 3, background: "#000" } }).jpeg().withExif(exif).toBuffer().then((jpeg) => jpeg.subarray(jpeg.indexOf(Buffer.from("Exif\0\0")) + 6, jpeg.indexOf(Buffer.from("Exif\0\0")) + 6 + 200))),
    png.subarray(iend)]);
};

// The marker segments of a JPEG, up to the start of the picture data.
function jpegSegments(jpeg: Buffer): number[] {
  const markers: number[] = [];
  let at = 2;
  while (at < jpeg.length - 4) {
    if (jpeg[at] !== 0xff) break;
    const marker = jpeg[at + 1]!;
    markers.push(marker);
    if (marker === 0xda) break;
    at += 2 + jpeg.readUInt16BE(at + 2);
  }
  return markers;
}

// "Clean" = it is a JPEG, it has no segment that can carry metadata (only a JFIF header at most: no EXIF/XMP/ICC/IPTC
// application segments, no comments), sharp sees no metadata blocks, and none of our planted strings is in the bytes.
async function expectClean(out: Buffer) {
  expect(out[0]).toBe(0xff);
  expect(out[1]).toBe(0xd8);
  const markers = jpegSegments(out);
  const carriers = markers.filter((marker) => (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe);
  expect(carriers, `metadata segments in output: ${carriers.map((m) => m.toString(16)).join(",")}`).toEqual([]);
  const meta = await sharp(out).metadata();
  expect(meta.format).toBe("jpeg");
  expect(meta.exif).toBeUndefined();
  expect(meta.xmp).toBeUndefined();
  expect(meta.iptc).toBeUndefined();
  expect(meta.icc).toBeUndefined();
  expect(meta.orientation).toBeUndefined();
  const text = out.toString("latin1");
  for (const sentinel of SENTINELS) expect(text, sentinel).not.toContain(sentinel);
  for (const needle of ["Exif", "ns.adobe.com", "Photoshop", "tEXt", "iTXt", "eXIf", "GPS"]) expect(text, needle).not.toContain(needle);
}
const expectBothClean = async (photo: ProcessedPhoto) => { await expectClean(photo.full); await expectClean(photo.thumb); };

describe("the fixtures really carry what we claim to strip (so a clean result means something)", () => {
  it("the JPEG fixture holds EXIF with GPS, XMP, IPTC and a comment; the PNG holds text and EXIF chunks", async () => {
    const jpeg = await jpegWithEverything();
    const text = jpeg.toString("latin1");
    for (const sentinel of ["SENTINEL-MAKE-9F3", "SENTINEL-MODEL-7B2", "SENTINEL-DESC-1", "SENTINEL-COPY-5", "SENTINEL-XMP-4", "SENTINEL-IPTC-2", "SENTINEL-COMMENT-3", "1999:09:09"]) expect(text, sentinel).toContain(sentinel);
    expect((await sharp(jpeg).metadata()).exif?.length).toBeGreaterThan(100);
    const png = (await pngWithEverything()).toString("latin1");
    for (const sentinel of ["SENTINEL-PNGTEXT-8", "SENTINEL-ITXT-6", "eXIf"]) expect(png, sentinel).toContain(sentinel);
  });
});

describe("processPhoto: metadata never survives", () => {
  it("a JPEG with EXIF, GPS, XMP, IPTC and a comment comes out clean (display copy and thumbnail)", async () => {
    await expectBothClean(await processPhoto(await jpegWithEverything()));
  });
  it("a PNG with text and EXIF chunks comes out clean", async () => {
    await expectBothClean(await processPhoto(await pngWithEverything()));
  });
  it("a WebP with EXIF comes out clean", async () => {
    await expectBothClean(await processPhoto(await solid(64, 48).webp().withExif(exif).toBuffer()));
  });
  it("a JPEG with an embedded colour profile comes out clean (and as sRGB)", async () => {
    await expectBothClean(await processPhoto(await solid(64, 48).jpeg().withIccProfile("p3").toBuffer()));
  });
  it("a JPEG with a GPS-only block is clean", async () => {
    await expectBothClean(await processPhoto(await solid(64, 48).jpeg().withExif({ IFD3: exif.IFD3 }).toBuffer()));
  });
  it("a JPEG followed by script text is re-encoded: nothing of the extra bytes survives", async () => {
    const polyglot = Buffer.concat([await solid(64, 48).jpeg().toBuffer(), Buffer.from("<script>alert(1)</script>SENTINEL-COMMENT-3", "latin1")]);
    const photo = await processPhoto(polyglot);
    expect(photo.full.toString("latin1")).not.toContain("<script");
    await expectBothClean(photo);
  });
});

describe("processPhoto: the picture", () => {
  it("applies the photo's own orientation, then forgets it (an 80x40 photo marked 'rotate 90' is 40x80)", async () => {
    const rotated = await solid(80, 40).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(rotated).metadata()).orientation).toBe(6);
    const photo = await processPhoto(rotated);
    expect([photo.width, photo.height]).toEqual([40, 80]);
    await expectBothClean(photo);
  });
  it("shrinks a big photo to 1080 px on the long edge and a thumbnail to 480, keeping the shape", async () => {
    const photo = await processPhoto(await solid(3000, 2000).jpeg().toBuffer());
    expect([photo.width, photo.height]).toEqual([1080, 720]);
    const thumb = await sharp(photo.thumb).metadata();
    expect([thumb.width, thumb.height]).toEqual([480, 320]);
  });
  it("never enlarges a small photo", async () => {
    const photo = await processPhoto(await solid(64, 48).jpeg().toBuffer());
    expect([photo.width, photo.height]).toEqual([64, 48]);
  });
  it("always stores progressive JPEG under the bucket's 1 MB limit, from a JPEG, PNG or WebP", async () => {
    for (const input of [await solid(2400, 1600).jpeg().toBuffer(), await solid(900, 600).png().toBuffer(), await solid(900, 600).webp().toBuffer()]) {
      const photo = await processPhoto(input);
      expect(photo.full.length).toBeLessThanOrEqual(MAX_STORED_BYTES);
      expect((await sharp(photo.full).metadata()).isProgressive).toBe(true);
      expect((await sharp(photo.full).metadata()).format).toBe("jpeg");
    }
  });
  it("flattens transparency onto white (no alpha channel, and a see-through pixel comes out white, not black)", async () => {
    const clear = sharp({ create: { width: 64, height: 48, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
    const photo = await processPhoto(await clear.png().toBuffer());
    expect((await sharp(photo.full).metadata()).hasAlpha).toBe(false);
    for (const copy of [photo.full, photo.thumb]) {
      const { data } = await sharp(copy).raw().toBuffer({ resolveWithObject: true });
      expect([data[0], data[1], data[2]].every((channel) => channel! > 240)).toBe(true);
    }
  });
  it("a very detailed photo either fits the 1 MB limit (lower quality) or is refused as too_large, never stored over it", async () => {
    const noise = Buffer.alloc(1600 * 1200 * 3);
    for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 2654435761) >>> 24;
    const input = await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).jpeg({ quality: 70 }).toBuffer();
    if (input.length > MAX_UPLOAD_BYTES) return;
    try {
      expect((await processPhoto(input)).full.length).toBeLessThanOrEqual(MAX_STORED_BYTES);
    } catch (error) {
      expect(error).toBeInstanceOf(PhotoError);
      expect((error as PhotoError).code).toBe("too_large");
    }
  });
});

const refused = async (input: Buffer) => {
  try { await processPhoto(input); } catch (error) { return error as PhotoError; }
  throw new Error("expected the photo to be refused");
};
describe("processPhoto: what it refuses", () => {
  let heic: Buffer;
  beforeAll(() => { heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic", "latin1"), Buffer.alloc(40)]); });
  it("HEIC is refused with the reason, so the screen can say 'choose a JPEG or PNG'", async () => {
    const error = await refused(heic);
    expect(error).toBeInstanceOf(PhotoError);
    expect([error.code, error.reason]).toEqual(["unsupported_type", "heic"]);
  });
  it("GIF, SVG, PDF, plain text and random bytes are refused as unsupported (by their first bytes, not their name)", async () => {
    for (const input of [Buffer.from("GIF89a\x01\x00\x01\x00", "latin1"), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'),
      Buffer.from("%PDF-1.4 ..."), Buffer.from("just some text"), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])]) {
      expect((await refused(input)).code).toBe("unsupported_type");
    }
  });
  it("an empty file or a JPEG cut off after its first bytes is corrupt", async () => {
    expect((await refused(Buffer.alloc(0))).code).toBe("corrupt");
    expect((await refused((await solid(200, 200).jpeg().toBuffer()).subarray(0, 30))).code).toBe("corrupt");
  });
  it("more than 4 MB is too_large before any decoding", async () => {
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(MAX_UPLOAD_BYTES)]);
    expect((await refused(big)).code).toBe("too_large");
  });
  it("a tiny file that decodes to over 40 megapixels (a decompression bomb) is refused before it is decoded", async () => {
    const side = 7000;
    const header = Buffer.alloc(13);
    header.writeUInt32BE(side, 0); header.writeUInt32BE(side, 4); header[8] = 8; header[9] = 0; // 8-bit greyscale
    const rows = Buffer.alloc((side + 1) * side); // every row: filter byte 0, then zeros
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", header), pngChunk("IDAT", deflateSync(rows, { level: 9 })), pngChunk("IEND", Buffer.alloc(0))]);
    expect(png.length).toBeLessThan(200_000);
    expect((await refused(png)).code).toBe("too_many_pixels");
  });
  it("an animated WebP is refused", async () => {
    const frames = Buffer.concat([Buffer.alloc(16 * 16 * 3, 100), Buffer.alloc(16 * 16 * 3, 200)]);
    const animated = await sharp(frames, { raw: { width: 16, height: 32, channels: 3, pageHeight: 16 } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    expect((await refused(animated)).code).toBe("animated");
  });
  it("a PhotoError carries a code and nothing about the file", async () => {
    const error = await refused(Buffer.from("just some text"));
    expect(Object.keys(error).sort()).toEqual(["code", "reason"].filter((key) => key in error).sort());
    expect(error.message).toBe("unsupported_type");
  });
});
