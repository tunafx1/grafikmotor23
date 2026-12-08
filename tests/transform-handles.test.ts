import test from 'node:test';
import assert from 'node:assert/strict';
import { snapRotation, getHandlePoints, hitHandle, pointInBox, resizeFromHandle, rotationFromPointer, toWorld, cursorForHandle } from '../src/utils/transformHandles';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('hit testing respects rotation', () => {
  const box = { x: 0, y: 0, width: 200, height: 20, rotation: 90 };
  // Rotated 90°, the bar is vertical around its centre (100, 10).
  assert.ok(pointInBox(box, 100, 90));
  assert.ok(!pointInBox(box, 190, 10));
});

test('handles follow the rotated box; rotate handle sits below', () => {
  const box = { x: 0, y: 0, width: 100, height: 50, rotation: 0 };
  const [se, rot] = getHandlePoints(box, ['se', 'rotate'], 30);
  assert.deepEqual([se.x, se.y], [100, 50]);
  assert.deepEqual([rot.x, rot.y], [50, 80]);
  assert.equal(hitHandle(box, 98, 52, ['nw', 'ne', 'se', 'sw', 'rotate'], 10, 30), 'se');
  assert.equal(hitHandle(box, 50, 78, ['se', 'rotate'], 10, 30), 'rotate');
});

test('corner resize keeps ratio and keeps the opposite corner fixed (also rotated)', () => {
  for (const rotation of [0, 30, -75]) {
    const start = { x: 100, y: 100, width: 200, height: 100, rotation };
    const anchorBefore = toWorld(start, -100, -50); // nw corner stays put when dragging se
    const target = toWorld(start, 300, 150); // se corner moved to anchor + 2 x diagonal
    const { box, factor } = resizeFromHandle(start, 'se', target.x, target.y, { keepRatioOnCorners: true });
    near(factor, 2);
    near(box.width, 400);
    near(box.height, 200);
    const anchorAfter = toWorld(box, -200, -100);
    near(anchorAfter.x, anchorBefore.x);
    near(anchorAfter.y, anchorBefore.y);
  }
});

test('edge resize changes one dimension only and respects minimum size', () => {
  const start = { x: 0, y: 0, width: 200, height: 100 };
  const { box } = resizeFromHandle(start, 'e', 300, 999);
  assert.equal(box.width, 300);
  assert.equal(box.height, 100);
  assert.equal(box.x, 0);
  const tiny = resizeFromHandle(start, 'w', 500, 50).box;
  assert.equal(tiny.width, 20);
  assert.equal(tiny.x, 180);
});

test('rotation handle angle, snapping and Shift steps', () => {
  const c = { x: 0, y: 0 };
  assert.equal(rotationFromPointer(c, 0, 100), 0);
  assert.equal(rotationFromPointer(c, -100, 0), 90);
  assert.equal(rotationFromPointer(c, -100, 2), 90); // snaps when very close to straight
  // Every other angle must stay reachable (no wide snap zones).
  for (const deg of [40, 43, 47, 50, 88, 92, 3, -3]) {
    const t = ((deg + 90) * Math.PI) / 180;
    assert.equal(rotationFromPointer(c, 100 * Math.cos(t), 100 * Math.sin(t)), deg);
  }
  assert.equal(rotationFromPointer(c, -100, 30, { step: 15 }), 75);
});

test('resize cursor turns with the box', () => {
  assert.equal(cursorForHandle('e'), 'ew-resize');
  assert.equal(cursorForHandle('e', 90), 'ns-resize');
  assert.equal(cursorForHandle('rotate'), 'grab');
});

test('snapRotation keeps fine angles and Shift steps', () => {
  assert.equal(snapRotation(44.5), 45);
  assert.equal(snapRotation(44), 44);
  assert.equal(snapRotation(1), 0);
  assert.equal(snapRotation(2.5), 2.5);
  assert.equal(snapRotation(37, { step: 15 }), 30);
});
