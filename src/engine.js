// Life of Golf — Pure Deterministic Physics Engine, BFS Solver & Procedural Generator
// Runs identically in the browser and in Node.js tests.

export const DIRS = [
  { id: 0, name: 'N', dx: 0, dy: -1 },
  { id: 1, name: 'E', dx: 1, dy: 0 },
  { id: 2, name: 'S', dx: 0, dy: 1 },
  { id: 3, name: 'W', dx: -1, dy: 0 },
];

export const DIR_OPPOSITE = [2, 3, 0, 1];

// Tile-relative dimensions shared by collision paths and the course geometry.
export const BALL_RADIUS = 0.2;
export const HEDGE_HALF_WIDTH = 0.41;

export const TERRAIN = {
  VOID: 'void',
  GRASS: 'grass',
  CUP: 'cup',
  SAND: 'sand',
  WATER: 'water',
  ICE: 'ice',
  MUD: 'mud',
  WALL: 'wall',
  RAMP_N: 'rampN', // uphill toward N (dy=-1)
  RAMP_E: 'rampE', // uphill toward E (dx=+1)
  RAMP_S: 'rampS', // uphill toward S (dy=+1)
  RAMP_W: 'rampW', // uphill toward W (dx=-1)
  CONV_N: 'convN',
  CONV_E: 'convE',
  CONV_S: 'convS',
  CONV_W: 'convW',
  SPRING: 'spring',
  PORTAL_A: 'portalA',
  PORTAL_B: 'portalB',
};

export const RAMP_DIR = {
  [TERRAIN.RAMP_N]: 0,
  [TERRAIN.RAMP_E]: 1,
  [TERRAIN.RAMP_S]: 2,
  [TERRAIN.RAMP_W]: 3,
};

export const CONV_DIR = {
  [TERRAIN.CONV_N]: 0,
  [TERRAIN.CONV_E]: 1,
  [TERRAIN.CONV_S]: 2,
  [TERRAIN.CONV_W]: 3,
};

export const CARD_KINDS = {
  ROLL: 'roll',           // { kind: 'roll', roll: 1..4 }
  CHIP: 'chip',           // { kind: 'chip', air: 1..3 }
  CHIP_ROLL: 'chip_roll', // { kind: 'chip_roll', air: 1..2, roll: 1..2 }
  BACKSPIN: 'backspin',   // { kind: 'backspin', air: 2..3, back: 1 }
  SUPER_LOB: 'super_lob', // { kind: 'super_lob', air: 2, climb: 2 }
};

export const DIFFICULTY_PRESETS = {
  relaxed: {
    id: 'relaxed',
    label: 'Relaxed',
    subtitle: 'Sunlit meadows · gentle hazards',
    size: 5,
    maxElev: 1,
    cardCount: 4,
    minPar: 2,
    maxPar: 3,
    decoyCards: 0,
    mechanics: {
      sand: true,
      water: true,
      walls: true,
      ice: false,
      mud: false,
      ramps: false,
      conveyors: false,
      springs: false,
      portals: false,
    },
  },
  classic: {
    id: 'classic',
    label: 'Classic',
    subtitle: 'Rolling greens · ice & bunkers',
    size: 6,
    maxElev: 2,
    cardCount: 5,
    minPar: 3,
    maxPar: 4,
    decoyCards: 1,
    mechanics: {
      sand: true,
      water: true,
      walls: true,
      ice: true,
      mud: true,
      ramps: true,
      conveyors: false,
      springs: false,
      portals: false,
    },
  },
  tour: {
    id: 'tour',
    label: 'Tour',
    subtitle: 'Boardwalks · toadstools & ridges',
    size: 7,
    maxElev: 2,
    cardCount: 5,
    minPar: 3,
    maxPar: 5,
    decoyCards: 1,
    mechanics: {
      sand: true,
      water: true,
      walls: true,
      ice: true,
      mud: true,
      ramps: true,
      conveyors: true,
      springs: true,
      portals: false,
    },
  },
  championship: {
    id: 'championship',
    label: 'Championship',
    subtitle: 'Three-tier hills · stone rings & backspin',
    size: 8,
    maxElev: 3,
    cardCount: 6,
    minPar: 4,
    maxPar: 6,
    decoyCards: 1,
    mechanics: {
      sand: true,
      water: true,
      walls: true,
      ice: true,
      mud: true,
      ramps: true,
      conveyors: true,
      springs: true,
      portals: true,
    },
  },
};

// Seeded PRNG (mulberry32)
export function hashSeed(input) {
  const s = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let a = (typeof seed === 'number' ? seed : hashSeed(seed)) >>> 0;
  if (a === 0) a = 0x6d2b79f5;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTile(level, x, y) {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) {
    return { terrain: TERRAIN.VOID, elev: 0 };
  }
  return level.grid[y][x];
}

export function isRamp(terrain) {
  return RAMP_DIR[terrain] !== undefined;
}

export function isConveyor(terrain) {
  return CONV_DIR[terrain] !== undefined;
}

export function isPortal(terrain) {
  return terrain === TERRAIN.PORTAL_A || terrain === TERRAIN.PORTAL_B;
}

