import test from 'node:test';
import assert from 'node:assert/strict';
import { resizeTemplate } from '../src/utils/templateResize';
import type { DesignTemplate } from '../src/types';

const template = {
  id: 'resize-test', name: 'Boyut testi', width: 1000, height: 1000,
  backgroundColor: '#fff', palette: { primary: '#000', accent: '#000', text: '#000', bg: '#fff' },
  regions: [{
    id: 'title', name: 'Başlık', type: 'text', x: 100, y: 200, width: 800, height: 100,
    backgroundColor: 'transparent', opacity: 1, borderColor: '#000', borderWidth: 2, borderRadius: 10,
    isDynamic: true, textStyle: { fontFamily: 'Inter', fontSize: 40, color: '#000', fontWeight: 'bold', lineHeight: 1.2, align: 'left' },
  }],
  fixedElements: [],
  pages: [{ id: 'page-1', name: 'Sayfa 1', regions: [{
    id: 'image', name: 'Görsel', type: 'image', x: 100, y: 100, width: 400, height: 400,
    backgroundColor: '#eee', opacity: 1, borderColor: '#000', borderWidth: 2, borderRadius: 20, isDynamic: true,
  }], fixedElements: [] }],
} as DesignTemplate;

test('template resize scales every page uniformly and preserves the source template', () => {
  const resized = resizeTemplate(template, 1080, 1350);
  assert.equal(resized.width, 1080);
  assert.equal(resized.height, 1350);
  // Uniform scale (1.08) keeps proportions; the layer keeps its relative centre.
  assert.deepEqual([resized.regions[0].x, resized.regions[0].y], [108, 283.5]);
  assert.deepEqual([resized.regions[0].width, resized.regions[0].height], [864, 108]);
  assert.equal(resized.regions[0].textStyle?.fontSize, 43.2);
  assert.deepEqual([resized.pages![0].regions[0].width, resized.pages![0].regions[0].height], [432, 432]);
  assert.equal(template.width, 1000);
  assert.equal(template.pages![0].regions[0].width, 400);
});

test('template resize stretches full-bleed layers and keeps frames inside the canvas', () => {
  const source = {
    ...template,
    regions: [
      { ...template.pages![0].regions[0], id: 'bg', x: 0, y: 0, width: 1000, height: 1000 },
      { ...template.pages![0].regions[0], id: 'corner', x: 600, y: 800, width: 400, height: 200 },
    ],
    fixedElements: [
      { id: 'dot', name: 'Nokta', type: 'shape', shapeType: 'circle', x: 500, y: 500, width: 100, height: 100 },
    ],
    pages: undefined,
  } as DesignTemplate;
  const story = resizeTemplate(source, 1000, 1800);
  const [bg, corner] = story.regions;
  assert.deepEqual([bg.x, bg.y, bg.width, bg.height], [0, 0, 1000, 1800]);
  assert.deepEqual([corner.width, corner.height], [400, 200]);
  assert.ok(corner.x + corner.width <= 1000 && corner.y + corner.height <= 1800);
  const dot = story.fixedElements[0];
  assert.deepEqual([dot.x, dot.y, dot.width], [500, 900, 100]);
});

test('page resize scales crop offsets of uploaded images', async () => {
  const { resizePageLayout } = await import('../src/utils/templateResize');
  const page = { regions: [], fixedElements: [], dynamicImages: { photo: { url: 'x', scale: 1, offsetX: 40, offsetY: -20 } } };
  const resized = resizePageLayout(page, 1000, 1000, 500, 800);
  assert.deepEqual([resized.dynamicImages.photo.offsetX, resized.dynamicImages.photo.offsetY], [20, -10]);
});

test('template resize rejects invalid dimensions', () => {
  assert.throws(() => resizeTemplate(template, 0, 1080), /pozitif/);
});
