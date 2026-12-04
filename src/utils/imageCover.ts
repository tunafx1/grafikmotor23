/**
 * "Cover" placement of a photo inside an image frame, including rotation.
 *
 * The photo must always fill the frame completely: it can never become smaller than the
 * frame and no empty strip may appear at any edge, whatever the zoom, pan or rotation.
 *
 * `scale` is the user's zoom on top of the smallest size that still covers the frame at the
 * current angle (1 = just covers). Rotating therefore zooms in only as much as needed, and
 * rotating back zooms out again, instead of leaving gaps in the corners.
 */
export type CoverInput = {
  /** Natural image size (only the ratio matters). */
  imageWidth: number;
  imageHeight: number;
  /** Frame (content box) size. */
  frameWidth: number;
  frameHeight: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  /** Degrees, clockwise. */
  rotation?: number;
};

export type CoverResult = {
  /** Drawn size of the image before rotation, centred at (frame centre + offset). */
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
  /** User zoom after clamping (>= 1). */
  scale: number;
  /** Largest offset magnitude allowed along the image's own axes (for UI hints). */
  maxOffsetX: number;
  maxOffsetY: number;
};

export function computeCoverPlacement(input: CoverInput): CoverResult {
  const frameWidth = Math.max(1, input.frameWidth);
  const frameHeight = Math.max(1, input.frameHeight);
  const ratio = input.imageWidth > 0 && input.imageHeight > 0 ? input.imageWidth / input.imageHeight : frameWidth / frameHeight;

  // Base cover size at 0°.
  let baseWidth = frameWidth;
  let baseHeight = frameHeight;
  if (ratio > frameWidth / frameHeight) baseWidth = frameHeight * ratio;
  else baseHeight = frameWidth / ratio;

  const theta = ((input.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  // Half extents of the frame measured along the rotated image's axes.
  const extentX = (frameWidth * absCos + frameHeight * absSin) / 2;
  const extentY = (frameWidth * absSin + frameHeight * absCos) / 2;

  const minScale = Math.max(1, (2 * extentX) / baseWidth, (2 * extentY) / baseHeight);
  const userScale = Number.isFinite(input.scale) ? Math.max(1, input.scale as number) : 1;
  const drawWidth = baseWidth * minScale * userScale;
  const drawHeight = baseHeight * minScale * userScale;

  // Offset expressed in the image's own (rotated) axes, clamped so every frame corner stays inside.
  const ox = Number.isFinite(input.offsetX) ? (input.offsetX as number) : 0;
  const oy = Number.isFinite(input.offsetY) ? (input.offsetY as number) : 0;
  const maxOffsetX = Math.max(0, drawWidth / 2 - extentX);
  const maxOffsetY = Math.max(0, drawHeight / 2 - extentY);
  const localX = Math.min(maxOffsetX, Math.max(-maxOffsetX, ox * cos + oy * sin));
  const localY = Math.min(maxOffsetY, Math.max(-maxOffsetY, -ox * sin + oy * cos));

  return {
    drawWidth,
    drawHeight,
    offsetX: localX * cos - localY * sin,
    offsetY: localX * sin + localY * cos,
    scale: userScale,
    maxOffsetX,
    maxOffsetY,
  };
}

/** Normalise an angle to (-180, 180]. */
export function normalizeRotation(degrees: number): number {
  const value = ((((degrees ?? 0) + 180) % 360) + 360) % 360 - 180;
  return value === -180 ? 180 : value;
}

/** Split an angle into a quarter turn (multiple of 90) and a fine part in [-45, 45). */
export function splitRotation(degrees: number): { quarter: number; fine: number } {
  const value = normalizeRotation(degrees);
  const quarter = Math.round(value / 90) * 90 || 0; // avoid -0
  return { quarter, fine: value - quarter };
}