export function findPortalTwin(level, x, y, terrain) {
  const target = terrain === TERRAIN.PORTAL_A ? TERRAIN.PORTAL_B : TERRAIN.PORTAL_A;
  for (let py = 0; py < level.height; py++) {
    for (let px = 0; px < level.width; px++) {
      if (level.grid[py][px].terrain === target && (px !== x || py !== y)) {
        return { x: px, y: py, elev: level.grid[py][px].elev };
      }
    }
  }
  return null;
}

export function formatCardLabel(card) {
  switch (card.kind) {
    case CARD_KINDS.ROLL:
      return `${card.roll}`;
    case CARD_KINDS.CHIP:
      return `${card.air}`;
    case CARD_KINDS.CHIP_ROLL:
      return `${card.air}+${card.roll}`;
    case CARD_KINDS.BACKSPIN:
      return `${card.air}↩`;
    case CARD_KINDS.SUPER_LOB:
      return `${card.air}↑`;
    default:
      return '?';
  }
}

export function formatCardName(card) {
  switch (card.kind) {
    case CARD_KINDS.ROLL:
      return card.roll === 1 ? 'Putt' : card.roll === 2 ? 'Roll' : 'Drive';
    case CARD_KINDS.CHIP:
      return 'Chip';
    case CARD_KINDS.CHIP_ROLL:
      return 'Pitch';
    case CARD_KINDS.BACKSPIN:
      return 'Spin';
    case CARD_KINDS.SUPER_LOB:
      return 'Lob';
    default:
      return 'Shot';
  }
}

/**
 * How tall a tile stands in the way of a ball flying over it. A hedge is one level tall, and a ramp
 * counts as the level it stands on.
 */
export function obstacleHeight(tile) {
  return tile.elev + (tile.terrain === TERRAIN.WALL ? 1 : 0);
}

/** Levels a card can climb through the air: two for a lob, one for everything else. */
export function cardClimb(card) {
  return card.kind === CARD_KINDS.SUPER_LOB ? (card.climb || 2) : 1;
}

/**
 * Simulate one shot deterministically.
 *
 * Every flight (chip, pitch, spin, lob or toadstool) obeys one rule: it clears anything up to `climb`
 * levels above its launch tile, along the whole flight and not only where it lands. Every touchdown
 * goes through landFromAir(), so a tile acts the same however the ball got into the air.
 *
 * Returns:
 *   {
 *     endPos: { x, y },
 *     won: boolean,
 *     hazard: 'water' | 'void' | null,
 *     stuckInSand: boolean,
 *     path: Array<{ type, from, to, fromElev, toElev, dir?, impact?, launch?, high?, onIce? }>,
 *     events: string[]
 *   }
 */
export function simulateShot(level, startPos, card, dirId) {
  const path = [];
  const events = [];
  const startTile = getTile(level, startPos.x, startPos.y);
  const ball = { x: startPos.x, y: startPos.y, dir: dirId, roll: 0 };

  const finish = (outcome) => {
    const lost = outcome === 'water' || outcome === 'void';
    return {
      endPos: lost ? { x: startPos.x, y: startPos.y } : { x: ball.x, y: ball.y },
      won: outcome === 'sink',
      hazard: lost ? outcome : null,
      stuckInSand: outcome === 'sand_trap',
      path,
      events,
    };
  };

  if (card.kind === CARD_KINDS.ROLL) {
    // Rolling cards cannot escape a sand bunker (must chip/lob!)
    if (startTile.terrain === TERRAIN.SAND) {
      events.push('sand_trap');
      path.push({
        type: 'bump',
        from: { x: ball.x, y: ball.y },
        to: { x: ball.x + DIRS[dirId].dx * 0.25, y: ball.y + DIRS[dirId].dy * 0.25 },
        fromElev: startTile.elev,
        toElev: startTile.elev,
        dir: dirId,
      });
      return finish('sand_trap');
    }
    ball.roll = card.roll;
    // Starting in mud costs one roll, but a putt always gets out.
    if (startTile.terrain === TERRAIN.MUD) {
      ball.roll = Math.max(1, ball.roll - 1);
      events.push('mud_slow');
    }
  } else {
    const flight = fly(level, ball, card.air, cardClimb(card), 'arc', path, events);
    if (flight) return finish(flight);
    events.push('chip_land');

    if (card.kind === CARD_KINDS.CHIP_ROLL) {
      ball.roll = card.roll;
    } else if (card.kind === CARD_KINDS.BACKSPIN) {
      const { terrain } = getTile(level, ball.x, ball.y);
      // Ice gives the spin nothing to bite on; water and the cup end the shot before it matters.
      if (terrain !== TERRAIN.ICE && terrain !== TERRAIN.WATER && terrain !== TERRAIN.CUP) {
        ball.dir = DIR_OPPOSITE[ball.dir];
        // On a toadstool the spin is spent turning the launch around.
        ball.roll = terrain === TERRAIN.SPRING ? 0 : card.back || 1;
        events.push('backspin');
      }
    }
    const landing = landFromAir(level, ball, path, events);
    if (landing) return finish(landing);
  }

  return finish(rollOut(level, ball, path, events));
}

