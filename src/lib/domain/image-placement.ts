// Where Paper's shaders draw an image with fit "contain" (see their vertex
// shader): the image is first fitted into the canvas, then shrunk by `scale`
// and moved by `offsetX`/`offsetY`, both in units of that fitted box, with y
// pointing up. This inverts that so an image can be placed over a page element.

export type Box = { centerX: number; centerY: number; width: number; height: number };

export function placeImage(canvas: { width: number; height: number }, imageAspect: number, target: Box) {
  if (!(canvas.width > 0 && canvas.height > 0 && imageAspect > 0 && target.width > 0 && target.height > 0)) {
    return { scale: 1, offsetX: 0, offsetY: 0 };
  }
  // The box "contain" fits the whole image into.
  const fittedWidth = Math.min(canvas.width / imageAspect, canvas.height) * imageAspect;
  const fittedHeight = fittedWidth / imageAspect;
  // The largest size of the image that still fits inside the target box.
  const width = Math.min(target.width, target.height * imageAspect);
  return {
    scale: width / fittedWidth,
    offsetX: (target.centerX / canvas.width - 0.5) * (canvas.width / fittedWidth),
    offsetY: (target.centerY / canvas.height - 0.5) * (canvas.height / fittedHeight),
  };
}
