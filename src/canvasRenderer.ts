import { computeCoverPlacement } from './utils/imageCover';
import { getHandlePoints, handlesForLayer, layerBox, rotateHandleFitsBelow, ROTATE_HANDLE_GAP_PX, type HandleId, type TransformBox } from './utils/transformHandles';
import { GraphicData, DesignTemplate, TextStyle, Region, FixedElement } from './types';

interface TextSpan {
  text: string;
  isBold: boolean;
  isItalic: boolean;
}

interface Token {
  text: string;
  isBold: boolean;
  isItalic: boolean;
  isNewline: boolean;
  isSpace: boolean;
}

/**
 * Older saved templates do not contain fitBackgroundToText. Text fills are
 * highlights by default, so only an explicit false opts into a full region box.
 */
export function usesFittedTextBackground(region: Region): boolean {
  return region.type === 'text' && region.fitBackgroundToText !== false;
}

// Parse markdown tags **bold** and *italic*
export function parseMarkdownText(text: string): TextSpan[] {
  const spans: TextSpan[] = [];
  let i = 0;
  let currentText = '';
  let isBold = false;
  let isItalic = false;

  while (i < text.length) {
    if (text.startsWith('**', i)) {
      if (currentText) {
        spans.push({ text: currentText, isBold, isItalic });
        currentText = '';
      }
      isBold = !isBold;
      i += 2;
    } else if (text.startsWith('*', i)) {
      if (currentText) {
        spans.push({ text: currentText, isBold, isItalic });
        currentText = '';
      }
      isItalic = !isItalic;
      i += 1;
    } else if (text.startsWith('\n', i)) {
      if (currentText) {
        spans.push({ text: currentText, isBold, isItalic });
        currentText = '';
      }
      spans.push({ text: '\n', isBold: false, isItalic: false });
      i += 1;
    } else {
      currentText += text[i];
      i += 1;
    }
  }
  if (currentText) {
    spans.push({ text: currentText, isBold, isItalic });
  }
  return spans;
}

// Tokenize parsed spans into words, spaces, and newlines
export function tokenizeSpans(spans: TextSpan[]): Token[] {
  const tokens: Token[] = [];
  for (const span of spans) {
    if (span.text === '\n') {
      tokens.push({ text: '\n', isBold: false, isItalic: false, isNewline: true, isSpace: false });
      continue;
    }

    const parts = span.text.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      const isSpace = /^\s+$/.test(part);
      tokens.push({
        text: part,
        isBold: span.isBold,
        isItalic: span.isItalic,
        isNewline: false,
        isSpace
      });
    }
  }
  return tokens;
}

const GENERIC_FONT_NAMES = new Set([
  '-apple-system', 'blinkmacsystemfont', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace',
  'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy',
]);
const SERIF_FONTS = new Set(['playfair display', 'lora', 'cinzel', 'merriweather', 'georgia']);
const MONO_FONTS = new Set(['jetbrains mono']);
const SCRIPT_FONTS = new Set(['dancing script', 'permanent marker']);
const SANS_FALLBACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

/**
 * Templates store either a bare family ("Space Grotesk") or a CSS list
 * ("'Playfair Display', serif"). Returns the primary family name, unquoted.
 */
export function primaryFontFamily(fontFamily?: string): string {
  const first = (fontFamily || '').split(',')[0].trim().replace(/^['"]+|['"]+$/g, '').trim();
  return first || 'Inter';
}

/** CSS font-family list for canvas: the primary family quoted once, plus a fallback of the same kind. */
export function cssFontFamily(fontFamily?: string): string {
  const family = primaryFontFamily(fontFamily);
  const key = family.toLowerCase();
  // A list that starts with a system/generic name is already a valid CSS list.
  if (GENERIC_FONT_NAMES.has(key)) return fontFamily || SANS_FALLBACK;
  const fallback = SERIF_FONTS.has(key) ? 'Georgia, "Times New Roman", serif'
    : MONO_FONTS.has(key) ? '"SFMono-Regular", Consolas, monospace'
    : SCRIPT_FONTS.has(key) ? 'cursive'
    : SANS_FALLBACK;
  return `"${family}", ${fallback}`;
}

// Helper to construct the CSS/Canvas font string
function getFontString(fontFamily: string, fontSize: number, isBold: boolean, isItalic: boolean, baseWeight: string = 'normal', baseStyle: string = 'normal'): string {
  let weight = baseWeight || 'normal';
  if (isBold) {
    weight = '900'; // Ultra bold for strong contrast
  } else if (baseWeight === 'bold') {
    weight = '700';
  }
  const style = (isItalic || baseStyle === 'italic') ? 'italic' : 'normal';
  return `${style} ${weight} ${fontSize}px ${cssFontFamily(fontFamily)}`;
}

/** Shrinks a single-line label until it fits the given width (never below 30% of its size). */
function fitSingleLineFontSize(ctx: CanvasRenderingContext2D, text: string, fontFamily: string, fontSize: number, baseWeight: string | undefined, maxWidth: number): number {
  let size = fontSize;
  for (let i = 0; i < 4; i++) {
    ctx.font = getFontString(fontFamily, size, baseWeight === 'bold', false, baseWeight);
    const measured = ctx.measureText(text).width;
    if (measured <= maxWidth || measured <= 0 || maxWidth <= 0) break;
    size = Math.max(fontSize * 0.3, size * (maxWidth / measured) * 0.98);
  }
  ctx.font = getFontString(fontFamily, size, baseWeight === 'bold', false, baseWeight);
  return size;
}

function parseHexColor(color: string): [number, number, number] | null {
  const hex = color.trim().replace(/^#/, '');
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return null;
  const full = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/** Second gradient stop derived from the user's colour: darker for light colours, lighter for dark ones. */
export function gradientCompanionColor(color: string): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  const target = luminance > 0.5 ? 0 : 255;
  const mix = luminance > 0.5 ? 0.28 : 0.22;
  const channel = (value: number) => Math.round(value + (target - value) * mix).toString(16).padStart(2, '0');
  return `#${channel(rgb[0])}${channel(rgb[1])}${channel(rgb[2])}`;
}

// Keep recently used decoded images to prevent flickering without retaining every
// uploaded asset for the lifetime of a long-running editor session.
const MAX_IMAGE_CACHE_ENTRIES = 100;
const imageCache = new Map<string, HTMLImageElement>();

// Reusable offscreen canvas for layer shadows to avoid continuous DOM allocation in the render loop
let sharedShadowCanvas: HTMLCanvasElement | null = null;
function getSharedShadowCanvas(width: number, height: number): HTMLCanvasElement {
  if (!sharedShadowCanvas) {
    sharedShadowCanvas = document.createElement('canvas');
  }
  if (sharedShadowCanvas.width !== width || sharedShadowCanvas.height !== height) {
    sharedShadowCanvas.width = width;
    sharedShadowCanvas.height = height;
  }
  return sharedShadowCanvas;
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) {
    // Refresh recency so frequently rendered images are not evicted.
    imageCache.delete(url);
    imageCache.set(url, cached);
    return Promise.resolve(cached);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // Support external images without CORS issues where possible
    img.onload = () => {
      imageCache.set(url, img);
      if (imageCache.size > MAX_IMAGE_CACHE_ENTRIES) {
        const oldestUrl = imageCache.keys().next().value;
        if (oldestUrl) imageCache.delete(oldestUrl);
      }
      resolve(img);
    };
    img.onerror = (e) => {
      reject(e);
    };
    img.src = url;
  });
}

// Draw a single social icon (Instagram, Globe, Mail, Phone) using vector paths
function drawSocialIcon(
  ctx: CanvasRenderingContext2D,
  type: 'instagram' | 'globe' | 'mail' | 'phone' | 'none',
  x: number,
  y: number,
  size: number,
  color: string
) {
  if (type === 'none') return;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = 'transparent';
  ctx.lineWidth = size * 0.1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'instagram') {
    // Outer box
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, size * 0.25);
    ctx.stroke();

    // Center circle
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size * 0.23, 0, Math.PI * 2);
    ctx.stroke();

    // Top-right dot
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(x + size * 0.77, y + size * 0.23, size * 0.06, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'globe') {
    // Circle
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2 - ctx.lineWidth, 0, Math.PI * 2);
    ctx.stroke();

    // Horizontal line
    ctx.beginPath();
    ctx.moveTo(x + ctx.lineWidth, y + size / 2);
    ctx.lineTo(x + size - ctx.lineWidth, y + size / 2);
    ctx.stroke();

    // Verticals/Ellipses
    ctx.beginPath();
    ctx.ellipse(x + size / 2, y + size / 2, size * 0.25, size / 2 - ctx.lineWidth, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (type === 'mail') {
    ctx.beginPath();
    ctx.roundRect(x, y + size * 0.1, size, size * 0.8, size * 0.1);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, y + size * 0.2);
    ctx.lineTo(x + size / 2, y + size * 0.6);
    ctx.lineTo(x + size, y + size * 0.2);
    ctx.stroke();
  } else if (type === 'phone') {
    ctx.beginPath();
    ctx.roundRect(x + size * 0.2, y, size * 0.6, size, size * 0.15);
    ctx.stroke();

    // Bottom speaker line
    ctx.beginPath();
    ctx.moveTo(x + size * 0.4, y + size * 0.85);
    ctx.lineTo(x + size * 0.6, y + size * 0.85);
    ctx.stroke();
  }

  ctx.restore();
}

