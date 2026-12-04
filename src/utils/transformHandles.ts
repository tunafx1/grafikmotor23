/**
 * Canva-style transform handles for any layer (text, photo frame, logo, shape) and for a photo
 * inside its frame. All maths works on a box that may be rotated around its centre, so handles,
 * hit testing and resizing stay correct for rotated layers.
 */
export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

export interface TransformBox {
  /** Top-left corner of the unrotated box. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise, around the box centre. */
  rotation?: number;
}

export interface HandlePoint { id: HandleId; x: number; y: number }

const SIGNS: Record<Exclude<HandleId, 'rotate'>, [number, number]> = {
  nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0],
};
export const CORNER_HANDLES: HandleId[] = ['nw', 'ne', 'se', 'sw'];
export const EDGE_HANDLES: HandleId[] = ['n', 'e', 's', 'w'];

const rad = (deg = 0) => (deg * Math.PI) / 180;

export function boxCenter(box: TransformBox) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** World point -> box-local point (origin at the centre, axes along the box). */
export function toLocal(box: TransformBox, px: number, py: number) {
  const c = boxCenter(box);
  const t = rad(box.rotation);
  const dx = px - c.x;
  const dy = py - c.y;
  return { x: dx * Math.cos(t) + dy * Math.sin(t), y: -dx * Math.sin(t) + dy * Math.cos(t) };
}

/** Box-local point -> world point. */
export function toWorld(box: TransformBox, lx: number, ly: number) {
  const c = boxCenter(box);
  const t = rad(box.rotation);
  return { x: c.x + lx * Math.cos(t) - ly * Math.sin(t), y: c.y + lx * Math.sin(t) + ly * Math.cos(t) };
}

export function pointInBox(box: TransformBox, px: number, py: number, pad = 0) {
  const p = toLocal(box, px, py);
  return Math.abs(p.x) <= box.width / 2 + pad && Math.abs(p.y) <= box.height / 2 + pad;
}

/**
 * Handle positions in world coordinates. The rotate handle sits below the bottom edge
 * (in the box's own direction), `rotateOffset` design units away.
 */
export function getHandlePoints(box: TransformBox, ids: HandleId[], rotateOffset: number, rotateBelow = true): HandlePoint[] {
  return ids.map(id => {
    if (id === 'rotate') {
      const p = toWorld(box, 0, (rotateBelow ? 1 : -1) * (box.height / 2 + rotateOffset));
      return { id, ...p };
    }
    const [sx, sy] = SIGNS[id];
    const p = toWorld(box, (sx * box.width) / 2, (sy * box.height) / 2);
    return { id, ...p };
  });
}

/** Closest handle within `radius` (design units) of the point, rotate handle first. */
export function hitHandle(box: TransformBox, px: number, py: number, ids: HandleId[], radius: number, rotateOffset: number, rotateBelow = true): HandleId | null {
  const points = getHandlePoints(box, ids, rotateOffset, rotateBelow);
  let best: HandleId | null = null;
  let bestDist = Infinity;
  for (const point of points) {
    const dist = Math.hypot(px - point.x, py - point.y);
    // Edge handles get a slightly smaller target so corners win where they overlap on small boxes.
    const limit = EDGE_HANDLES.includes(point.id) ? radius * 0.8 : radius;
    if (dist <= limit && dist < bestDist) { best = point.id; bestDist = dist; }
  }
  return best;
}

export interface ResizeOptions {
  /** Corners keep the aspect ratio (Canva behaviour). */
  keepRatioOnCorners?: boolean;
  minWidth?: number;
  minHeight?: number;
}

/**
 * Resize from a handle. The opposite corner/edge stays where it is on screen, also for
 * rotated boxes. Returns the new box and the uniform factor (for scaling text with corners).
 */
export function resizeFromHandle(start: TransformBox, handle: Exclude<HandleId, 'rotate'>, pointerX: number, pointerY: number, options: ResizeOptions = {}) {
  const [sx, sy] = SIGNS[handle];
  const minW = options.minWidth ?? 20;
  const minH = options.minHeight ?? 20;
  const p = toLocal(start, pointerX, pointerY);
  const halfW = start.width / 2;
  const halfH = start.height / 2;

  // Anchor = the opposite side, in local coordinates.
  const anchorX = -sx * halfW;
  const anchorY = -sy * halfH;
  let width = sx ? Math.max(minW, sx * (p.x - anchorX)) : start.width;
  let height = sy ? Math.max(minH, sy * (p.y - anchorY)) : start.height;
  let factor = 1;

  if (sx && sy && options.keepRatioOnCorners) {
    // Project the pointer on the diagonal so the corner follows the cursor smoothly.
    const diagX = sx * start.width;
    const diagY = sy * start.height;
    const len2 = diagX * diagX + diagY * diagY || 1;
    factor = ((p.x - anchorX) * diagX + (p.y - anchorY) * diagY) / len2;
    factor = Math.max(factor, minW / start.width, minH / start.height);
    width = start.width * factor;
    height = start.height * factor;
  } else if (sx && !sy) factor = width / start.width;
  else if (sy && !sx) factor = height / start.height;

  // New centre in local coordinates, then back to world.
  const centerLocalX = sx ? anchorX + (sx * width) / 2 : 0;
  const centerLocalY = sy ? anchorY + (sy * height) / 2 : 0;
  const center = toWorld(start, centerLocalX, centerLocalY);
  return {
    box: { x: center.x - width / 2, y: center.y - height / 2, width, height, rotation: start.rotation },
    factor,
  };
}

