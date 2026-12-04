import test from 'node:test';
import assert from 'node:assert/strict';
import { cssFontFamily, drawFormattedText, fitTextToBox, gradientCompanionColor, primaryFontFamily } from '../src/canvasRenderer';
import type { TextStyle } from '../src/types';

/** Fake 2D context: every glyph is half the font size wide. Records fillText calls. */
function createContext() {
  const drawn: Array<{ text: string; x: number; y: number; font: string; fillStyle: string }> = [];
  const clips: number[] = [];
  const context = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 0, globalAlpha: 1,
    shadowColor: '', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    save() {}, restore() {}, beginPath() {}, fill() {}, stroke() {}, rect() {}, roundRect() {}, fillRect() {},
    clip() { clips.push(1); },
    moveTo() {}, lineTo() {},
    measureText(value: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] || 10);
      return { width: Array.from(value).length * size * 0.5, actualBoundingBoxAscent: size * 0.7, actualBoundingBoxDescent: size * 0.2 };
    },
    fillText(text: string, x: number, y: number) { drawn.push({ text, x, y, font: this.font, fillStyle: String(this.fillStyle) }); },
  };
  return { context: context as unknown as CanvasRenderingContext2D, drawn, clips };
}

const baseStyle: TextStyle = { fontFamily: 'Inter', fontSize: 40, color: '#ffffff', fontWeight: 'normal', lineHeight: 1.2, align: 'left' };

test('font families are normalised whether stored bare or as a CSS list', () => {
  assert.equal(primaryFontFamily("'Playfair Display', serif"), 'Playfair Display');
  assert.equal(primaryFontFamily('Space Grotesk'), 'Space Grotesk');
  assert.equal(primaryFontFamily(''), 'Inter');
  assert.match(cssFontFamily("'Playfair Display', serif"), /^"Playfair Display", .*serif$/);
  assert.ok(!cssFontFamily("'Playfair Display', serif").includes(`"'`));
  assert.equal(cssFontFamily('-apple-system, sans-serif'), '-apple-system, sans-serif');
});

test('text that fits keeps its size', () => {
  const { context } = createContext();
  const fit = fitTextToBox(context, 'Kısa başlık', 600, 100, baseStyle);
  assert.equal(fit.fontSize, 40);
  assert.equal(fit.lines.length, 1);
  assert.equal(fit.overflow, false);
});

test('long text shrinks until every line fits inside the box', () => {
  const { context } = createContext();
  const text = 'Bu çok uzun bir başlık metni kutuya sığmayacak kadar uzun yazıldı ve küçülmesi gerekiyor';
  const fit = fitTextToBox(context, text, 400, 120, baseStyle);
  assert.ok(fit.fontSize < 40);
  assert.ok(fit.fontSize >= 14);
  assert.ok(fit.lines.length * fit.fontSize * 1.2 <= 120.5);
  assert.equal(fit.overflow, false);
});

test('a single word wider than the box shrinks, then breaks instead of leaving the canvas', () => {
  const { context, drawn } = createContext();
  const word = 'Muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine';
  drawFormattedText(context, word, 0, 0, 300, 400, baseStyle);
  assert.ok(drawn.length > 1, 'word is split over several lines');
  for (const call of drawn) {
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(call.font)![1]);
    assert.ok(Array.from(call.text).length * size * 0.5 <= 300.5, `"${call.text}" fits the box`);
  }
  assert.equal(drawn.map(call => call.text).join(''), word);
});

test('a bold base weight does not paint the whole text in the accent colour', () => {
  const { context, drawn } = createContext();
  drawFormattedText(context, 'Yeni **Şablon** Başlığı', 0, 0, 800, 100, { ...baseStyle, fontWeight: 'bold' }, '#ff6b1a');
  const accent = drawn.filter(call => call.fillStyle === '#ff6b1a').map(call => call.text);
  assert.deepEqual(accent, ['Şablon']);
});

test('drop cap advances by its enlarged width', () => {
  const { context, drawn } = createContext();
  drawFormattedText(context, 'Merhaba dünya', 0, 0, 800, 200, { ...baseStyle, dropCap: true });
  const [first, space] = drawn;
  // "Merhaba" at 1.65 × 40px = 66px → 7 glyphs × 33px.
  assert.equal(space.x - first.x, 7 * 66 * 0.5);
});

test('changed gradient colour gets a companion stop from the same hue family', () => {
  assert.equal(gradientCompanionColor('#ffffff'), '#b8b8b8');
  assert.equal(gradientCompanionColor('#000000'), '#383838');
  assert.equal(gradientCompanionColor('rgb(1,2,3)'), 'rgb(1,2,3)');
});