type LaidToken = Token & { isDropCap?: boolean };

const DROP_CAP_SCALE = 1.65;

function measureLaidToken(ctx: CanvasRenderingContext2D, token: LaidToken, style: TextStyle, fontSize: number): TextMetrics {
  ctx.font = token.isDropCap
    ? getFontString(style.fontFamily, fontSize * DROP_CAP_SCALE, true, token.isItalic, style.fontWeight, style.fontStyle)
    : getFontString(style.fontFamily, fontSize, token.isBold, token.isItalic, style.fontWeight, style.fontStyle);
  return ctx.measureText(token.text);
}

/** Breaks a word that is wider than the box into character chunks that each fit. */
function splitWideToken(ctx: CanvasRenderingContext2D, token: LaidToken, style: TextStyle, fontSize: number, maxWidth: number): LaidToken[] {
  const parts: LaidToken[] = [];
  let current = '';
  for (const char of Array.from(token.text)) {
    const candidate = current + char;
    if (current && measureLaidToken(ctx, { ...token, text: candidate }, style, fontSize).width > maxWidth) {
      parts.push({ ...token, text: current, isDropCap: token.isDropCap && parts.length === 0 });
      current = char;
    } else {
      current = candidate;
    }
  }
  if (current) parts.push({ ...token, text: current, isDropCap: token.isDropCap && parts.length === 0 });
  return parts;
}

/** Wraps tokens into lines for one font size. `overflowsWidth` reports a word wider than the box. */
function layoutTextLines(ctx: CanvasRenderingContext2D, tokens: LaidToken[], style: TextStyle, fontSize: number, width: number, breakWords: boolean) {
  const lines: LaidToken[][] = [];
  let currentLine: LaidToken[] = [];
  let currentLineWidth = 0;
  let overflowsWidth = false;

  for (const token of tokens) {
    if (token.isNewline) {
      lines.push(currentLine);
      currentLine = [];
      currentLineWidth = 0;
      continue;
    }

    const tokenWidth = measureLaidToken(ctx, token, style, fontSize).width;
    if (currentLineWidth + tokenWidth > width && !token.isSpace) {
      if (tokenWidth > width) {
        if (breakWords) {
          if (currentLine.some(t => !t.isSpace)) lines.push(currentLine);
          const parts = splitWideToken(ctx, token, style, fontSize, width);
          for (const part of parts.slice(0, -1)) lines.push([part]);
          const last = parts[parts.length - 1];
          currentLine = last ? [last] : [];
          currentLineWidth = last ? measureLaidToken(ctx, last, style, fontSize).width : 0;
          continue;
        }
        overflowsWidth = true;
      }
      if (currentLine.length > 0) {
        lines.push(currentLine);
        currentLine = [token];
        currentLineWidth = tokenWidth;
      } else {
        lines.push([token]);
        currentLine = [];
        currentLineWidth = 0;
      }
    } else {
      currentLine.push(token);
      currentLineWidth += tokenWidth;
    }
  }
  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  // Spaces used to separate words can be left at a wrapped line edge. They are
  // invisible, but including them in alignment/background measurements makes a
  // fitted background look wider than the text it is meant to hug.
  for (const line of lines) {
    while (line[0]?.isSpace) line.shift();
    while (line[line.length - 1]?.isSpace) line.pop();
  }
  return { lines, overflowsWidth };
}

/**
 * Picks the largest font size (down to ~35% of the template size) at which the text
 * fits its box without breaking words. If even that is too big, words are broken by
 * character and the text is clipped to the box so it never spills over other layers.
 */
export function fitTextToBox(ctx: CanvasRenderingContext2D, text: string, width: number, height: number, style: TextStyle) {
  const tokens: LaidToken[] = tokenizeSpans(parseMarkdownText(text));
  if (style.dropCap) {
    const first = tokens.findIndex(t => t.isNewline || (!t.isSpace && t.text.trim()));
    if (first >= 0 && !tokens[first].isNewline) tokens[first] = { ...tokens[first], isDropCap: true };
  }
  const lineHeight = style.lineHeight || 1.2;
  const baseSize = style.fontSize;
  const minSize = Math.min(baseSize, Math.max(10, baseSize * 0.35));
  // A single line at the template size is always accepted, so short labels in
  // tight boxes keep the size the designer picked.
  const availableHeight = Math.max(height, baseSize * Math.max(1, lineHeight));
  const attempt = (size: number) => {
    const result = layoutTextLines(ctx, tokens, style, size, width, false);
    const count = result.lines.length;
    const blockHeight = count === 0 ? 0 : Math.max(count * size * lineHeight, (count - 1) * size * lineHeight + size);
    return { ...result, fits: !result.overflowsWidth && blockHeight <= availableHeight + 0.5 };
  };

  const atBase = attempt(baseSize);
  if (atBase.fits) return { fontSize: baseSize, lines: atBase.lines, overflow: false };

  if (minSize < baseSize && attempt(minSize).fits) {
    let low = minSize;
    let high = baseSize;
    while (high - low > 0.5) {
      const mid = (low + high) / 2;
      if (attempt(mid).fits) low = mid;
      else high = mid;
    }
    const size = Math.floor(low * 2) / 2;
    return { fontSize: size, lines: attempt(size).lines, overflow: false };
  }

  const broken = layoutTextLines(ctx, tokens, style, minSize, width, true);
  const count = broken.lines.length;
  return { fontSize: minSize, lines: broken.lines, overflow: count * minSize * lineHeight > availableHeight + 0.5 };
}

