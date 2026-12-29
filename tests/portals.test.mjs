// The stone rings open for a ball and shut behind it, in the preview and in play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPortals, teleportPose } from '../src/portals.js';

const A = { x: 1, y: 2 };
const B = { x: 4, y: 0 };
const roll = { type: 'roll', from: { x: 0, y: 2 }, to: A };
const hop = { type: 'teleport', from: A, to: B };
const back = { type: 'teleport', from: B, to: A };
const open = (...args) => [...openPortals(...args)];

test('rings stay shut for a shot that does not use them', () => {
  assert.deepEqual(open([roll], 0, 0.5), []);
});

test('the way in opens first, then the way out, and both are shut when the ball has landed', () => {
  const shot = [roll, hop];
  assert.deepEqual(open(shot, 0, 0), ['1,2']);
  assert.deepEqual(open(shot, 1, 0.2), ['1,2']);
  assert.deepEqual(open(shot, 1, 0.6), ['4,0']);
  assert.deepEqual(open(shot, 1, 1), []);
  assert.deepEqual(open(shot, 2, 0), []);
});

test('a ball that rolls back into the twin opens it again', () => {
  assert.deepEqual(open([roll, hop, roll, back], 2, 0), ['4,0']);
});

test('the ball is never visible at a ring that is shut', () => {
  for (let u = 0; u < 0.88; u += 0.01) {
    const { progress, scale } = teleportPose(u);
    if (scale > 0) assert.deepEqual(open([hop], 0, u), [progress === 0 ? '1,2' : '4,0'], `u=${u}`);
  }
  const start = teleportPose(0);
  const end = teleportPose(1);
  assert.deepEqual([start.progress, start.scale], [0, 1]);
  assert.deepEqual([end.progress, end.scale], [1, 1]);
  assert.ok(Math.abs(start.depth) < 1e-9 && Math.abs(end.depth) < 1e-9);
});

test('the shot preview does not animate portals', () => {
  const src = readFileSync(new URL('../src/renderer3d.js', import.meta.url), 'utf8');
  assert.match(src, /else if \(this\.warpPreview\) open = this\.previewOpenPortals\(\);/);
  assert.match(src, /if \(this\.animQueue && !this\.reducedMotion\) p\.disc\.rotation\.y \+=/);
});
