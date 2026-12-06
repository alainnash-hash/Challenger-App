import { describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "./limits";
import { LONG_EDGE, MAX_CHOSEN_BYTES, PhotoPrepareError, TARGET_BYTES, downscalePhoto, fitWithin, type Deps } from "./downscale";

// A fake browser: the "picture" is 4032 x 3024 (a phone photo) and the encoder returns a size that depends on
// how big and how compressed the picture is, like a real JPEG would.
const picture = (width = 4032, height = 3024) => ({ width, height, release: vi.fn() });
const file = (type: string, size = 5_000_000, name = "IMG_0001") => ({ type, size, name }) as unknown as Blob & { name: string };
function fake(bytesFor: (width: number, height: number, quality: number) => number, shape = picture()) {
  const calls: { width: number; height: number; quality: number }[] = [];
  const deps: Deps = {
    decode: async () => shape,
    encode: async (_picture, width, height, quality) => {
      calls.push({ width, height, quality });
      return new Blob([new Uint8Array(bytesFor(width, height, quality))], { type: "image/jpeg" });
    },
  };
  return { deps, calls, shape };
}

describe("fitWithin", () => {
  it("fits the long edge, keeps the shape, never enlarges", () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1, 5000, 1600)).toEqual({ width: 1, height: 1600 });
  });
});

describe("downscalePhoto", () => {
  it("redraws a phone photo at a long edge of 1600 px and about 0.82 quality", async () => {
    const { deps, calls, shape } = fake(() => 450_000);
    const blob = await downscalePhoto(file("image/jpeg"), deps);
    expect(blob.size).toBe(450_000);
    expect(calls).toEqual([{ width: LONG_EDGE, height: 1200, quality: 0.82 }]);
    expect(shape.release).toHaveBeenCalledOnce();
  });

  it("always ends under the server's 4 MB limit, stepping down quality and size for a very detailed photo", async () => {
    // Size grows with the pixel count and quality: only the smaller attempts fit.
    const { deps, calls } = fake((width, height, quality) => Math.round(width * height * quality * 3));
    const blob = await downscalePhoto(file("image/png", 9_000_000), deps);
    expect(blob.size).toBeLessThanOrEqual(TARGET_BYTES);
    expect(blob.size).toBeLessThan(MAX_UPLOAD_BYTES);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls[0]).toMatchObject({ width: 1600, quality: 0.82 });
  });

  it("gives up with too_big when nothing small enough can be made", async () => {
    const { deps } = fake(() => MAX_UPLOAD_BYTES + 1);
    await expect(downscalePhoto(file("image/jpeg"), deps)).rejects.toMatchObject({ code: "too_big" });
  });

  it("refuses HEIC, other types and a file over 15 MB before decoding anything", async () => {
    const { deps } = fake(() => 1);
    const decode = vi.spyOn(deps, "decode");
    await expect(downscalePhoto(file("image/heic"), deps)).rejects.toMatchObject({ code: "heic" });
    await expect(downscalePhoto(file("", 100, "IMG_0002.HEIC"), deps)).rejects.toMatchObject({ code: "heic" });
    await expect(downscalePhoto(file("image/gif"), deps)).rejects.toMatchObject({ code: "type" });
    await expect(downscalePhoto(file("application/pdf"), deps)).rejects.toBeInstanceOf(PhotoPrepareError);
    await expect(downscalePhoto(file("image/jpeg", MAX_CHOSEN_BYTES + 1), deps)).rejects.toMatchObject({ code: "too_big" });
    expect(decode).not.toHaveBeenCalled();
  });

  it("says unreadable when the browser can't decode or draw the file", async () => {
    const broken: Deps = { decode: async () => { throw new Error("nope"); }, encode: async () => null };
    await expect(downscalePhoto(file("image/jpeg"), broken)).rejects.toMatchObject({ code: "unreadable" });
    const blank: Deps = { decode: async () => picture(), encode: async () => null };
    await expect(downscalePhoto(file("image/jpeg"), blank)).rejects.toMatchObject({ code: "unreadable" });
  });
});