/**
 * Fly `distance` tiles from the ball's tile. Returns null after a clean flight (the ball has moved),
 * 'void' off the edge, or 'blocked' when something too tall sends the ball back where it started.
 */
function fly(level, ball, distance, climb, type, path, events) {
  const { x, y, dir } = ball;
  const { dx, dy } = DIRS[dir];
  const start = getTile(level, x, y);
  const ceiling = start.elev + climb;

  for (let k = 1; k <= distance; k++) {
    const tx = x + dx * k;
    const ty = y + dy * k;
    const tile = getTile(level, tx, ty);
    if (tile.terrain === TERRAIN.VOID) continue;
    // Passing over a hedge is fine if it is low enough, but nothing lands on one.
    const landsOnHedge = k === distance && tile.terrain === TERRAIN.WALL;
    if (!landsOnHedge && obstacleHeight(tile) <= ceiling) continue;

    const impact = tile.elev > ceiling ? 'cliff' : 'hedge';
    const contact = impactPoint(tx, ty, dir, impact);
    const contactElev = impact === 'cliff' ? ceiling + 0.05 : tile.elev + 0.3;
    path.push(
      { type: 'impact', from: { x, y }, to: contact, fromElev: start.elev, toElev: contactElev, dir, impact, launch: type },
      { type: 'rebound', from: contact, to: { x, y }, fromElev: contactElev, toElev: start.elev, dir: DIR_OPPOSITE[dir] },
    );
    events.push('wall_bounce');
    return 'blocked';
  }

  const to = { x: x + dx * distance, y: y + dy * distance };
  const dest = getTile(level, to.x, to.y);
  const offMap = dest.terrain === TERRAIN.VOID;
  path.push({ type, from: { x, y }, to, fromElev: start.elev, toElev: offMap ? -1 : dest.elev, dir, high: climb > 1 });
  if (offMap) {
    events.push('void');
    return 'void';
  }
  ball.x = to.x;
  ball.y = to.y;
  return null;
}

/**
 * Apply the tile a ball touches down on, following toadstools until it stays down. `ball.roll` is the
 * roll it still carries. Returns an outcome that ends the shot, or null when it rolls on from here.
 */
function landFromAir(level, ball, path, events) {
  while (true) {
    const tile = getTile(level, ball.x, ball.y);
    const { terrain } = tile;

    if (terrain === TERRAIN.WATER) {
      events.push('water');
      return 'water';
    }
    if (terrain === TERRAIN.CUP) {
      events.push('sink');
      return 'sink';
    }
    if (terrain === TERRAIN.SAND) {
      events.push('sand_stop');
      return 'rest';
    }
    if (terrain === TERRAIN.SPRING) {
      events.push('spring');
      const flight = fly(level, ball, 2, 1, 'spring', path, events);
      if (flight) return flight;
      continue;
    }
    if (terrain === TERRAIN.MUD) {
      events.push('mud_slow');
      ball.roll = Math.max(0, ball.roll - 1);
    } else if (terrain === TERRAIN.ICE) {
      events.push('ice_slide');
      ball.roll = Math.max(1, ball.roll);
    } else if (isConveyor(terrain)) {
      events.push('conveyor');
      ball.dir = CONV_DIR[terrain];
      ball.roll = Math.max(1, ball.roll);
    } else if (canSlideDownRamp(level, ball.x, ball.y, tile)) {
      slideDownRamp(ball, tile, events);
    } else if (isPortal(terrain)) {
      warp(level, ball, tile, path, events);
    }
    return null;
  }
}

/** Point the ball downhill with at least one tile of roll. */
function slideDownRamp(ball, tile, events) {
  ball.dir = DIR_OPPOSITE[RAMP_DIR[tile.terrain]];
  ball.roll = Math.max(1, ball.roll);
  events.push('ramp_slide');
}

/** Carry the ball to the twin of the stone ring it is on. */
function warp(level, ball, tile, path, events) {
  const twin = findPortalTwin(level, ball.x, ball.y, tile.terrain);
  if (!twin) return;
  path.push({ type: 'teleport', from: { x: ball.x, y: ball.y }, to: { x: twin.x, y: twin.y }, fromElev: tile.elev, toElev: twin.elev });
  events.push('portal');
  ball.x = twin.x;
  ball.y = twin.y;
}