let measureCanvas: HTMLCanvasElement | null = null;
/**
 * Height a text block needs at its own font size inside `width` (no shrinking), used to grow
 * a text box when the user makes the text bigger instead of letting auto-fit shrink it back.
 */
export function measureTextHeight(text: string, width: number, style: TextStyle): number {
  if (typeof document === 'undefined' || !text) return 0;
  measureCanvas = measureCanvas || document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return 0;
  const tokens: LaidToken[] = tokenizeSpans(parseMarkdownText(text));
  const size = style.fontSize || 24;
  const lineHeight = style.lineHeight || 1.2;
  const { lines } = layoutTextLines(ctx, tokens, style, size, Math.max(1, width), true);
  const count = lines.length;
  return count === 0 ? 0 : Math.max(count * size * lineHeight, (count - 1) * size * lineHeight + size);
}

// Deep wrap text that supports markdown formatting
export function drawFormattedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  baseStyle: TextStyle,
  primaryColorOverride?: string,
  bgOptions?: {
    backgroundColor?: string;
    borderColor?: string;
    borderWidth?: number;
    borderRadius?: number;
    opacity?: number;
    hasBackground?: boolean;
    hasBorder?: boolean;
    paddingX?: number;
    paddingY?: number;
  }
) {
  ctx.save();

  if (baseStyle.letterSpacing !== undefined) {
    ctx.letterSpacing = `${baseStyle.letterSpacing}px`;
  }

  const fitted = fitTextToBox(ctx, text, width, height, baseStyle);
  const lines = fitted.lines;
  const style: TextStyle = fitted.fontSize === baseStyle.fontSize ? baseStyle : { ...baseStyle, fontSize: fitted.fontSize };
  const textColor = style.color || '#000000';

  if (fitted.overflow && typeof ctx.clip === 'function') {
    // Last resort: keep overflowing text inside its own box instead of over photos.
    const bleed = style.fontSize * 0.3;
    ctx.beginPath();
    ctx.rect(x - bleed, y - bleed, width + bleed * 2, height + bleed * 2);
    ctx.clip();
  }

  // Draw lines
  const lineHeightPx = style.fontSize * (style.lineHeight || 1.2);
  const totalTextHeight = lines.length * lineHeightPx;
  
  // Vertically centered inside bounding box
  let startY = y + (height - totalTextHeight) / 2 + style.fontSize * 0.85;
  if (startY < y + style.fontSize * 0.85) {
    startY = y + style.fontSize * 0.85; // Clamped to avoid drawing above boundary
  }

  // Draw background if configured
  if (bgOptions && bgOptions.hasBackground !== false && bgOptions.backgroundColor && bgOptions.backgroundColor !== 'transparent') {
    // Determine dynamic horizontal and vertical padding based on font size for perfect proportions
    const paddingX = Math.max(0, bgOptions.paddingX ?? Math.max(12, style.fontSize * 0.4));
    const paddingY = Math.max(0, bgOptions.paddingY ?? Math.max(6, style.fontSize * 0.2));

    const lineMetrics: Array<{ width: number; ascent: number; descent: number }> = [];
    for (let l = 0; l < lines.length; l++) {
      const line = lines[l];
      let lineWidth = 0;
      let lineAscent = 0;
      let lineDescent = 0;
      for (const token of line) {
        const measured = measureLaidToken(ctx, token, style, style.fontSize);
        lineWidth += measured.width;
        if (measured.actualBoundingBoxAscent > lineAscent) lineAscent = measured.actualBoundingBoxAscent;
        if (measured.actualBoundingBoxDescent > lineDescent) lineDescent = measured.actualBoundingBoxDescent;
      }
      lineMetrics.push({
        width: lineWidth,
        ascent: lineAscent || style.fontSize * 0.72,
        descent: lineDescent || style.fontSize * 0.2,
      });
    }

    if (lineMetrics.some(metric => metric.width > 0)) {
      ctx.save();
      ctx.globalAlpha = bgOptions.opacity !== undefined ? bgOptions.opacity : 1;

      // A fitted background follows every visual line independently. This is
      // the marker/highlight treatment used by design tools: a short second
      // line no longer inherits the width of the longest line above it.
      for (let l = 0; l < lineMetrics.length; l++) {
        const metric = lineMetrics[l];
        if (metric.width <= 0) continue;

        const baselineY = startY + l * lineHeightPx;
        const bgWidth = metric.width + paddingX * 2;
        const bgHeight = metric.ascent + metric.descent + paddingY * 2;
        const bgTop = baselineY - metric.ascent - paddingY;
        let bgLeft = x - paddingX;
        if (style.align === 'center') {
          bgLeft = x + (width - metric.width) / 2 - paddingX;
        } else if (style.align === 'right') {
          bgLeft = x + width - metric.width - paddingX;
        }

        ctx.beginPath();
        const requestedRadius = Math.max(0, bgOptions.borderRadius ?? 0);
        const radius = Math.min(requestedRadius, bgWidth / 2, bgHeight / 2);
        if (radius > 0) ctx.roundRect(bgLeft, bgTop, bgWidth, bgHeight, radius);
        else ctx.rect(bgLeft, bgTop, bgWidth, bgHeight);

        ctx.fillStyle = bgOptions.backgroundColor;
        ctx.fill();

        if (bgOptions.hasBorder !== false && bgOptions.borderWidth && bgOptions.borderWidth > 0 && bgOptions.borderColor && bgOptions.borderColor !== 'transparent') {
          ctx.strokeStyle = bgOptions.borderColor;
          ctx.lineWidth = bgOptions.borderWidth;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  for (let l = 0; l < lines.length; l++) {
    const line = lines[l];
    
    // Calculate full line width for alignment calculations
    let lineWidth = 0;
    for (const token of line) {
      lineWidth += measureLaidToken(ctx, token, style, style.fontSize).width;
    }

    // Horizontal offset depending on align style
    let drawX = x;
    if (style.align === 'center') {
      drawX = x + (width - lineWidth) / 2;
    } else if (style.align === 'right') {
      drawX = x + (width - lineWidth);
    }

    // Draw tokens sequentially
    for (const token of line) {
      // Only markdown **bold** spans are accents; a bold base weight is just the
      // typeface weight and must not paint the whole text in the accent colour.
      const isEmphasized = token.isBold;
      
      // Styling and colors
      ctx.fillStyle = textColor;
      if (isEmphasized && primaryColorOverride && !style.isCustomColor) {
        // Bold segments can use an accent highlight, unless the user picked a custom text color
        ctx.fillStyle = primaryColorOverride;
      }

      // Add text shadow support
      if (style.hasShadow !== false && style.shadowColor && style.shadowColor !== 'transparent') {
        ctx.shadowColor = style.shadowColor;
        ctx.shadowBlur = style.shadowBlur ?? 4;
        ctx.shadowOffsetX = style.shadowOffsetX ?? 2;
        ctx.shadowOffsetY = style.shadowOffsetY ?? 2;
      } else {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
      }

      // Sets ctx.font for this token (drop cap included) and measures it.
      const tokenWidth = measureLaidToken(ctx, token, style, style.fontSize).width;
      const baselineY = startY + l * lineHeightPx;

      // Bold markdown spans can also work as a marker/highlight, independently
      // from the existing accent text color.
      if (isEmphasized && style.highlightColor && style.highlightColor !== 'transparent') {
        ctx.save();
        ctx.globalAlpha = style.highlightOpacity ?? 0.7;
        ctx.fillStyle = style.highlightColor;
        ctx.fillRect(drawX - 2, baselineY - style.fontSize * 0.78, tokenWidth + 4, Math.max(3, style.fontSize * 0.9));
        ctx.restore();
        ctx.fillStyle = isEmphasized && primaryColorOverride && !style.isCustomColor ? primaryColorOverride : textColor;
      }

      ctx.fillText(token.text, drawX, baselineY);
      if (style.underline && token.text.trim()) {
        ctx.save();
        ctx.strokeStyle = ctx.fillStyle as string;
        ctx.lineWidth = Math.max(1, style.fontSize / 18);
        ctx.beginPath();
        ctx.moveTo(drawX, baselineY + Math.max(2, style.fontSize * 0.08));
        ctx.lineTo(drawX + tokenWidth, baselineY + Math.max(2, style.fontSize * 0.08));
        ctx.stroke();
        ctx.restore();
      }
      drawX += tokenWidth;
    }
    
    // Clear shadows so they don't leak to other elements
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  ctx.restore();
}

// Core rendering executor that draws a template onto a given HTML Canvas
async function renderTemplateFrame(
  canvas: HTMLCanvasElement,
  template: DesignTemplate,
  dynamicTexts: Record<string, string>,
  dynamicImages: GraphicData['dynamicImages'],
  options?: {
    isExport?: boolean;
    paletteOverrides?: {
      primary?: string;
      accent?: string;
      text?: string;
      bg?: string;
      boldHighlight?: string;
    };
    hiddenElements?: string[];
    showGrid?: boolean;
    showSafeMargins?: boolean;
    scale?: number; // scale factor for exporting high-res (e.g. 2 for 2x DPI)
    selectedNodeId?: string | null;
    highlightColor?: string;
    boldHighlightColor?: string;
    editingImageRegionId?: string | null;
    targetVideoRegionId?: string;
    renderPhase?: 'all' | 'background' | 'foreground';
    /** Design pixels per on-screen CSS pixel, so selection handles keep a constant on-screen size. */
    uiScale?: number;
  }
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const scale = options?.scale || 1;
  const width = template.width * scale;
  const height = template.height * scale;
  // Bounds of the photo being edited inside its frame (for the crop handles drawn at the end).
  let cropOverlayBox: TransformBox | null = null;

  canvas.width = width;
  canvas.height = height;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.clearRect(0, 0, width, height);

  // Apply colors
  const primaryColor = options?.paletteOverrides?.primary || template.palette.primary;
  const accentColor = options?.paletteOverrides?.accent || template.palette.accent;
  const textColor = options?.paletteOverrides?.text || template.palette.text;
  const bgColor = options?.paletteOverrides?.bg || template.palette.bg;

  // 1. Draw Canvas Background (Color, Gradient, or Image)
  // When rendering foreground layer for video compositing, leave background transparent
  if (options?.renderPhase !== 'foreground') {
    ctx.save();
    ctx.scale(scale, scale);

    if (template.backgroundGradient) {
      const gradColors = options?.paletteOverrides?.bg 
        ? [bgColor, gradientCompanionColor(bgColor)]
        : template.backgroundGradient.colors;
      
      let gradient: CanvasGradient;
      if (template.backgroundGradient.type === 'radial') {
        gradient = ctx.createRadialGradient(
          template.width / 2, template.height / 2, 50,
          template.width / 2, template.height / 2, Math.max(template.width, template.height) / 2
        );
      } else {
        const angleRad = ((template.backgroundGradient.angle || 0) * Math.PI) / 180;
        const x1 = template.width / 2 - Math.cos(angleRad) * (template.width / 2);
        const y1 = template.height / 2 - Math.sin(angleRad) * (template.height / 2);
        const x2 = template.width / 2 + Math.cos(angleRad) * (template.width / 2);
        const y2 = template.height / 2 + Math.sin(angleRad) * (template.height / 2);
        gradient = ctx.createLinearGradient(x1, y1, x2, y2);
      }

      gradColors.forEach((color, idx) => {
        gradient.addColorStop(idx / (gradColors.length - 1), color);
      });

      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, template.width, template.height);
    } else {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, template.width, template.height);
    }

    // Draw background image if configured
    if (template.backgroundImageUrl) {
      try {
        const bgImg = await loadImage(template.backgroundImageUrl);
        // Cover the canvas without distorting the photo.
        const coverScale = Math.max(template.width / bgImg.width, template.height / bgImg.height) || 1;
        const bgWidth = bgImg.width * coverScale;
        const bgHeight = bgImg.height * coverScale;
        ctx.drawImage(bgImg, (template.width - bgWidth) / 2, (template.height - bgHeight) / 2, bgWidth, bgHeight);
      } catch (err) {
        console.warn('Background image failed to load', err);
      }
    }

    const pattern = template.backgroundPattern;
    if (pattern && pattern.type !== 'none' && pattern.opacity > 0) {
      const gap = Math.max(8, pattern.size || 24);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, pattern.opacity));
      ctx.strokeStyle = pattern.color || '#FFFFFF';
      ctx.fillStyle = pattern.color || '#FFFFFF';
      ctx.lineWidth = 1;
      if (pattern.type === 'grid') {
        for (let x = 0; x <= template.width; x += gap) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, template.height); ctx.stroke();
        }
        for (let y = 0; y <= template.height; y += gap) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(template.width, y); ctx.stroke();
        }
      } else {
        const radius = pattern.type === 'circles' ? Math.max(2, gap * 0.18) : Math.max(1, gap * 0.06);
        for (let y = gap / 2; y < template.height; y += gap) {
          for (let x = gap / 2; x < template.width; x += gap) {
            ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
            pattern.type === 'circles' ? ctx.stroke() : ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    if (template.overlay && template.overlay.opacity > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, template.overlay.opacity));
      ctx.fillStyle = template.overlay.color || '#000000';
      ctx.fillRect(0, 0, template.width, template.height);
      ctx.restore();
    }
    if (template.overlay?.vignette && template.overlay.vignette > 0) {
      const vignette = ctx.createRadialGradient(
        template.width / 2, template.height / 2, Math.min(template.width, template.height) * 0.18,
        template.width / 2, template.height / 2, Math.max(template.width, template.height) * 0.72
      );
      vignette.addColorStop(0, 'rgba(0,0,0,0)');
      vignette.addColorStop(1, `rgba(0,0,0,${Math.min(1, template.overlay.vignette)})`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, template.width, template.height);
    }
    ctx.restore();
  }

  // 2. Render all non-hidden Fixed Elements and Regions
  const renderList = [
    ...template.fixedElements.map((el, idx) => ({ item: el, isRegion: false, order: 0, index: idx, zIndex: el.zIndex ?? 0 })),
    ...template.regions.map((reg, idx) => ({ item: reg, isRegion: true, order: 1, index: idx, zIndex: reg.zIndex ?? 0 }))
  ];

  // Sort by zIndex, then order, then index
  renderList.sort((a, b) => {
    if (a.zIndex !== b.zIndex) {
      return a.zIndex - b.zIndex;
    }
    if (a.order !== b.order) {
      return a.order - b.order;
    }
    return a.index - b.index;
  });

  const videoNodeIndex = options?.targetVideoRegionId
    ? renderList.findIndex(n => n.isRegion && n.item.id === options.targetVideoRegionId)
    : -1;

  // Draw elements based on sorted order
  for (let i = 0; i < renderList.length; i++) {
    const node = renderList[i];
    const id = node.item.id;
    if (options?.hiddenElements?.includes(id) || (node.item as any).hidden) {
      continue; // Skip rendering
    }

    // Layer filtering for video compositing
    if (options?.renderPhase === 'background' && videoNodeIndex !== -1) {
      if (i >= videoNodeIndex) continue; // Only draw elements sorted before video
    } else if (options?.renderPhase === 'foreground' && videoNodeIndex !== -1) {
      if (i <= videoNodeIndex) continue; // Only draw elements sorted after video
    }

    ctx.save();
    ctx.scale(scale, scale);

    const transformNode = node.item as Region | FixedElement;
    const isCenteredCircle = !node.isRegion && (transformNode as FixedElement).type === 'shape' && (transformNode as FixedElement).shapeType === 'circle';
    const transformCenterX = isCenteredCircle ? transformNode.x : transformNode.x + transformNode.width / 2;
    const transformCenterY = isCenteredCircle ? transformNode.y : transformNode.y + transformNode.height / 2;
    if (transformNode.rotation || transformNode.skewX || transformNode.skewY) {
      ctx.translate(transformCenterX, transformCenterY);
      if (transformNode.rotation) ctx.rotate(transformNode.rotation * Math.PI / 180);
      ctx.transform(1, Math.tan((transformNode.skewY || 0) * Math.PI / 180), Math.tan((transformNode.skewX || 0) * Math.PI / 180), 1, 0, 0);
      ctx.translate(-transformCenterX, -transformCenterY);
    }
    if (transformNode.blendMode) ctx.globalCompositeOperation = transformNode.blendMode;
    const nodeShadowEnabled = transformNode.hasShadow !== false && !!transformNode.shadowColor &&
      !!(transformNode.shadowBlur || transformNode.shadowOffsetX || transformNode.shadowOffsetY);
    if (nodeShadowEnabled) {
      ctx.shadowColor = transformNode.shadowColor;
      ctx.shadowBlur = transformNode.shadowBlur || 0;
      ctx.shadowOffsetX = transformNode.shadowOffsetX || 0;
      ctx.shadowOffsetY = transformNode.shadowOffsetY || 0;
    }

    if (node.isRegion) {
      const reg = node.item as Region;
      ctx.globalAlpha = reg.opacity ?? 1;
      const fitTextBackground = usesFittedTextBackground(reg);

      // Draw Region background/borders (only if not fitting to text)
      const shouldDrawOuterBg = reg.hasBackground !== false && reg.backgroundColor && reg.backgroundColor !== 'transparent' && !fitTextBackground;
      if (shouldDrawOuterBg) {
        ctx.fillStyle = reg.backgroundColor;
        ctx.beginPath();
        if (reg.borderRadius > 0) {
          ctx.roundRect(reg.x, reg.y, reg.width, reg.height, reg.borderRadius);
        } else {
          ctx.rect(reg.x, reg.y, reg.width, reg.height);
        }
        ctx.fill();
      }

      // Draw Content depending on Region type
      if (reg.type === 'image') {
        const customImgData = dynamicImages[reg.id];
        const imageUrl = customImgData?.url || reg.placeholderImage;

        if (imageUrl) {
          try {
            const img = await loadImage(imageUrl);
            
            // Calculate standard cover fit dimensions
            const padding = Math.max(0, reg.padding || 0);
            const contentX = reg.x + padding;
            const contentY = reg.y + padding;
            const contentWidth = Math.max(1, reg.width - padding * 2);
            const contentHeight = Math.max(1, reg.height - padding * 2);
            const imgRatio = img.width / img.height;
            const regRatio = contentWidth / contentHeight;
            let drawWidth = contentWidth;
            let drawHeight = contentHeight;

            if (reg.objectFit === 'fill') {
              drawWidth = contentWidth;
              drawHeight = contentHeight;
            } else if (reg.objectFit === 'contain') {
              if (imgRatio > regRatio) drawHeight = contentWidth / imgRatio;
              else drawWidth = contentHeight * imgRatio;
            } else if (imgRatio > regRatio) {
              // Image is wider than region
              drawWidth = contentHeight * imgRatio;
            } else {
              // Image is taller than region
              drawHeight = contentWidth / imgRatio;
            }

            const rotation = customImgData?.rotation ?? 0; // In degrees
            let offsetX = customImgData?.offsetX ?? 0;
            let offsetY = customImgData?.offsetY ?? 0;
            let finalDrawWidth = drawWidth * (customImgData?.scale ?? 1.0);
            let finalDrawHeight = drawHeight * (customImgData?.scale ?? 1.0);

            // Cover frames: the photo always fills the frame - never smaller than it, and no
            // empty corner after pan or rotation (rotation zooms in just enough).
            if (reg.objectFit !== 'fill' && reg.objectFit !== 'contain') {
              const placement = computeCoverPlacement({
                imageWidth: img.width, imageHeight: img.height,
                frameWidth: contentWidth, frameHeight: contentHeight,
                scale: customImgData?.scale, offsetX, offsetY, rotation,
              });
              finalDrawWidth = placement.drawWidth;
              finalDrawHeight = placement.drawHeight;
              offsetX = placement.offsetX;
              offsetY = placement.offsetY;
            }

            // Center of the image container
            const centerX = contentX + contentWidth / 2;
            const centerY = contentY + contentHeight / 2;

            let hasRenderedShadowBuffer = false;
            // Canvas clipping normally cuts off an image's shadow. Render a clipped
            // copy to a transparent buffer first, then shadow that buffer as one layer.
            if (nodeShadowEnabled && reg.clipImage !== false) {
              const shadowScale = scale || 1;
              const shadowW = Math.max(1, Math.ceil(reg.width * shadowScale));
              const shadowH = Math.max(1, Math.ceil(reg.height * shadowScale));
              const shadowCanvas = getSharedShadowCanvas(shadowW, shadowH);
              const shadowCtx = shadowCanvas.getContext('2d');
              if (shadowCtx) {
                shadowCtx.clearRect(0, 0, shadowW, shadowH);
                shadowCtx.save();
                shadowCtx.imageSmoothingEnabled = true;
                shadowCtx.imageSmoothingQuality = 'high';
                shadowCtx.scale(shadowScale, shadowScale);
                shadowCtx.beginPath();
                if (reg.borderRadius > 0) shadowCtx.roundRect(0, 0, reg.width, reg.height, reg.borderRadius);
                else shadowCtx.rect(0, 0, reg.width, reg.height);
                shadowCtx.clip();
                shadowCtx.translate(contentX - reg.x + contentWidth / 2 + offsetX, contentY - reg.y + contentHeight / 2 + offsetY);
                if (rotation !== 0) shadowCtx.rotate((rotation * Math.PI) / 180);
                shadowCtx.drawImage(img, -finalDrawWidth / 2, -finalDrawHeight / 2, finalDrawWidth, finalDrawHeight);
                shadowCtx.restore();
                ctx.drawImage(shadowCanvas, reg.x, reg.y, reg.width, reg.height);
                ctx.shadowColor = 'transparent';
                ctx.shadowBlur = 0;
                ctx.shadowOffsetX = 0;
                ctx.shadowOffsetY = 0;
                hasRenderedShadowBuffer = true;
              }
            }

            // Draw unclipped, semi-transparent preview if this image region is currently being edited with mouse
            if (options?.editingImageRegionId === reg.id) {
              ctx.save();
              ctx.globalAlpha = 0.35;
              ctx.translate(centerX + offsetX, centerY + offsetY);
              if (rotation !== 0) {
                ctx.rotate((rotation * Math.PI) / 180);
              }
              ctx.drawImage(img, -finalDrawWidth / 2, -finalDrawHeight / 2, finalDrawWidth, finalDrawHeight);
              
              ctx.restore();

              // World-space box of the photo (frame rotation + photo rotation) for its handles.
              const frameAngle = ((reg.rotation || 0) * Math.PI) / 180;
              const photoCenterX = centerX + offsetX * Math.cos(frameAngle) - offsetY * Math.sin(frameAngle);
              const photoCenterY = centerY + offsetX * Math.sin(frameAngle) + offsetY * Math.cos(frameAngle);
              cropOverlayBox = {
                x: photoCenterX - finalDrawWidth / 2, y: photoCenterY - finalDrawHeight / 2,
                width: finalDrawWidth, height: finalDrawHeight, rotation: (reg.rotation || 0) + rotation,
              };
            }

            if (!hasRenderedShadowBuffer) {
              ctx.save();
              const shouldClip = reg.clipImage !== false;
              if (shouldClip) {
                // Apply clipping path to region bounding box (with border-radius support)
                ctx.beginPath();
                if (reg.borderRadius > 0) {
                  ctx.roundRect(reg.x, reg.y, reg.width, reg.height, reg.borderRadius);
                } else {
                  ctx.rect(reg.x, reg.y, reg.width, reg.height);
                }
                ctx.clip();
              }

              ctx.translate(centerX + offsetX, centerY + offsetY);
              if (rotation !== 0) {
                ctx.rotate((rotation * Math.PI) / 180);
              }

              // Draw image centered inside translation matrix
              ctx.drawImage(img, -finalDrawWidth / 2, -finalDrawHeight / 2, finalDrawWidth, finalDrawHeight);
              ctx.restore();
            }

            // If this region contains a video and we are NOT in export mode, draw a small video indicator badge
            if (customImgData?.isVideo && !options?.isExport) {
              ctx.save();
              const badgeW = 64;
              const badgeH = 24;
              const badgeX = reg.x + reg.width - badgeW - 12;
              const badgeY = reg.y + reg.height - badgeH - 12;

              ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
              ctx.beginPath();
              ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 12);
              ctx.fill();

              ctx.fillStyle = '#FFFFFF';
              ctx.font = 'bold 10px sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('▶ MP4', badgeX + badgeW / 2, badgeY + badgeH / 2);
              ctx.restore();
            }
          } catch (err) {
            console.warn(`Failed to load region image: ${imageUrl}`, err);
            // Fallback warning text in canvas
            ctx.fillStyle = '#3A3A3C';
            ctx.fillRect(reg.x, reg.y, reg.width, reg.height);
            const fallbackSize = Math.max(14, Math.min(48, reg.width / 14, reg.height / 4));
            ctx.font = `600 ${fallbackSize}px ${SANS_FALLBACK}`;
            ctx.fillStyle = 'rgba(255,255,255,0.72)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Resim yüklenemedi', reg.x + reg.width / 2, reg.y + reg.height / 2, Math.max(1, reg.width - fallbackSize));
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
          }
        }
      } else if (reg.type === 'text' && reg.textStyle) {
        const textValue = dynamicTexts[reg.id] !== undefined ? dynamicTexts[reg.id] : (reg.placeholderText || '');
        const textStyleCopy = { ...reg.textStyle };
        if (nodeShadowEnabled) {
          textStyleCopy.hasShadow = true;
          textStyleCopy.shadowColor = reg.shadowColor;
          textStyleCopy.shadowBlur = reg.shadowBlur ?? 16;
          textStyleCopy.shadowOffsetX = reg.shadowOffsetX ?? 0;
          textStyleCopy.shadowOffsetY = reg.shadowOffsetY ?? 8;
        }

        // Override text colors if needed
        if (!textStyleCopy.isCustomColor) {
          if (textStyleCopy.color === '#0F172A' || textStyleCopy.color === '#000000' || textStyleCopy.color === '#111827' || textStyleCopy.color === 'rgba(255,255,255,0.95)') {
            textStyleCopy.color = textColor;
          } else if (textStyleCopy.color === '#6C5CE7' || textStyleCopy.color === '#FF6B1A') {
            textStyleCopy.color = primaryColor || '#FF6B1A';
          }
        }

        const resolvedBorderColor = (reg.borderColor === '#6C5CE7' || reg.borderColor === '#6C5CE7') ? primaryColor : ((reg.borderColor === '#FF9F0A' || reg.borderColor === '#FF9F0A') ? accentColor : reg.borderColor);

        drawFormattedText(
          ctx,
          textValue,
          reg.x + Math.max(0, reg.padding || 0),
          reg.y + Math.max(0, reg.padding || 0),
          Math.max(1, reg.width - Math.max(0, reg.padding || 0) * 2),
          Math.max(1, reg.height - Math.max(0, reg.padding || 0) * 2),
          textStyleCopy,
          options?.boldHighlightColor || options?.paletteOverrides?.boldHighlight || template.palette.boldHighlight || primaryColor, // allows using custom or primary color highlight for bold texts
          fitTextBackground ? {
            backgroundColor: reg.backgroundColor,
            borderColor: resolvedBorderColor,
            borderWidth: reg.borderWidth,
            borderRadius: reg.borderRadius,
            opacity: reg.opacity,
            hasBackground: reg.hasBackground,
            hasBorder: reg.hasBorder,
            paddingX: reg.backgroundPaddingX,
            paddingY: reg.backgroundPaddingY
          } : undefined
        );
      }

      // Draw Region Border (only if not fitting to text)
      const hasFittedTextBg = fitTextBackground && reg.hasBackground !== false && !!reg.backgroundColor && reg.backgroundColor !== 'transparent';
      const shouldDrawOuterBorder = reg.hasBorder !== false && reg.borderWidth > 0 && reg.borderColor && reg.borderColor !== 'transparent' && !hasFittedTextBg;
      if (shouldDrawOuterBorder) {
        ctx.strokeStyle = (reg.borderColor === '#6C5CE7' || reg.borderColor === '#6C5CE7') ? primaryColor : ((reg.borderColor === '#FF9F0A' || reg.borderColor === '#FF9F0A') ? accentColor : reg.borderColor);
        ctx.lineWidth = reg.borderWidth;
        ctx.beginPath();
        if (reg.borderRadius > 0) {
          ctx.roundRect(reg.x, reg.y, reg.width, reg.height, reg.borderRadius);
        } else {
          ctx.rect(reg.x, reg.y, reg.width, reg.height);
        }
        ctx.stroke();
      }

    } else {
      // Draw Fixed Elements (Branding, Logos, Shapes, Static text)
      const el = node.item as FixedElement;
      ctx.globalAlpha = el.opacity ?? 1;

      if (el.type === 'shape') {
        const color = el.backgroundColor || el.color || accentColor;
        ctx.fillStyle = (color === '#FF9F0A' || color === '#FF9F0A' || color === '#FF9F0A') ? accentColor : ((color === '#6C5CE7' || color === '#6C5CE7') ? primaryColor : color);
        ctx.globalAlpha = el.opacity ?? 1;

        if (el.shapeType === 'rect') {
          ctx.beginPath();
          if (el.borderRadius && el.borderRadius > 0) {
            ctx.roundRect(el.x, el.y, el.width, el.height, el.borderRadius);
          } else {
            ctx.rect(el.x, el.y, el.width, el.height);
          }
          ctx.fill();
          if (el.borderWidth && el.borderColor) {
            ctx.strokeStyle = el.borderColor;
            ctx.lineWidth = el.borderWidth;
            ctx.stroke();
          }
        } else if (el.shapeType === 'circle') {
          ctx.beginPath();
          ctx.arc(el.x, el.y, el.width / 2, 0, Math.PI * 2);
          ctx.fill();
          if (el.borderWidth && el.borderColor) {
            ctx.strokeStyle = el.borderColor;
            ctx.lineWidth = el.borderWidth;
            ctx.stroke();
          }
        } else if (el.shapeType === 'line') {
          ctx.strokeStyle = color;
          ctx.lineWidth = el.height || 2;
          ctx.beginPath();
          ctx.moveTo(el.x, el.y);
          ctx.lineTo(el.x + el.width, el.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else if (el.type === 'logo' || el.type === 'social') {
        ctx.save();
        if (el.textStyle?.letterSpacing !== undefined) {
          ctx.letterSpacing = `${el.textStyle.letterSpacing}px`;
        }
        const color = el.textStyle?.color || textColor;
        const resolvedColor = color === '#6C5CE7' ? primaryColor : (color === 'rgba(255,255,255,0.72)' || color === 'rgba(255,255,255,0.72)' ? textColor : color);

        const logoIsImage = el.type === 'logo' && !!el.content && (/^(data:image\/|blob:|https?:\/\/)/.test(el.content));
        if (logoIsImage) {
          try {
            const logo = await loadImage(el.content!);
            const imageRatio = logo.width / logo.height;
            const boxRatio = el.width / el.height;
            const drawWidth = imageRatio > boxRatio ? el.width : el.height * imageRatio;
            const drawHeight = imageRatio > boxRatio ? el.width / imageRatio : el.height;
            ctx.drawImage(logo, el.x + (el.width - drawWidth) / 2, el.y + (el.height - drawHeight) / 2, drawWidth, drawHeight);
          } catch (error) {
            console.warn('Logo image failed to load', error);
          }
          ctx.restore();
          ctx.restore();
          continue;
        }

        const hasIcon = !!el.iconType && el.iconType !== 'none';
        const iconWidth = hasIcon ? (el.textStyle ? el.textStyle.fontSize * 1.3 : 24) : 0;
        // Labels longer than their box shrink instead of running past it.
        const labelSize = el.content && el.textStyle
          ? fitSingleLineFontSize(ctx, el.content, el.textStyle.fontFamily, el.textStyle.fontSize, el.textStyle.fontWeight, el.width - (hasIcon ? iconWidth + 10 : 0))
          : 0;

        if (hasIcon) {
          const iconY = el.y + (el.height - iconWidth) / 2;
          
          let iconX = el.x;
          if (el.textStyle?.align === 'center' || el.textStyle?.align === 'right') {
            // Measure full text width to place the icon + text combo
            const textWidth = el.content ? ctx.measureText(el.content).width : 0;
            const comboWidth = iconWidth + 10 + textWidth;
            iconX = el.textStyle.align === 'center' ? el.x + (el.width - comboWidth) / 2 : el.x + el.width - comboWidth;
          }

          drawSocialIcon(ctx, el.iconType!, iconX, iconY, iconWidth, resolvedColor);
        }

        if (el.content && el.textStyle) {
          ctx.fillStyle = resolvedColor;
          ctx.font = getFontString(el.textStyle.fontFamily, labelSize, el.textStyle.fontWeight === 'bold', false, el.textStyle.fontWeight);
          
          let textX = el.x + (iconWidth > 0 ? iconWidth + 10 : 0);
          let textY = el.y + el.height / 2 + labelSize * 0.35; // centered vertically

          if (el.textStyle.align === 'center') {
            ctx.textAlign = 'center';
            textX = el.x + el.width / 2 + (iconWidth > 0 ? (iconWidth + 10) / 2 : 0);
          } else if (el.textStyle.align === 'right') {
            ctx.textAlign = 'right';
            textX = el.x + el.width;
          } else {
            ctx.textAlign = 'left';
          }

          ctx.fillText(el.content, textX, textY);
          ctx.textAlign = 'left'; // reset
        }
        ctx.restore();
      } else if (el.type === 'text' && el.textStyle && el.content) {
        ctx.save();
        if (el.textStyle.letterSpacing !== undefined) {
          ctx.letterSpacing = `${el.textStyle.letterSpacing}px`;
        }
        // Simple static text
        const color = el.textStyle.color || textColor;
        const resolvedColor = el.textStyle.isCustomColor
          ? color
          : (color === '#34C759' ? '#34C759' : (color === '#6C5CE7' ? primaryColor : color));

        ctx.fillStyle = resolvedColor;
        const staticSize = fitSingleLineFontSize(ctx, el.content, el.textStyle.fontFamily, el.textStyle.fontSize, el.textStyle.fontWeight, el.width);
        
        let textX = el.x;
        let textY = el.y + el.height / 2 + staticSize * 0.35;

        if (el.textStyle.align === 'center') {
          ctx.textAlign = 'center';
          textX = el.x + el.width / 2;
        } else if (el.textStyle.align === 'right') {
          ctx.textAlign = 'right';
          textX = el.x + el.width;
        } else {
          ctx.textAlign = 'left';
        }

        ctx.fillText(el.content, textX, textY);
        if (el.textStyle.underline) {
          const textWidth = ctx.measureText(el.content).width;
          const startX = el.textStyle.align === 'center' ? textX - textWidth / 2 : el.textStyle.align === 'right' ? textX - textWidth : textX;
          ctx.beginPath();
          ctx.moveTo(startX, textY + Math.max(2, staticSize * 0.08));
          ctx.lineTo(startX + textWidth, textY + Math.max(2, staticSize * 0.08));
          ctx.strokeStyle = resolvedColor;
          ctx.lineWidth = Math.max(1, staticSize / 18);
          ctx.stroke();
        }
        ctx.textAlign = 'left';
        ctx.restore();
      }
    }

    ctx.restore();
  }

  // 2.5 Draw Selection/Resize Handles ONLY when editing on canvas (Never during export)
  if (!options?.isExport) {
    ctx.save();
    ctx.scale(scale, scale);

    const activeHighlight = options?.highlightColor || '#FF6B1A';
    // Handles are drawn into the bitmap; size them in on-screen pixels (6px radius)
    // so they stay visible on a phone-sized preview of a 1080px design.
    const uiScale = options?.uiScale && options.uiScale > 0 ? options.uiScale : Math.max(1, template.width / 720);
    const handleRadius = 6 * uiScale;
    const outlineWidth = 2 * uiScale;
    const handleStroke = 2.5 * uiScale;

    const drawHandles = (box: TransformBox, ids: HandleId[], outlineColor: string, dashed = false, rotateBelow = true) => {
      // Outline follows the layer's rotation.
      const corners = getHandlePoints(box, ['nw', 'ne', 'se', 'sw'], 0);
      ctx.beginPath();
      corners.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlineWidth;
      ctx.setLineDash(dashed ? [5 * uiScale, 4 * uiScale] : []);
      ctx.stroke();
      ctx.setLineDash([]);

      const angle = ((box.rotation || 0) * Math.PI) / 180;
      for (const point of getHandlePoints(box, ids, ROTATE_HANDLE_GAP_PX * uiScale, rotateBelow)) {
        ctx.save();
        ctx.translate(point.x, point.y);
        ctx.rotate(angle);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = handleStroke * 0.7;
        ctx.shadowColor = 'rgba(0,0,0,0.35)';
        ctx.shadowBlur = 4 * uiScale;
        ctx.beginPath();
        if (point.id === 'rotate') {
          ctx.arc(0, 0, handleRadius * 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.stroke();
          // Circular arrow glyph
          const r = handleRadius * 0.75;
          ctx.beginPath();
          ctx.arc(0, 0, r, -Math.PI * 0.15, Math.PI * 1.35);
          ctx.strokeStyle = '#1D1D1F';
          ctx.lineWidth = 1.6 * uiScale;
          ctx.stroke();
          const tipX = r * Math.cos(-Math.PI * 0.15);
          const tipY = r * Math.sin(-Math.PI * 0.15);
          ctx.beginPath();
          ctx.moveTo(tipX + 3 * uiScale, tipY - 1 * uiScale);
          ctx.lineTo(tipX, tipY);
          ctx.lineTo(tipX - 0.5 * uiScale, tipY - 3.5 * uiScale);
          ctx.stroke();
        } else if (point.id === 'n' || point.id === 's') {
          ctx.roundRect(-handleRadius * 1.5, -handleRadius * 0.55, handleRadius * 3, handleRadius * 1.1, handleRadius * 0.55);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.stroke();
        } else if (point.id === 'e' || point.id === 'w') {
          ctx.roundRect(-handleRadius * 0.55, -handleRadius * 1.5, handleRadius * 1.1, handleRadius * 3, handleRadius * 0.55);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.stroke();
        } else {
          ctx.arc(0, 0, handleRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowColor = 'transparent';
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    // Photo inside its frame (double-click): handles on the photo itself - corners zoom, the
    // round handle rotates; the frame keeps its plain outline.
    if (options?.editingImageRegionId && cropOverlayBox) {
      const frame = template.regions.find(r => r.id === options.editingImageRegionId);
      drawHandles(cropOverlayBox, [], '#34C759', true);
      if (frame) {
        const frameBox = layerBox(frame, true);
        const below = rotateHandleFitsBelow(frameBox, template.height, ROTATE_HANDLE_GAP_PX * uiScale);
        drawHandles(frameBox, ['nw', 'ne', 'se', 'sw', 'rotate'], '#34C759', false, below);
      }
    } else {
      // Outline and handles only for the selected layer; locked layers get the outline only.
      for (const reg of template.regions) {
        if (options?.hiddenElements?.includes(reg.id) || reg.hidden) continue;
        if (reg.id !== options?.selectedNodeId) continue;
        const regBox = layerBox(reg, true);
        drawHandles(regBox, reg.locked ? [] : handlesForLayer(reg, true), activeHighlight, false, rotateHandleFitsBelow(regBox, template.height, ROTATE_HANDLE_GAP_PX * uiScale));
      }
      for (const el of template.fixedElements) {
        if (options?.hiddenElements?.includes(el.id) || el.hidden) continue;
        if (el.id !== options?.selectedNodeId) continue;
        if (el.type === 'shape' && el.shapeType === 'circle') {
          ctx.beginPath();
          ctx.arc(el.x, el.y, el.width / 2, 0, Math.PI * 2);
          ctx.strokeStyle = activeHighlight;
          ctx.lineWidth = outlineWidth;
          ctx.stroke();
        }
        const elBox = layerBox(el, false);
        drawHandles(elBox, el.locked ? [] : handlesForLayer(el, false), activeHighlight, false, rotateHandleFitsBelow(elBox, template.height, ROTATE_HANDLE_GAP_PX * uiScale));
      }
    }

    ctx.restore();
  }

  // 3. Draw alignment Grid if requested
  if (options?.showGrid) {
    ctx.save();
    ctx.scale(scale, scale);
    const activeHighlight = options?.paletteOverrides?.accent || '#FF6B1A';
    ctx.strokeStyle = activeHighlight.startsWith('#') 
      ? `${activeHighlight}26` // Hex transparency 15%
      : 'rgba(255, 107, 26, 0.15)';
    ctx.lineWidth = 1;

    // Draw grid lines
    const step = 50;
    ctx.beginPath();
    // Verticals
    for (let x = 0; x < template.width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, template.height);
    }
    // Horizontals
    for (let y = 0; y < template.height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(template.width, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4. Draw Safe margins outline if requested
  if (options?.showSafeMargins) {
    ctx.save();
    ctx.scale(scale, scale);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)'; // clean red safe boundary
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(40, 40, template.width - 80, template.height - 80);
    ctx.restore();
  }
}

const renderVersions = new WeakMap<HTMLCanvasElement, number>();
const fontLoads = new Map<string, Promise<unknown>>();

/**
 * Loads every face the renderer may ask for (regular, bold, black, italic) before
 * drawing; otherwise the first render measures and paints with a fallback font.
 */
function preloadTemplateFonts(template: DesignTemplate): Promise<unknown> | undefined {
  if (typeof document === 'undefined' || !document.fonts) return undefined;
  const layers = [...template.regions, ...template.fixedElements, ...(template.pages || []).flatMap(page => [...page.regions, ...page.fixedElements])];
  const families = new Set(layers.map(layer => layer.textStyle?.fontFamily).filter(Boolean).map(family => primaryFontFamily(family)));
  const loads: Promise<unknown>[] = [];
  for (const family of families) {
    if (GENERIC_FONT_NAMES.has(family.toLowerCase())) continue;
    for (const face of ['400', '700', '900', 'italic 400', 'italic 700']) {
      const font = `${face} 16px "${family}"`;
      if (!fontLoads.has(font)) fontLoads.set(font, document.fonts.load(font).catch(() => undefined));
      loads.push(fontLoads.get(font)!);
    }
  }
  return loads.length ? Promise.all(loads) : undefined;
}

/** Design pixels per CSS pixel of the visible design (accounts for object-contain letterboxing). */
function measureUiScale(target: HTMLCanvasElement, template: DesignTemplate): number | undefined {
  const cssWidth = target.clientWidth;
  const cssHeight = target.clientHeight;
  if (!cssWidth || !cssHeight) return undefined;
  const shownWidth = Math.min(cssWidth, cssHeight * (template.width / template.height));
  return shownWidth > 0 ? template.width / shownWidth : undefined;
}

export async function renderTemplateToCanvas(...args: Parameters<typeof renderTemplateFrame>) {
  const [target, template, texts, images, options] = args;
  const version = (renderVersions.get(target) || 0) + 1;
  renderVersions.set(target, version);
  // Only yield when fonts actually need loading, so a render starts synchronously otherwise.
  const fontsReady = preloadTemplateFonts(template);
  if (fontsReady) await fontsReady;
  const draft = document.createElement('canvas');
  await renderTemplateFrame(draft, template, texts, images, { ...options, uiScale: options?.uiScale ?? measureUiScale(target, template) });
  if (renderVersions.get(target) !== version) return;
  target.width = draft.width;
  target.height = draft.height;
  target.getContext('2d')?.drawImage(draft, 0, 0);
}
