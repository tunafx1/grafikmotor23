import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCoverPlacement, splitRotation, normalizeRotation } from '../src/utils/imageCover';

/** Every frame corner must lie inside the rotated, offset image rectangle. */
function assertCovers(input: Parameters<typeof computeCoverPlacement>[0]) {
  const r = computeCoverPlacement(input);
  const t = ((input.rotation ?? 0) * Math.PI) / 180;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [sx * input.frameWidth / 2, sy * input.frameHeight / 2]);
  for (const [cx, cy] of corners) {
    const dx = cx - r.offsetX, dy = cy - r.offsetY;
    const lx = dx * Math.cos(t) + dy * Math.sin(t);
    const ly = -dx * Math.sin(t) + dy * Math.cos(t);
    assert.ok(Math.abs(lx) <= r.drawWidth / 2 + 1e-6, `corner x outside: ${JSON.stringify({ input, r })}`);
    assert.ok(Math.abs(ly) <= r.drawHeight / 2 + 1e-6, `corner y outside: ${JSON.stringify({ input, r })}`);
  }
  return r;
}

test('unrotated photo is a plain cover fit and never smaller than the frame', () => {
  const r = assertCovers({ imageWidth: 3000, imageHeight: 1000, frameWidth: 500, frameHeight: 450, scale: 0.4 });
  assert.equal(r.scale, 1);
  assert.equal(r.drawHeight, 450);
  assert.equal(r.drawWidth, 1350);
});

test('pan is limited so no empty strip appears', () => {
  const r = assertCovers({ imageWidth: 1000, imageHeight: 1000, frameWidth: 400, frameHeight: 400, offsetX: 500, offsetY: -500 });
  assert.equal(r.offsetX, 0);
  assert.equal(r.offsetY, 0);
  const zoomed = assertCovers({ imageWidth: 1000, imageHeight: 1000, frameWidth: 400, frameHeight: 400, scale: 2, offsetX: 500 });
  assert.equal(Math.round(zoomed.offsetX), 200);
});

test('rotation zooms just enough to keep the frame covered, any angle, pan and ratio', () => {
  for (const rotation of [0, 7, 15, 30, 45, 60, 90, 135, -20, 180, 271]) {
    for (const [iw, ih] of [[1200, 800], [800, 1200], [1000, 1000], [3000, 900]]) {
      for (const [fw, fh] of [[500, 450], [936, 640], [300, 900]]) {
        for (const [ox, oy] of [[0, 0], [9999, 0], [-9999, 9999], [120, -40]]) {
          assertCovers({ imageWidth: iw, imageHeight: ih, frameWidth: fw, frameHeight: fh, rotation, offsetX: ox, offsetY: oy, scale: 1 });
        }
      }
    }
  }
});

test('rotating back to 0 returns to the plain cover size', () => {
  const rotated = computeCoverPlacement({ imageWidth: 1000, imageHeight: 1000, frameWidth: 400, frameHeight: 400, rotation: 30 });
  const straight = computeCoverPlacement({ imageWidth: 1000, imageHeight: 1000, frameWidth: 400, frameHeight: 400, rotation: 0 });
  assert.ok(rotated.drawWidth > straight.drawWidth);
  assert.equal(straight.drawWidth, 400);
});

test('rotation helpers', () => {
  assert.equal(normalizeRotation(270), -90);
  assert.equal(normalizeRotation(-180), 180);
  assert.deepEqual(splitRotation(100), { quarter: 90, fine: 10 });
  assert.deepEqual(splitRotation(-30), { quarter: 0, fine: -30 });
});