/** Roll along the ground until momentum runs out. Returns the outcome of the shot. */
function rollOut(level, ball, path, events) {
  const visited = new Set();
  let rebounds = 0;

  while (ball.roll > 0) {
    // Boost strips, ramps, and springs can feed back into one another without spending a step.
    const state = `${ball.x},${ball.y},${ball.dir},${ball.roll},${rebounds}`;
    if (visited.has(state)) break;
    visited.add(state);

    const { x, y, dir } = ball;
    const cur = getTile(level, x, y);
    const nx = x + DIRS[dir].dx;
    const ny = y + DIRS[dir].dy;
    const next = getTile(level, nx, ny);

    // Fell off the island
    if (next.terrain === TERRAIN.VOID) {
      path.push({ type: 'fall', from: { x, y }, to: { x: nx, y: ny }, fromElev: cur.elev, toElev: -1, dir });
      events.push('void');
      return 'void';
    }

    // Hedges and upward cliffs block, unless a ramp leads up the cliff
    const climbingViaRamp = isRamp(cur.terrain) && RAMP_DIR[cur.terrain] === dir && next.elev === cur.elev + 1;
    const enteringRampUp = isRamp(next.terrain) && RAMP_DIR[next.terrain] === dir && next.elev === cur.elev;
    const blockedByCliff = next.elev > cur.elev && !climbingViaRamp;

    if (next.terrain === TERRAIN.WALL || blockedByCliff) {
      const trapped = path.at(-1)?.type === 'bounce';
      const impact = blockedByCliff ? 'cliff' : 'hedge';
      path.push({
        type: 'bounce',
        from: { x, y },
        to: impactPoint(nx, ny, dir, impact),
        fromElev: cur.elev,
        toElev: cur.elev,
        dir,
        impact,
      });
      events.push('wall_bounce');
      rebounds = Math.min(3, rebounds + 1);
      if (trapped || rebounds >= 3) {
        if (!canSlideDownRamp(level, x, y, cur)) break;
        ball.roll = 1;
        slideDownRamp(ball, cur, events);
        continue;
      }
      ball.dir = DIR_OPPOSITE[dir];
      // Keep the first bank shot on turf, then drain momentum on further impacts.
      if (cur.terrain === TERRAIN.ICE || rebounds > 1) ball.roll--;
      if (ball.roll === 0 && canSlideDownRamp(level, x, y, cur)) slideDownRamp(ball, cur, events);
      continue;
    }

    // Move onto next tile
    const onIce = cur.terrain === TERRAIN.ICE || next.terrain === TERRAIN.ICE;
    path.push({
      type: next.elev < cur.elev ? 'drop' : onIce ? 'slide' : climbingViaRamp || enteringRampUp ? 'climb' : 'roll',
      from: { x, y },
      to: { x: nx, y: ny },
      fromElev: cur.elev,
      toElev: next.elev,
      dir,
      onIce,
    });
    ball.x = nx;
    ball.y = ny;

    // Evaluate tile entered
    if (next.terrain === TERRAIN.WATER) {
      events.push('water');
      return 'water';
    }
    if (next.terrain === TERRAIN.CUP) {
      events.push('sink');
      return 'sink';
    }
    if (next.terrain === TERRAIN.SAND) {
      events.push('sand_stop');
      return 'rest';
    }
    if (next.terrain === TERRAIN.ICE) {
      // Frictionless: spends no momentum, and always keeps enough to slide off the tile
      events.push('ice_slide');
      continue;
    }
    if (isRamp(next.terrain)) {
      const rampUp = RAMP_DIR[next.terrain];
      if (dir === DIR_OPPOSITE[rampUp]) {
        // Downhill is a free step
        events.push('ramp_boost');
        continue;
      }
      ball.roll--;
      if (ball.roll === 0 && dir === rampUp) {
        // Not enough momentum to crest the ramp: roll one tile back downhill
        ball.dir = DIR_OPPOSITE[rampUp];
        ball.roll = 1;
        events.push('ramp_rollback');
      } else if (ball.roll === 0 && canSlideDownRamp(level, nx, ny, next)) {
        // Ran out of momentum crossing the slope: roll downhill when open
        slideDownRamp(ball, next, events);
      }
      continue;
    }

    ball.roll--;
    if (next.terrain === TERRAIN.MUD) {
      events.push('mud_slow');
      ball.roll = Math.max(0, ball.roll - 1);
    } else if (isConveyor(next.terrain)) {
      events.push('conveyor');
      ball.dir = CONV_DIR[next.terrain];
      ball.roll = Math.max(1, ball.roll);
    } else if (isPortal(next.terrain)) {
      warp(level, ball, next, path, events);
    } else if (next.terrain === TERRAIN.SPRING) {
      const landing = landFromAir(level, ball, path, events);
      if (landing) return landing;
    }
  }
  return 'rest';
}

function canSlideDownRamp(level, x, y, tile) {
  if (!isRamp(tile.terrain)) return false;
  const downDir = DIR_OPPOSITE[RAMP_DIR[tile.terrain]];
  const downTile = getTile(level, x + DIRS[downDir].dx, y + DIRS[downDir].dy);
  return downTile.terrain !== TERRAIN.WALL && downTile.elev <= tile.elev;
}

function impactPoint(x, y, dir, impact) {
  const offset = (impact === 'cliff' ? 0.5 : HEDGE_HALF_WIDTH) + BALL_RADIUS;
  return { x: x - DIRS[dir].dx * offset, y: y - DIRS[dir].dy * offset };
}

/**
 * Exact BFS solver: returns shortest winning sequence of { cardIndex, dir } or null.
 */
