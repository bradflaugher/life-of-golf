// The shape of the land: pure height functions shared by the course meshes and the ball's path,
// so the ball always rolls over exactly the ground that is drawn.

import { DIRS, RAMP_DIR, getTile } from './engine.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => v * v * (3 - 2 * v);

export function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth 3D value noise in 0..1. */
export function noise3(x, y, z) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const w = smooth(z - zi);
  const at = (i, j, k) => hash2(xi + i + (zi + k) * 57.3, yi + j + (zi + k) * 19.7);
  const mix = (a, b, t) => a + (b - a) * t;
  const plane = (k) => mix(mix(at(0, 0, k), at(1, 0, k), u), mix(at(0, 1, k), at(1, 1, k), u), v);
  return mix(plane(0), plane(1), w);
}

/**
 * Width of a ramp's mound across its slope: 1 along the middle, easing to 0 at an open side. A side
 * that meets a matching ramp or higher ground stays full, so the two join instead of leaving a gully.
 * `side` runs from -0.5 to 0.5, positive to the right of uphill.
 */
export function moundWidth(level, x, y, side) {
  const { terrain, elev } = getTile(level, x, y);
  const right = DIRS[(RAMP_DIR[terrain] + 1) % 4];
  const sign = side < 0 ? -1 : 1;
  const beside = getTile(level, x + right.dx * sign, y + right.dy * sign);
  const joined = (beside.terrain === terrain && beside.elev === elev) || beside.elev > elev;
  return joined ? 1 : 1 - smooth(clamp01((Math.abs(side) - 0.08) / 0.42));
}

/**
 * Height of a ramp above its base, in levels, at an offset from the tile centre (-0.5..0.5 each way).
 * It eases out of the turf at the foot and rounds over at the ledge, like a grassy bank.
 */
export function rampHeight(level, x, y, dx, dy) {
  const dir = RAMP_DIR[getTile(level, x, y).terrain];
  const up = DIRS[dir];
  const right = DIRS[(dir + 1) % 4];
  const climb = clamp01(0.5 + dx * up.dx + dy * up.dy);
  return (climb * 0.35 + smooth(climb) * 0.65) * moundWidth(level, x, y, dx * right.dx + dy * right.dy);
}
