// The rhythm of the stone rings, shared by the real shot and the ghost in the shot preview.
// A ring is a shut lid until a ball is on its way in, and it shuts again as soon as the ball is through.

/** Seconds a ball takes to drop into one ring and pop out of its twin. */
export const TELEPORT_SECONDS = 0.8;

const DROP_END = 0.36; // the ball is out of sight below the first ring
const RISE_START = 0.54; // it comes up through the twin
const EXIT_SHUT = 0.88; // the twin shuts underneath it
const DROP_DEPTH = 0.42;

/** Where the ball is during a teleport: at which end (0 or 1), how far below the rim, and how big. */
export function teleportPose(u) {
  if (u < DROP_END) {
    const k = (u / DROP_END) ** 2;
    return { progress: 0, depth: DROP_DEPTH * k, scale: 1 - 0.3 * k };
  }
  if (u < RISE_START) return { progress: u < 0.45 ? 0 : 1, depth: DROP_DEPTH, scale: 0 };
  // Up through the ring with a small hop, then down onto the lid.
  const k = Math.min(1, (u - RISE_START) / (1 - RISE_START));
  return { progress: 1, depth: DROP_DEPTH * (1 - k) ** 2 - 1.3 * k * (1 - k), scale: 0.7 + 0.3 * k };
}

export const portalKey = ({ x, y }) => `${x},${y}`;

/** Keys of the rings that stand open while segment `index` of a shot is `u` of the way through. */
export function openPortals(segments, index, u) {
  const open = new Set();
  const next = segments.findIndex((seg, i) => i >= index && seg.type === 'teleport');
  if (next === -1) return open;
  const { from, to } = segments[next];
  if (next > index || u < DROP_END) open.add(portalKey(from));
  else if (u < EXIT_SHUT) open.add(portalKey(to));
  return open;
}