export function solveLevel(level, maxStates = 6000) {
  const nCards = level.cards.length;
  const queue = [{ x: level.start.x, y: level.start.y, mask: 0, moves: [] }];
  const visited = new Set([`${level.start.x},${level.start.y},0`]);
  let head = 0;

  while (head < queue.length && visited.size < maxStates) {
    const state = queue[head++];

    // Try each unused card (dedupe identical cards at same depth for speed)
    const triedCardSig = new Set();
    for (let ci = 0; ci < nCards; ci++) {
      if (state.mask & (1 << ci)) continue;
      const card = level.cards[ci];
      const sig = `${card.kind}:${card.air || 0}:${card.roll || 0}:${card.back || 0}:${card.climb || 0}`;
      if (triedCardSig.has(sig)) continue;
      triedCardSig.add(sig);

      for (let d = 0; d < 4; d++) {
        const res = simulateShot(level, { x: state.x, y: state.y }, card, d);
        const nextMask = state.mask | (1 << ci);
        const nextMoves = state.moves.concat({ cardIndex: ci, dir: d });

        if (res.won) {
          return nextMoves;
        }
        if (res.hazard || res.stuckInSand) continue;
        if (res.endPos.x === state.x && res.endPos.y === state.y) continue;

        const key = `${res.endPos.x},${res.endPos.y},${nextMask}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push({ x: res.endPos.x, y: res.endPos.y, mask: nextMask, moves: nextMoves });
        }
      }
    }
  }

  return null;
}

/**
 * Procedural Level Generator with guaranteed BFS solvability.
 */
export function generateLevel(seed, configOrPreset = 'classic') {
  const preset =
    typeof configOrPreset === 'string'
      ? DIFFICULTY_PRESETS[configOrPreset] || DIFFICULTY_PRESETS.classic
      : { ...DIFFICULTY_PRESETS.classic, ...configOrPreset, mechanics: { ...DIFFICULTY_PRESETS.classic.mechanics, ...(configOrPreset.mechanics || {}) } };

  const baseSeed = hashSeed(`${seed}:${preset.id || 'custom'}:${preset.size}:${preset.maxElev}:${preset.cardCount}`);

  let best = null;
  let bestScore = -1;
  let found = 0;
  for (let attempt = 0; attempt < 90 && found < HOLES_TO_COMPARE; attempt++) {
    const rng = createRng(baseSeed + attempt * 7919);
    const candidate = buildCandidateLevel(rng, preset, seed);
    if (!candidate) continue;

    const solution = solveLevel(candidate);
    if (!solution) continue;

    const par = solution.length;
    if (par < preset.minPar || par > preset.maxPar) continue;

    // Ensure it isn't trivially solved in 1 move
    if (par < 2) continue;

    // Add optional decoy cards (unused in optimal solution) up to cardCount
    const optimalCards = solution.map((m) => candidate.cards[m.cardIndex]);
    const finalCards = [...optimalCards];

    const targetCards = Math.max(par, Math.min(preset.cardCount, par + (preset.decoyCards || 0)));
    while (finalCards.length < targetCards) {
      finalCards.push(pickRandomCard(rng, preset));
    }
    // Shuffle cards deterministically
    for (let i = finalCards.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [finalCards[i], finalCards[j]] = [finalCards[j], finalCards[i]];
    }

    candidate.cards = finalCards;
    // Re-solve with final shuffled hand to get exact indices
    const finalSol = solveLevel(candidate);
    if (!finalSol || finalSol.length < preset.minPar) continue;

    candidate.par = finalSol.length;
    candidate.solution = finalSol;
    candidate.seed = String(seed);
    candidate.difficulty = preset.id || 'custom';
    candidate.mechanicsActive = Object.keys(preset.mechanics).filter((k) => preset.mechanics[k]);
    found++;
    const score = interestOf(candidate);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (best) return best;

  // Deterministic fallback level (always solvable, guaranteed never to fail)
  return buildFallbackLevel(seed, preset);
}

// Of this many solvable holes, the generator keeps the one with the most going on.
const HOLES_TO_COMPARE = 4;

/** How much of the course the best line uses: distinct terrain effects, tiers visited and kinds of shot. */
function interestOf(level) {
  const effects = new Set();
  const tiers = new Set([getTile(level, level.start.x, level.start.y).elev]);
  const kinds = new Set();
  let pos = level.start;
  for (const move of level.solution) {
    const card = level.cards[move.cardIndex];
    const shot = simulateShot(level, pos, card, move.dir);
    kinds.add(card.kind);
    for (const event of shot.events) effects.add(event);
    pos = shot.endPos;
    tiers.add(getTile(level, pos.x, pos.y).elev);
  }
  effects.delete('sink');
  effects.delete('chip_land');
  return effects.size + tiers.size + kinds.size;
}

function pickRandomCard(rng, preset) {
  const m = preset.mechanics;
  const pool = [
    { kind: CARD_KINDS.ROLL, roll: 1 },
    { kind: CARD_KINDS.ROLL, roll: 2 },
    { kind: CARD_KINDS.ROLL, roll: 3 },
    { kind: CARD_KINDS.CHIP, air: 2 },
    { kind: CARD_KINDS.CHIP_ROLL, air: 1, roll: 1 },
  ];
  if (preset.size >= 6) {
    pool.push({ kind: CARD_KINDS.ROLL, roll: 4 });
    pool.push({ kind: CARD_KINDS.CHIP, air: 3 });
    pool.push({ kind: CARD_KINDS.CHIP_ROLL, air: 2, roll: 1 });
    pool.push({ kind: CARD_KINDS.CHIP_ROLL, air: 1, roll: 2 });
  }
  if (m.sand || m.water) {
    pool.push({ kind: CARD_KINDS.CHIP, air: 1 });
    pool.push({ kind: CARD_KINDS.CHIP, air: 2 });
  }
  if (preset.maxElev >= 2 || m.portals || m.springs) {
    pool.push({ kind: CARD_KINDS.BACKSPIN, air: 2, back: 1 });
    pool.push({ kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 });
  }
  if (preset.maxElev >= 3) {
    pool.push({ kind: CARD_KINDS.SUPER_LOB, air: 2, climb: 2 });
  }
  return { ...pool[Math.floor(rng() * pool.length)] };
}

function buildCandidateLevel(rng, preset, seed) {
  const W = preset.size;
  const H = preset.size;
  const m = preset.mechanics;

  // 1. Build organic floating island shape (trim some corners for diorama beauty)
  const grid = Array.from({ length: H }, () =>
    Array.from({ length: W }, () => ({ terrain: TERRAIN.GRASS, elev: 0 }))
  );

  // Sculpt corners / edge voids
  const voidsToCarve = Math.floor(W * H * 0.14);
  for (let i = 0; i < voidsToCarve; i++) {
    const edge = Math.floor(rng() * 4);
    let vx, vy;
    if (edge === 0) {
      vx = rng() < 0.5 ? 0 : W - 1;
      vy = rng() < 0.5 ? 0 : H - 1;
    } else {
      vx = Math.floor(rng() * W);
      vy = Math.floor(rng() * H);
      if (vx > 0 && vx < W - 1 && vy > 0 && vy < H - 1) continue;
    }
    grid[vy][vx] = { terrain: TERRAIN.VOID, elev: 0 };
  }

  // 2. Sculpt elevation plateaus (if maxElev > 1)
  if (preset.maxElev >= 2) {
    const platW = Math.max(2, Math.floor(W * 0.48));
    const platH = Math.max(2, Math.floor(H * 0.48));
    const px0 = Math.floor(rng() * (W - platW + 1));
    const py0 = Math.floor(rng() * (H - platH + 1));
    for (let y = py0; y < py0 + platH; y++) {
      for (let x = px0; x < px0 + platW; x++) {
        if (grid[y][x].terrain !== TERRAIN.VOID) {
          grid[y][x].elev = 1;
        }
      }
    }
    if (preset.maxElev >= 3 && W >= 7) {
      const topX = px0 + Math.floor(rng() * Math.max(1, platW - 1));
      const topY = py0 + Math.floor(rng() * Math.max(1, platH - 1));
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = Math.min(W - 1, topX + dx);
          const y = Math.min(H - 1, topY + dy);
          if (grid[y][x].terrain !== TERRAIN.VOID) grid[y][x].elev = 2;
        }
      }
    }
  }

  // Collect walkable tiles
  const grassTiles = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (grid[y][x].terrain === TERRAIN.GRASS) grassTiles.push({ x, y });
    }
  }
  if (grassTiles.length < 12) return null;

  // 3. Pick start & cup far apart (preferably cup on highest elevation!)
  const start = grassTiles[Math.floor(rng() * grassTiles.length)];
  const sortedByDist = grassTiles
    .filter((t) => Math.abs(t.x - start.x) + Math.abs(t.y - start.y) >= Math.max(3, W - 2))
    .sort((a, b) => {
      const ea = grid[a.y][a.x].elev;
      const eb = grid[b.y][b.x].elev;
      if (eb !== ea) return eb - ea;
      const da = Math.abs(a.x - start.x) + Math.abs(a.y - start.y);
      const db = Math.abs(b.x - start.x) + Math.abs(b.y - start.y);
      return db - da;
    });
  if (sortedByDist.length === 0) return null;
  const cup = sortedByDist[Math.floor(rng() * Math.min(4, sortedByDist.length))];
  grid[cup.y][cup.x].terrain = TERRAIN.CUP;

  const isReserved = (x, y) => (x === start.x && y === start.y) || (x === cup.x && y === cup.y);

  // 4. Place ramps along elevation transitions, and keep both ends of each one open
  const rampEnds = new Set();
  if (m.ramps && preset.maxElev >= 2) {
    const rampCandidates = [];
    const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? grid[y][x] : { terrain: TERRAIN.VOID, elev: 0 });
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (isReserved(x, y) || grid[y][x].terrain !== TERRAIN.GRASS) continue;
        const e = grid[y][x].elev;
        for (const d of DIRS) {
          // A ramp needs solid ground at both ends: the ledge it climbs to and a level run-up.
          const top = at(x + d.dx, y + d.dy);
          const foot = at(x - d.dx, y - d.dy);
          if (top.terrain !== TERRAIN.VOID && top.elev === e + 1 && foot.terrain !== TERRAIN.VOID && foot.elev === e) {
            rampCandidates.push({ x, y, dir: d.id });
          }
        }
      }
    }
    const rampMap = [TERRAIN.RAMP_N, TERRAIN.RAMP_E, TERRAIN.RAMP_S, TERRAIN.RAMP_W];
    const numRamps = Math.min(rampCandidates.length, 1 + Math.floor(rng() * 2));
    for (let i = 0; i < numRamps; i++) {
      const rc = rampCandidates.splice(Math.floor(rng() * rampCandidates.length), 1)[0];
      if (!rc || rampEnds.has(`${rc.x},${rc.y}`) || grid[rc.y][rc.x].terrain !== TERRAIN.GRASS) continue;
      const { dx, dy } = DIRS[rc.dir];
      if (isRamp(at(rc.x + dx, rc.y + dy).terrain) || isRamp(at(rc.x - dx, rc.y - dy).terrain)) continue;
      grid[rc.y][rc.x].terrain = rampMap[rc.dir];
      rampEnds.add(`${rc.x + dx},${rc.y + dy}`).add(`${rc.x - dx},${rc.y - dy}`);
    }
  }

  // 5. Place terrain features
  const freeTiles = () => {
    const list = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!isReserved(x, y) && grid[y][x].terrain === TERRAIN.GRASS) list.push({ x, y });
      }
    }
    return list;
  };

  const placeFeature = (terrain, count) => {
    const blocks = terrain === TERRAIN.WATER || terrain === TERRAIN.WALL;
    const pool = freeTiles().filter((t) => !blocks || !rampEnds.has(`${t.x},${t.y}`));
    for (let i = 0; i < count && pool.length > 0; i++) {
      const idx = Math.floor(rng() * pool.length);
      const t = pool.splice(idx, 1)[0];
      grid[t.y][t.x].terrain = terrain;
    }
  };

  if (m.water) placeFeature(TERRAIN.WATER, 1 + Math.floor(rng() * Math.max(2, Math.floor(W / 2))));
  if (m.sand) placeFeature(TERRAIN.SAND, 1 + Math.floor(rng() * Math.max(2, Math.floor(W / 2))));
  if (m.walls) placeFeature(TERRAIN.WALL, 1 + Math.floor(rng() * Math.max(2, Math.floor(W / 2))));
  if (m.ice) placeFeature(TERRAIN.ICE, 2 + Math.floor(rng() * 3));
  if (m.mud) placeFeature(TERRAIN.MUD, 1 + Math.floor(rng() * 2));
  if (m.conveyors) {
    const convs = [TERRAIN.CONV_N, TERRAIN.CONV_E, TERRAIN.CONV_S, TERRAIN.CONV_W];
    const count = 1 + Math.floor(rng() * 2);
    const pool = freeTiles();
    for (let i = 0; i < count && pool.length > 0; i++) {
      const t = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      // A boardwalk leads somewhere: never off the edge, into water, or up against a hedge or cliff.
      const open = DIRS.filter((d) => {
        const next = getTile({ width: W, height: H, grid }, t.x + d.dx, t.y + d.dy);
        return ![TERRAIN.VOID, TERRAIN.WATER, TERRAIN.WALL].includes(next.terrain) && next.elev <= grid[t.y][t.x].elev;
      });
      if (open.length) grid[t.y][t.x].terrain = convs[open[Math.floor(rng() * open.length)].id];
    }
  }
  if (m.springs) placeFeature(TERRAIN.SPRING, 1 + Math.floor(rng() * 2));
  if (m.portals) {
    const pool = freeTiles();
    if (pool.length >= 2) {
      const a = pool.splice(Math.floor(rng() * pool.length), 1)[0];
      const far = pool.filter((t) => Math.abs(t.x - a.x) + Math.abs(t.y - a.y) >= 3);
      const b = (far.length ? far : pool)[Math.floor(rng() * (far.length ? far.length : pool.length))];
      grid[a.y][a.x].terrain = TERRAIN.PORTAL_A;
      grid[b.y][b.x].terrain = TERRAIN.PORTAL_B;
    }
  }

  // 6. Deal a candidate hand of cards
  const handSize = Math.min(6, Math.max(4, preset.cardCount));
  const cards = [];
  for (let i = 0; i < handSize; i++) {
    cards.push(pickRandomCard(rng, preset));
  }

  return {
    width: W,
    height: H,
    grid,
    start,
    cup,
    cards,
    par: 3,
    seed: String(seed),
  };
}

function buildFallbackLevel(seed, preset) {
  const W = 6;
  const H = 6;
  const grid = Array.from({ length: H }, () =>
    Array.from({ length: W }, () => ({ terrain: TERRAIN.GRASS, elev: 0 }))
  );
  grid[0][0].terrain = TERRAIN.VOID;
  grid[5][5].terrain = TERRAIN.VOID;
  grid[2][2].terrain = TERRAIN.WATER;
  grid[2][3].terrain = TERRAIN.SAND;
  grid[1][4].terrain = TERRAIN.WALL;
  grid[1][3].terrain = TERRAIN.ICE;
  grid[1][2].terrain = TERRAIN.ICE;
  grid[1][1].elev = 1;
  grid[1][1].terrain = TERRAIN.CUP;
  grid[2][1].terrain = TERRAIN.RAMP_N;

  const level = {
    width: W,
    height: H,
    grid,
    start: { x: 4, y: 4 },
    cup: { x: 1, y: 1 },
    cards: [
      { kind: CARD_KINDS.ROLL, roll: 3 },
      { kind: CARD_KINDS.ROLL, roll: 2 },
      { kind: CARD_KINDS.CHIP, air: 2 },
      { kind: CARD_KINDS.CHIP_ROLL, air: 1, roll: 1 },
    ],
    par: 3,
    seed: String(seed),
    difficulty: preset.id || 'classic',
    mechanicsActive: ['sand', 'water', 'walls', 'ice', 'ramps'],
  };
  level.solution = solveLevel(level) || [{ cardIndex: 0, dir: 3 }];
  level.par = level.solution.length;
  return level;
}

/**
 * Extract the 32-element numeric feature vector for on-device CaddieNet edge inference
 * given (level, ballPos, card, dir, simResult) and the cards still in hand after this shot.
 */
export function extractMoveFeatures(level, pos, card, dirId, sim, cardsLeft = []) {
  const dxCup = (level.cup.x - pos.x) / Math.max(1, level.width);
  const dyCup = (level.cup.y - pos.y) / Math.max(1, level.height);
  const distBefore = (Math.abs(level.cup.x - pos.x) + Math.abs(level.cup.y - pos.y)) / (level.width + level.height);
  const distAfter = (Math.abs(level.cup.x - sim.endPos.x) + Math.abs(level.cup.y - sim.endPos.y)) / (level.width + level.height);
  const distDelta = distBefore - distAfter;

  const startTile = getTile(level, pos.x, pos.y);
  const endTile = getTile(level, sim.endPos.x, sim.endPos.y);
  const cupTile = getTile(level, level.cup.x, level.cup.y);

  const elevBefore = Math.abs(cupTile.elev - startTile.elev) / 3;
  const elevAfter = Math.abs(cupTile.elev - endTile.elev) / 3;
  const elevDelta = elevBefore - elevAfter;

  const dirVec = DIRS[dirId];
  const alignX = dirVec.dx * Math.sign(level.cup.x - pos.x);
  const alignY = dirVec.dy * Math.sign(level.cup.y - pos.y);
  const dirAlignment = Math.max(-1, Math.min(1, alignX + alignY));

  const sameRowAfter = sim.endPos.y === level.cup.y ? 1 : 0;
  const sameColAfter = sim.endPos.x === level.cup.x ? 1 : 0;

  // One shot of look-ahead: what the rest of the hand can do from where this ball stops.
  let canSinkNext = sim.won;
  let nearestNext = distAfter;
  let linesUpNext = false;
  const reach = new Set();
  if (!sim.won) {
    for (const next of cardsLeft) {
      for (const d of DIRS) {
        const res = simulateShot(level, sim.endPos, next, d.id);
        if (res.won) canSinkNext = true;
        if (res.hazard || (res.endPos.x === sim.endPos.x && res.endPos.y === sim.endPos.y)) continue;
        reach.add(res.endPos.y * level.width + res.endPos.x);
        const dist = (Math.abs(level.cup.x - res.endPos.x) + Math.abs(level.cup.y - res.endPos.y)) / (level.width + level.height);
        if (dist < nearestNext) nearestNext = dist;
        if (res.endPos.x === level.cup.x || res.endPos.y === level.cup.y) linesUpNext = true;
      }
    }
  }

  return new Float32Array([
    sim.won ? 1 : 0,
    sim.hazard ? 1 : 0,
    sim.stuckInSand ? 1 : 0,
    sim.endPos.x === pos.x && sim.endPos.y === pos.y ? 1 : 0,
    distBefore,
    distAfter,
    distDelta,
    elevBefore,
    elevAfter,
    elevDelta,
    dirAlignment,
    sameRowAfter,
    sameColAfter,
    dxCup,
    dyCup,
    card.kind === CARD_KINDS.ROLL ? 1 : 0,
    card.kind === CARD_KINDS.CHIP ? 1 : 0,
    card.kind === CARD_KINDS.CHIP_ROLL ? 1 : 0,
    card.kind === CARD_KINDS.BACKSPIN ? 1 : 0,
    card.kind === CARD_KINDS.SUPER_LOB ? 1 : 0,
    ((card.roll || 0) + (card.air || 0)) / 4,
    endTile.terrain === TERRAIN.SAND ? 1 : 0,
    endTile.terrain === TERRAIN.MUD ? 1 : 0,
    sim.events.includes('portal') || sim.events.includes('spring') || sim.events.includes('wall_bounce') ? 1 : 0,
    canSinkNext ? 1 : 0,
    nearestNext,
    linesUpNext ? 1 : 0,
    Math.min(1, reach.size / 16),
    cardsLeft.length / 6,
    cardsLeft.filter((c) => c.kind !== CARD_KINDS.ROLL).length / 6,
    (cupTile.elev - endTile.elev) / 3,
    !sim.won && reach.size === 0 ? 1 : 0,
  ]);
}
