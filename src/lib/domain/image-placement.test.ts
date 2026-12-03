import { describe, expect, it } from "vitest";
import { placeImage } from "./image-placement";

// Forward model of Paper's vertex shader (fit contain, no rotation): returns
// where on the canvas, in pixels from the top-left, the image centre and width land.
function render(canvas: { width: number; height: number }, aspect: number, p: { scale: number; offsetX: number; offsetY: number }) {
  const fittedWidth = Math.min(canvas.width / aspect, canvas.height) * aspect;
  const fittedHeight = fittedWidth / aspect;
  // Image centre is where uv * boxScale + offset = 0 (uv in -0.5..0.5, y up).
  const uvX = p.offsetX / (canvas.width / fittedWidth);
  const uvY = -p.offsetY / (canvas.height / fittedHeight);
  return { centerX: (uvX + 0.5) * canvas.width, centerY: (0.5 - uvY) * canvas.height, width: p.scale * fittedWidth };
}

const logoAspect = 480 / 380;

describe("placing the logo over a page element", () => {
  it.each([
    ["phone", { width: 390, height: 844 }, { centerX: 195, centerY: 166, width: 270, height: 180 }],
    ["small phone", { width: 375, height: 667 }, { centerX: 187.5, centerY: 140, width: 260, height: 160 }],
    ["wide desktop", { width: 1859, height: 966 }, { centerX: 930, centerY: 150, width: 300, height: 200 }],
  ])("lands in the target box on a %s", (_label, canvas, target) => {
    const placed = render(canvas, logoAspect, placeImage(canvas, logoAspect, target));
    expect(placed.centerX).toBeCloseTo(target.centerX, 6);
    expect(placed.centerY).toBeCloseTo(target.centerY, 6);
    expect(placed.width).toBeLessThanOrEqual(target.width + 1e-9);
    expect(placed.width / logoAspect).toBeLessThanOrEqual(target.height + 1e-9);
  });
  it("matches the offset that was tuned by eye on a 390x844 phone", () => {
    // Earlier hand-tuned value: scale 0.46, offsetY -0.74 put the logo centre ~193px from the top.
    const placed = render({ width: 390, height: 844 }, logoAspect, { scale: 0.46, offsetX: 0, offsetY: -0.74 });
    expect(placed.centerY).toBeCloseTo(193.6, 0);
  });
  it("falls back to the shader defaults for empty sizes", () => {
    expect(placeImage({ width: 0, height: 844 }, logoAspect, { centerX: 1, centerY: 1, width: 1, height: 1 })).toEqual({ scale: 1, offsetX: 0, offsetY: 0 });
  });
});
