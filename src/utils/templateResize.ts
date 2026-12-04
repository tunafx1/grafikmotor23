import type { DesignTemplate, FixedElement, Region, TextStyle } from '../types';

const rounded = (value: number) => Math.round(value * 100) / 100;

/** Elements covering at least this share of a canvas side are treated as full-bleed on that side. */
const FULL_BLEED_RATIO = 0.9;

function scaleTextStyle(style: TextStyle | undefined, scale: number): TextStyle | undefined {
  if (!style) return undefined;
  return {
    ...style,
    fontSize: Math.max(1, rounded(style.fontSize * scale)),
    ...(style.letterSpacing === undefined ? {} : { letterSpacing: rounded(style.letterSpacing * scale) }),
    ...(style.shadowBlur === undefined ? {} : { shadowBlur: rounded(style.shadowBlur * scale) }),
    ...(style.shadowOffsetX === undefined ? {} : { shadowOffsetX: rounded(style.shadowOffsetX * scale) }),
    ...(style.shadowOffsetY === undefined ? {} : { shadowOffsetY: rounded(style.shadowOffsetY * scale) }),
  };
}

interface ResizeContext {
  oldWidth: number;
  oldHeight: number;
  width: number;
  height: number;
  uniformScale: number;
}

/**
 * Places one axis of a layer on the new canvas. Full-bleed layers stretch with the
 * canvas; everything else keeps its proportions (uniform scale) and its relative
 * centre, so a square layout turned into a story stays composed instead of having
 * every frame stretched into a strip.
 */
function placeAxis(start: number, size: number, oldCanvas: number, newCanvas: number, uniformScale: number, isCenterAnchored: boolean) {
  const axisScale = newCanvas / oldCanvas;
  if (!isCenterAnchored && size >= oldCanvas * FULL_BLEED_RATIO) {
    return { start: rounded(start * axisScale), size: rounded(size * axisScale) };
  }
  const nextSize = size * uniformScale;
  const center = isCenterAnchored ? start : start + size / 2;
  const nextCenter = (center / oldCanvas) * newCanvas;
  if (isCenterAnchored) return { start: rounded(nextCenter), size: rounded(nextSize) };
  let nextStart = nextCenter - nextSize / 2;
  // Keep layers that were fully on the canvas fully on the canvas.
  const wasInside = start >= -0.5 && start + size <= oldCanvas + 0.5;
  if (wasInside && nextSize <= newCanvas) {
    nextStart = Math.min(Math.max(0, nextStart), newCanvas - nextSize);
  }
  return { start: rounded(nextStart), size: rounded(nextSize) };
}

function placeBox(x: number, y: number, width: number, height: number, ctx: ResizeContext, isCenterAnchored = false) {
  const horizontal = placeAxis(x, width, ctx.oldWidth, ctx.width, ctx.uniformScale, isCenterAnchored);
  const vertical = placeAxis(y, height, ctx.oldHeight, ctx.height, ctx.uniformScale, isCenterAnchored);
  return { x: horizontal.start, y: vertical.start, width: horizontal.size, height: vertical.size };
}

function scaleRegion(region: Region, ctx: ResizeContext): Region {
  const s = ctx.uniformScale;
  return {
    ...region,
    ...placeBox(region.x, region.y, region.width, region.height, ctx),
    borderWidth: rounded(region.borderWidth * s),
    borderRadius: rounded(region.borderRadius * s),
    ...(region.padding === undefined ? {} : { padding: rounded(region.padding * s) }),
    ...(region.backgroundPaddingX === undefined ? {} : { backgroundPaddingX: rounded(region.backgroundPaddingX * s) }),
    ...(region.backgroundPaddingY === undefined ? {} : { backgroundPaddingY: rounded(region.backgroundPaddingY * s) }),
    textStyle: scaleTextStyle(region.textStyle, s),
  };
}

function scaleFixedElement(element: FixedElement, ctx: ResizeContext): FixedElement {
  const s = ctx.uniformScale;
  // Circles are stored by their centre point; lines use height as stroke width.
  const isCircle = element.type === 'shape' && element.shapeType === 'circle';
  const isLine = element.type === 'shape' && element.shapeType === 'line';
  const box = placeBox(element.x, element.y, element.width, isCircle ? element.width : element.height, ctx, isCircle);
  return {
    ...element,
    ...box,
    width: isCircle ? rounded(element.width * s) : box.width,
    height: isCircle ? rounded(element.height * s) : isLine ? rounded(element.height * s) : box.height,
    ...(element.borderWidth === undefined ? {} : { borderWidth: rounded(element.borderWidth * s) }),
    ...(element.borderRadius === undefined ? {} : { borderRadius: rounded(element.borderRadius * s) }),
    textStyle: scaleTextStyle(element.textStyle, s),
  };
}

type ImageOffsets = Record<string, { offsetX?: number; offsetY?: number } | undefined>;

function scaleImageOffsets<T extends ImageOffsets>(images: T, scale: number): T {
  const next: ImageOffsets = {};
  for (const [id, image] of Object.entries(images)) {
    next[id] = image ? {
      ...image,
      ...(typeof image.offsetX === 'number' ? { offsetX: rounded(image.offsetX * scale) } : {}),
      ...(typeof image.offsetY === 'number' ? { offsetY: rounded(image.offsetY * scale) } : {}),
    } : image;
  }
  return next as T;
}

function createContext(oldWidth: number, oldHeight: number, width: number, height: number): ResizeContext {
  return { oldWidth, oldHeight, width, height, uniformScale: Math.min(width / oldWidth, height / oldHeight) };
}

export function resizePageLayout<T extends { regions?: Region[]; fixedElements?: FixedElement[]; dynamicImages?: ImageOffsets }>(page: T, oldWidth: number, oldHeight: number, width: number, height: number): T {
  const ctx = createContext(oldWidth, oldHeight, width, height);
  return {
    ...page,
    ...(page.regions ? { regions: page.regions.map(region => scaleRegion(region, ctx)) } : {}),
    ...(page.fixedElements ? { fixedElements: page.fixedElements.map(element => scaleFixedElement(element, ctx)) } : {}),
    ...(page.dynamicImages ? { dynamicImages: scaleImageOffsets(page.dynamicImages, ctx.uniformScale) } : {}),
  };
}

/** Resize every layout in a template while preserving each layer's proportions and relative position. */
export function resizeTemplate(template: DesignTemplate, width: number, height: number): DesignTemplate {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error('Şablon ölçüleri pozitif sayı olmalıdır.');
  }
  const nextWidth = Math.round(width);
  const nextHeight = Math.round(height);
  const ctx = createContext(template.width, template.height, nextWidth, nextHeight);
  return {
    ...template,
    width: nextWidth,
    height: nextHeight,
    regions: template.regions.map(region => scaleRegion(region, ctx)),
    fixedElements: template.fixedElements.map(element => scaleFixedElement(element, ctx)),
    pages: template.pages?.map(page => resizePageLayout(page, template.width, template.height, nextWidth, nextHeight)),
  };
}