/**
 * Angle for the rotate handle: pointing straight down from the centre means 0°.
 * Snaps to 0/45/90/... when within `snap` degrees; `step` (e.g. 15 with Shift) rounds instead.
 */
export function rotationFromPointer(center: { x: number; y: number }, px: number, py: number, options: { snap?: number; step?: number } = {}) {
  let deg = (Math.atan2(py - center.y, px - center.x) * 180) / Math.PI - 90;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (options.step) return normalize(Math.round(deg / options.step) * options.step);
  const snap = options.snap ?? 4;
  const nearest = Math.round(deg / 45) * 45;
  if (Math.abs(deg - nearest) <= snap) deg = nearest;
  return normalize(Math.round(deg * 2) / 2);
}

function normalize(deg: number) {
  const v = ((((deg + 180) % 360) + 360) % 360) - 180;
  return v === -180 ? 180 : v || 0;
}

/** CSS cursor for a handle on a box rotated by `rotation` degrees. */
export function cursorForHandle(handle: HandleId, rotation = 0) {
  if (handle === 'rotate') return 'grab';
  const base: Record<string, number> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
  const angle = (((base[handle] + rotation) % 180) + 180) % 180;
  const names = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  return names[Math.round(angle / 45) % 4];
}

/** Which handles a layer gets (Canva-like): text has side handles only left/right. */
export function handlesForLayer(layer: { type?: string; shapeType?: string }, isRegion: boolean): HandleId[] {
  const corners: HandleId[] = ['nw', 'ne', 'se', 'sw'];
  if (isRegion) {
    return layer.type === 'text' ? [...corners, 'e', 'w', 'rotate'] : [...corners, 'n', 'e', 's', 'w', 'rotate'];
  }
  if (layer.type === 'shape' && layer.shapeType === 'circle') return corners;
  if (layer.type === 'shape' && layer.shapeType === 'line') return ['e', 'w', 'rotate'];
  if (layer.type === 'shape') return [...corners, 'n', 'e', 's', 'w', 'rotate'];
  return [...corners, 'e', 'w', 'rotate'];
}

/** Layer -> transform box (circle shapes store their centre in x/y). */
export function layerBox(layer: { x: number; y: number; width: number; height: number; rotation?: number; type?: string; shapeType?: string }, isRegion: boolean): TransformBox {
  if (!isRegion && layer.type === 'shape' && layer.shapeType === 'circle') {
    return { x: layer.x - layer.width / 2, y: layer.y - layer.width / 2, width: layer.width, height: layer.width, rotation: 0 };
  }
  return { x: layer.x, y: layer.y, width: layer.width, height: layer.height, rotation: layer.rotation || 0 };
}

/** Distance of the rotate handle below a box, in screen pixels. */
export const ROTATE_HANDLE_GAP_PX = 30;

/**
 * In-frame photo editing puts its handles on the frame (always on the canvas, unlike the
 * photo which may extend past the design edges). The rotate handle goes below the frame,
 * or above it when there is no room below.
 */
export function rotateHandleFitsBelow(frame: TransformBox, canvasHeight: number, rotateOffset: number) {
  const p = toWorld(frame, 0, frame.height / 2 + rotateOffset);
  return p.y <= canvasHeight - rotateOffset * 0.4;
}

/** Signed angle (degrees) of a pointer around a pivot, for relative rotation gestures. */
export function pointerAngle(center: { x: number; y: number }, px: number, py: number) {
  return (Math.atan2(py - center.y, px - center.x) * 180) / Math.PI;
}

/** Snap an angle to multiples of 45° when close, or to `step` increments (Shift). */
export function snapRotation(deg: number, options: { snap?: number; step?: number } = {}) {
  if (options.step) return normalize(Math.round(deg / options.step) * options.step);
  const snap = options.snap ?? 4;
  const nearest = Math.round(deg / 45) * 45;
  return normalize(Math.abs(deg - nearest) <= snap ? nearest : Math.round(deg * 2) / 2);
}
