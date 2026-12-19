import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TERRAIN,
  CARD_KINDS,
  DIFFICULTY_PRESETS,
  BALL_RADIUS,
  HEDGE_HALF_WIDTH,
  simulateShot,
  solveLevel,
  generateLevel,
} from '../src/engine.js';
import { CaddieNet } from '../src/caddie.js';

function makeFlatLevel(w, h, overrides = {}) {
  const grid = Array.from({ length: h }, () =>
    Array.from({ length: w }, () => ({ terrain: TERRAIN.GRASS, elev: 0 }))
  );
  return {
    width: w,
    height: h,
    grid,
    start: { x: 0, y: 2 },
    cup: { x: w - 1, y: 2 },
    cards: [],
    ...overrides,
  };
}

test('roll card moves ball and sinks into cup', () => {
  const lvl = makeFlatLevel(5, 5);
  lvl.grid[2][3].terrain = TERRAIN.CUP;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.equal(res.won, true);
  assert.deepEqual(res.endPos, { x: 3, y: 2 });
});

test('sand bunker stops roll and blocks rolling out, but chip escapes', () => {
  const lvl = makeFlatLevel(5, 5);
  lvl.grid[2][1].terrain = TERRAIN.SAND;
  const res1 = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 4 }, 1);
  assert.deepEqual(res1.endPos, { x: 1, y: 2 });

  const stuck = simulateShot(lvl, { x: 1, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.equal(stuck.stuckInSand, true);
  assert.deepEqual(stuck.endPos, { x: 1, y: 2 });

  const escape = simulateShot(lvl, { x: 1, y: 2 }, { kind: CARD_KINDS.CHIP, air: 2 }, 1);
  assert.equal(escape.stuckInSand, false);
  assert.deepEqual(escape.endPos, { x: 3, y: 2 });
});

test('ice slides continuously until off ice', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][1].terrain = TERRAIN.ICE;
  lvl.grid[2][2].terrain = TERRAIN.ICE;
  lvl.grid[2][3].terrain = TERRAIN.ICE;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(res.endPos, { x: 4, y: 2 });
});

test('wall bounces rolling ball backward (bank shot)', () => {
  const lvl = makeFlatLevel(5, 5);
  lvl.grid[2][2].terrain = TERRAIN.WALL;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.deepEqual(res.endPos, { x: 0, y: 2 });
  assert.ok(res.events.includes('wall_bounce'));
});

test('a drive off a ledge settles between the cliff and hedge after two impacts', () => {
  const level = makeFlatLevel(5, 5);
  level.grid[2][0].elev = 2;
  level.grid[2][2].terrain = TERRAIN.WALL;
  for (const terrain of [TERRAIN.GRASS, TERRAIN.ICE, TERRAIN.RAMP_E, TERRAIN.CONV_E]) {
    level.grid[2][1].terrain = terrain;
    const shot = simulateShot(level, level.start, { kind: CARD_KINDS.ROLL, roll: 4 }, 1);
    assert.deepEqual(shot.endPos, { x: 1, y: 2 }, terrain);
    assert.equal(shot.hazard, null, terrain);
    assert.deepEqual(shot.path.map((seg) => seg.type), ['drop', 'bounce', 'bounce'], terrain);
    assert.deepEqual(shot.path.slice(1).map((seg) => seg.impact), ['hedge', 'cliff'], terrain);
    assert.equal(shot.events.filter((event) => event === 'wall_bounce').length, 2, terrain);
  }
});

test('repeated rebounds also lose momentum across a wider ice pocket', () => {
  const level = makeFlatLevel(6, 5);
  level.grid[2][0].elev = 2;
  for (const x of [1, 2, 3]) level.grid[2][x].terrain = TERRAIN.ICE;
  level.grid[2][4].terrain = TERRAIN.WALL;
  const shot = simulateShot(level, level.start, { kind: CARD_KINDS.ROLL, roll: 4 }, 1);
  assert.deepEqual(shot.endPos, { x: 3, y: 2 });
  assert.equal(shot.events.filter((event) => event === 'wall_bounce').length, 3);
  assert.equal(shot.path.length, 10);
});

test('opposing boost strips settle as soon as the rolling state repeats', () => {
  const level = makeFlatLevel(5, 5);
  level.grid[2][1].terrain = TERRAIN.CONV_E;
  level.grid[2][2].terrain = TERRAIN.CONV_W;
  const shot = simulateShot(level, level.start, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(shot.endPos, { x: 1, y: 2 });
  assert.equal(shot.path.length, 3);
});

function assertAerialRebound(shot, origin, targetX, face, baseElev, obstacleElev) {
  const [approach, rebound] = shot.path.slice(-2);
  assert.equal(approach.type, 'impact');
  assert.equal(approach.impact, face);
  assert.deepEqual(approach.from, origin);
  assert.equal(approach.fromElev, baseElev);
  const faceX = targetX - (face === 'cliff' ? 0.5 : HEDGE_HALF_WIDTH);
  assert.ok(Math.abs(approach.to.x - (faceX - BALL_RADIUS)) < 1e-9);
  assert.equal(approach.to.y, origin.y);
  if (face === 'cliff') {
    assert.ok(approach.toElev > baseElev && approach.toElev < obstacleElev);
  } else {
    assert.ok(approach.toElev > obstacleElev);
  }
  assert.equal(rebound.type, 'rebound');
  assert.deepEqual(rebound.from, approach.to);
  assert.equal(rebound.fromElev, approach.toElev);
  assert.deepEqual(rebound.to, origin);
  assert.equal(rebound.toElev, baseElev);
  assert.deepEqual(shot.endPos, origin);
  assert.deepEqual(shot.events.filter((event) => event === 'wall_bounce'), ['wall_bounce']);
}

test('a chip into a two-tier cliff arcs to the face and rebounds to its launch point', () => {
  const level = makeFlatLevel(5, 5);
  level.grid[2][1].elev = 2;
  const shot = simulateShot(level, level.start, { kind: CARD_KINDS.CHIP, air: 1 }, 1);
  assert.equal(shot.hazard, null);
  assert.equal(shot.path.length, 2);
  assertAerialRebound(shot, level.start, 1, 'cliff', 0, 2);
});

test('all aerial cards rebound from hedges and respect their own climb limit', () => {
  const cards = [
    { kind: CARD_KINDS.CHIP, air: 1 },
    { kind: CARD_KINDS.CHIP_ROLL, air: 2, roll: 1 },
    { kind: CARD_KINDS.BACKSPIN, air: 2, back: 1 },
    { kind: CARD_KINDS.SUPER_LOB, air: 2, climb: 2 },
  ];
  for (const card of cards) {
    const level = makeFlatLevel(6, 5);
    const target = level.grid[2][card.air];
    target.elev = card.climb ?? 1;
    const allowed = simulateShot(level, level.start, card, 1);
    assert.equal(allowed.path[0].type, 'arc', card.kind);
    assert.ok(allowed.events.includes('chip_land'), card.kind);
    target.elev++;
    const cliff = simulateShot(level, level.start, card, 1);
    assertAerialRebound(cliff, level.start, card.air, 'cliff', 0, target.elev);
    target.elev = 0;
    target.terrain = TERRAIN.WALL;
    const wall = simulateShot(level, level.start, card, 1);
    assertAerialRebound(wall, level.start, card.air, 'hedge', 0, 0);
  }
});

test('water hazard resets ball to pre-shot position', () => {
  const lvl = makeFlatLevel(5, 5);
  lvl.grid[2][2].terrain = TERRAIN.WATER;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.equal(res.hazard, 'water');
  assert.deepEqual(res.endPos, { x: 0, y: 2 });
});

test('chipping over the edge of the map returns void hazard and resets ball to pre-shot position', () => {
  const lvl = makeFlatLevel(5, 5);
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.CHIP, air: 2 }, 3);
  assert.equal(res.hazard, 'void');
  assert.equal(res.won, false);
  assert.deepEqual(res.endPos, { x: 0, y: 2 });
  assert.deepEqual(res.path.map((seg) => seg.type), ['arc']);
  assert.equal(res.path[0].toElev, -1);
  assert.ok(res.events.includes('void'));
});

test('portal teleports ball to linked twin and preserves roll momentum', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][1].terrain = TERRAIN.PORTAL_A;
  lvl.grid[4][3].terrain = TERRAIN.PORTAL_B;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.ok(res.events.includes('portal'));
  assert.deepEqual(res.endPos, { x: 4, y: 4 });
});

test('backspin card chips forward then rolls 1 tile back', () => {
  const lvl = makeFlatLevel(6, 5);
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 }, 1);
  assert.deepEqual(res.endPos, { x: 2, y: 2 });
  assert.ok(res.events.includes('backspin'));
});

test('backspin card landing on ice ignores spin and slides forward', () => {
  const lvl = makeFlatLevel(7, 5);
  lvl.grid[2][3].terrain = TERRAIN.ICE;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 }, 1);
  assert.deepEqual(res.endPos, { x: 4, y: 2 });
  assert.ok(res.events.includes('ice_slide'));
  assert.equal(res.events.includes('backspin'), false);
  assert.deepEqual(res.path.map((seg) => seg.type), ['arc', 'slide']);
  assert.equal(res.path[1].dir, 1);

  // Consecutive ice tiles keep sliding forward until off ice
  lvl.grid[2][4].terrain = TERRAIN.ICE;
  const chain = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 }, 1);
  assert.deepEqual(chain.endPos, { x: 5, y: 2 });
  assert.equal(chain.events.includes('backspin'), false);
});

test('backspin card landing on ice slides forward into cup and solver finds it', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][2].terrain = TERRAIN.ICE;
  lvl.grid[2][3].terrain = TERRAIN.CUP;
  lvl.cup = { x: 3, y: 2 };
  lvl.cards = [{ kind: CARD_KINDS.BACKSPIN, air: 2, back: 1 }];

  const shot = simulateShot(lvl, lvl.start, lvl.cards[0], 1);
  assert.equal(shot.won, true);
  assert.deepEqual(shot.endPos, { x: 3, y: 2 });
  assert.equal(shot.events.includes('backspin'), false);

  const sol = solveLevel(lvl);
  assert.deepEqual(sol, [{ cardIndex: 0, dir: 1 }]);

  const data = JSON.parse(readFileSync(new URL('../models/caddie_net.json', import.meta.url), 'utf8'));
  const net = new CaddieNet();
  net.loadFromJSON(data);
  const ev = net.evaluateBoard(lvl, lvl.start, 0);
  assert.equal(ev.best.cardIndex, 0);
  assert.equal(ev.best.dir, 1);
  assert.equal(ev.best.won, true);
});

test('backspin card landing on grass still spins backward onto adjacent ice', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][2].terrain = TERRAIN.ICE;
  lvl.grid[2][1].terrain = TERRAIN.ICE;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 }, 1);
  assert.deepEqual(res.endPos, { x: 0, y: 2 });
  assert.ok(res.events.includes('backspin'));
  assert.ok(res.events.includes('ice_slide'));
});

test('backspin card landing on ice before a wall bounces and stops on the ice', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][2].terrain = TERRAIN.ICE;
  lvl.grid[2][3].terrain = TERRAIN.WALL;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 2, back: 1 }, 1);
  assert.deepEqual(res.endPos, { x: 2, y: 2 });
  assert.ok(res.events.includes('wall_bounce'));
  assert.equal(res.events.includes('backspin'), false);
});

test('spring pad launches ball 2 tiles forward over water', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][1].terrain = TERRAIN.SPRING;
  lvl.grid[2][2].terrain = TERRAIN.WATER;
  const res = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.ok(res.events.includes('spring'));
  assert.deepEqual(res.endPos, { x: 3, y: 2 });
});

test('a blocked spring launch rebounds to the pad and spends its remaining momentum', () => {
  const level = makeFlatLevel(6, 5);
  level.grid[2][1].terrain = TERRAIN.SPRING;
  level.grid[2][3].terrain = TERRAIN.WALL;
  const shot = simulateShot(level, level.start, { kind: CARD_KINDS.ROLL, roll: 4 }, 1);
  assert.deepEqual(shot.path.map((seg) => seg.type), ['roll', 'impact', 'rebound']);
  assert.equal(shot.path[1].launch, 'spring');
  assertAerialRebound(shot, { x: 1, y: 2 }, 3, 'hedge', 0, 0);
});

test('spring landings stop in sand and drain momentum in mud', () => {
  const level = makeFlatLevel(7, 5);
  level.grid[2][1].terrain = TERRAIN.SPRING;
  for (const [terrain, x, event] of [
    [TERRAIN.SAND, 3, 'sand_stop'],
    [TERRAIN.MUD, 4, 'mud_slow'],
  ]) {
    level.grid[2][3].terrain = terrain;
    const shot = simulateShot(level, level.start, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
    assert.deepEqual(shot.endPos, { x, y: 2 });
    assert.ok(shot.events.includes(event));
  }
});

test('consecutive springs chain directly from roll and aerial shots and preserve extra roll', () => {
  const level = makeFlatLevel(8, 5);
  level.grid[2][1].terrain = TERRAIN.SPRING;
  level.grid[2][3].terrain = TERRAIN.SPRING;
  level.grid[2][5].terrain = TERRAIN.SPRING;

  // Roll 1 chains across all 3 mushrooms: (0,2) -> (1,2) -> (3,2) -> (5,2) -> (7,2)
  const fromRoll = simulateShot(level, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(fromRoll.endPos, { x: 7, y: 2 });
  assert.deepEqual(fromRoll.path.map((seg) => seg.type), ['roll', 'spring', 'spring', 'spring']);
  assert.equal(fromRoll.events.filter((e) => e === 'spring').length, 3);

  // Roll 2 chains across 2 mushrooms then rolls 1 extra tile onto (6, 2)
  level.grid[2][5].terrain = TERRAIN.GRASS;
  const withExtraRoll = simulateShot(level, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.deepEqual(withExtraRoll.endPos, { x: 6, y: 2 });
  assert.deepEqual(withExtraRoll.path.map((seg) => seg.type), ['roll', 'spring', 'spring', 'roll']);
  assert.equal(withExtraRoll.events.filter((e) => e === 'spring').length, 2);

  // Chip, Pitch, and Super Lob landing on a mushroom chain directly through the next mushroom
  for (const card of [
    { kind: CARD_KINDS.CHIP, air: 1 },
    { kind: CARD_KINDS.CHIP_ROLL, air: 1, roll: 1 },
    { kind: CARD_KINDS.SUPER_LOB, air: 1, climb: 2 },
  ]) {
    const shot = simulateShot(level, { x: 0, y: 2 }, card, 1);
    assert.deepEqual(shot.endPos, { x: 5, y: 2 }, card.kind);
    assert.deepEqual(shot.path.map((seg) => seg.type), ['arc', 'spring', 'spring'], card.kind);
    assert.equal(shot.events.filter((e) => e === 'spring').length, 2, card.kind);
  }

  // Backspin landing on a mushroom chains backward through another mushroom
  const backLevel = makeFlatLevel(8, 5);
  backLevel.grid[2][5].terrain = TERRAIN.SPRING;
  backLevel.grid[2][3].terrain = TERRAIN.SPRING;
  const backShot = simulateShot(backLevel, { x: 2, y: 2 }, { kind: CARD_KINDS.BACKSPIN, air: 3, back: 1 }, 1);
  assert.deepEqual(backShot.endPos, { x: 1, y: 2 });
  assert.deepEqual(backShot.path.map((seg) => seg.type), ['arc', 'spring', 'spring']);
  assert.equal(backShot.path[1].dir, 3);
  assert.equal(backShot.path[2].dir, 3);
});

test('chained springs sink into cup, climb elevation tiers, and solver and CaddieNet find the line', () => {
  const lvl = makeFlatLevel(7, 5);
  lvl.grid[2][1].terrain = TERRAIN.SPRING;
  lvl.grid[2][3].terrain = TERRAIN.SPRING;
  lvl.grid[2][3].elev = 1;
  lvl.grid[2][5].terrain = TERRAIN.CUP;
  lvl.grid[2][5].elev = 2;
  lvl.cup = { x: 5, y: 2 };
  lvl.cards = [{ kind: CARD_KINDS.ROLL, roll: 1 }];

  const shot = simulateShot(lvl, lvl.start, lvl.cards[0], 1);
  assert.equal(shot.won, true);
  assert.deepEqual(shot.endPos, { x: 5, y: 2 });
  assert.equal(shot.events.filter((e) => e === 'spring').length, 2);

  const sol = solveLevel(lvl);
  assert.deepEqual(sol, [{ cardIndex: 0, dir: 1 }]);

  const data = JSON.parse(readFileSync(new URL('../models/caddie_net.json', import.meta.url), 'utf8'));
  const net = new CaddieNet();
  net.loadFromJSON(data);
  const ev = net.evaluateBoard(lvl, lvl.start, 0);
  assert.equal(ev.best.cardIndex, 0);
  assert.equal(ev.best.dir, 1);
  assert.equal(ev.best.won, true);
});

test('chained springs rebound to the blocked pad, reset on water/void, and trigger final tile effects', () => {
  // Blocked second mushroom rebounds to the second mushroom and stops
  const blocked = makeFlatLevel(7, 5);
  blocked.grid[2][1].terrain = TERRAIN.SPRING;
  blocked.grid[2][3].terrain = TERRAIN.SPRING;
  blocked.grid[2][5].terrain = TERRAIN.WALL;
  const hedgeBounce = simulateShot(blocked, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.deepEqual(hedgeBounce.path.map((seg) => seg.type), ['roll', 'spring', 'impact', 'rebound']);
  assert.equal(hedgeBounce.path[2].launch, 'spring');
  assertAerialRebound(hedgeBounce, { x: 3, y: 2 }, 5, 'hedge', 0, 0);

  // Water at end of spring chain resets to pre-shot start
  const wet = makeFlatLevel(7, 5);
  wet.grid[2][1].terrain = TERRAIN.SPRING;
  wet.grid[2][3].terrain = TERRAIN.SPRING;
  wet.grid[2][5].terrain = TERRAIN.WATER;
  const splash = simulateShot(wet, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.equal(splash.hazard, 'water');
  assert.deepEqual(splash.endPos, { x: 0, y: 2 });
  assert.equal(splash.events.filter((e) => e === 'spring').length, 2);

  // Void at end of spring chain resets to pre-shot start
  const edge = makeFlatLevel(5, 5);
  edge.grid[2][1].terrain = TERRAIN.SPRING;
  edge.grid[2][3].terrain = TERRAIN.SPRING;
  const offMap = simulateShot(edge, { x: 0, y: 2 }, { kind: CARD_KINDS.CHIP, air: 1 }, 1);
  assert.equal(offMap.hazard, 'void');
  assert.deepEqual(offMap.endPos, { x: 0, y: 2 });
  assert.equal(offMap.events.filter((e) => e === 'spring').length, 2);

  // Sand stops at end of chain, mud drains extra roll, ramp slides downhill
  const sandy = makeFlatLevel(8, 5);
  sandy.grid[2][1].terrain = TERRAIN.SPRING;
  sandy.grid[2][3].terrain = TERRAIN.SPRING;
  sandy.grid[2][5].terrain = TERRAIN.SAND;
  const sandRes = simulateShot(sandy, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.deepEqual(sandRes.endPos, { x: 5, y: 2 });
  assert.ok(sandRes.events.includes('sand_stop'));

  sandy.grid[2][5].terrain = TERRAIN.MUD;
  const mudRes = simulateShot(sandy, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.deepEqual(mudRes.endPos, { x: 6, y: 2 });
  assert.ok(mudRes.events.includes('mud_slow'));
});

test('rolling or sliding off a ramp onto a second spring triggers it immediately without cooldown', () => {
  // Spring at (1, 2) lands on grass (3, 2), then remaining roll enters spring at (4, 2) -> (6, 2)
  const rollChain = makeFlatLevel(8, 5);
  rollChain.grid[2][1].terrain = TERRAIN.SPRING;
  rollChain.grid[2][4].terrain = TERRAIN.SPRING;
  const rolled = simulateShot(rollChain, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.deepEqual(rolled.endPos, { x: 6, y: 2 });
  assert.deepEqual(rolled.path.map((seg) => seg.type), ['roll', 'spring', 'roll', 'spring']);
  assert.equal(rolled.events.filter((e) => e === 'spring').length, 2);

  // Spring at (1, 2) lands on rampN (3, 2) -> slides S onto spring (3, 3) -> launches S to (3, 5)
  const rampChain = makeFlatLevel(6, 7);
  rampChain.grid[2][1].terrain = TERRAIN.SPRING;
  rampChain.grid[1][3].elev = 1;
  rampChain.grid[2][3].terrain = TERRAIN.RAMP_N;
  rampChain.grid[3][3].terrain = TERRAIN.SPRING;
  const fromRoll = simulateShot(rampChain, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(fromRoll.endPos, { x: 3, y: 5 });
  assert.equal(fromRoll.events.filter((e) => e === 'spring').length, 2);
  assert.ok(fromRoll.events.includes('ramp_slide'));
});

test('indirect spring, ramp, and ice cycles terminate cleanly via visitedRollStates', () => {
  const lvl = makeFlatLevel(5, 5);
  lvl.grid[2][0].terrain = TERRAIN.RAMP_W; // downhill E
  lvl.grid[2][1].terrain = TERRAIN.ICE;
  lvl.grid[2][2].terrain = TERRAIN.SPRING;
  lvl.grid[2][3].terrain = TERRAIN.ICE;
  lvl.grid[2][4].terrain = TERRAIN.RAMP_E; // downhill W

  const shot = simulateShot(lvl, { x: 1, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.equal(shot.hazard, null);
  assert.deepEqual(shot.endPos, { x: 1, y: 2 });
  assert.equal(shot.events.filter((e) => e === 'spring').length, 2);
});

test('driving sideways onto a ramp rolls downhill instead of stopping on the slope', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[1][3].elev = 1;
  lvl.grid[2][3].terrain = TERRAIN.RAMP_N; // uphill N, downhill S toward (3, 3)

  // Drive 3 reaches the ramp sideways on its last step -> slides 1 tile downhill (S)
  const drive = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.deepEqual(drive.endPos, { x: 3, y: 3 });
  assert.ok(drive.events.includes('ramp_slide'));
  assert.deepEqual(drive.path.map((seg) => seg.type), ['roll', 'roll', 'roll', 'roll']);
  assert.equal(drive.path.at(-1).dir, 2);

  // Pitch (chip_roll) rolling sideways onto the ramp on its final step also rolls downhill
  const pitch = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.CHIP_ROLL, air: 2, roll: 1 }, 1);
  assert.deepEqual(pitch.endPos, { x: 3, y: 3 });
  assert.ok(pitch.events.includes('ramp_slide'));

  // Driving sideways across the ramp with remaining momentum keeps rolling across
  const cross = simulateShot(lvl, { x: 2, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.deepEqual(cross.endPos, { x: 4, y: 2 });
  assert.equal(cross.events.includes('ramp_slide'), false);

  // When downhill is blocked by a hedge or cliff, a zero-momentum sideways stop must not bounce uphill
  const blocked = makeFlatLevel(5, 5);
  blocked.grid[1][2].elev = 1;
  blocked.grid[1][2].terrain = TERRAIN.CUP;
  blocked.grid[2][2].terrain = TERRAIN.RAMP_N; // uphill N -> cup, downhill S -> hedge
  blocked.grid[3][2].terrain = TERRAIN.WALL;
  const stopped = simulateShot(blocked, { x: 1, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.equal(stopped.won, false);
  assert.deepEqual(stopped.endPos, { x: 2, y: 2 });
  assert.equal(stopped.events.includes('ramp_slide'), false);
  assert.equal(stopped.events.includes('wall_bounce'), false);
});

test('sideways drive onto a ramp slides downhill into cup and solver and CaddieNet find it', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[1][3].elev = 1;
  lvl.grid[2][3].terrain = TERRAIN.RAMP_N; // downhill S -> (3, 3)
  lvl.grid[3][3].terrain = TERRAIN.CUP;
  lvl.cup = { x: 3, y: 3 };
  lvl.cards = [{ kind: CARD_KINDS.ROLL, roll: 3 }];

  const shot = simulateShot(lvl, lvl.start, lvl.cards[0], 1);
  assert.equal(shot.won, true);
  assert.deepEqual(shot.endPos, { x: 3, y: 3 });
  assert.ok(shot.events.includes('ramp_slide'));

  const sol = solveLevel(lvl);
  assert.deepEqual(sol, [{ cardIndex: 0, dir: 1 }]);

  const data = JSON.parse(readFileSync(new URL('../models/caddie_net.json', import.meta.url), 'utf8'));
  const net = new CaddieNet();
  net.loadFromJSON(data);
  const ev = net.evaluateBoard(lvl, lvl.start, 0);
  assert.equal(ev.best.cardIndex, 0);
  assert.equal(ev.best.dir, 1);
  assert.equal(ev.best.won, true);
});

test('ramps roll back uphill without momentum, climb with momentum, and boost downhill', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][2].terrain = TERRAIN.RAMP_E; // climbs E onto (3, 2)
  lvl.grid[2][3].elev = 1;
  lvl.grid[2][4].elev = 1;

  // Uphill with roll 1 -> rolls back down to (1, 2)
  const short = simulateShot(lvl, { x: 1, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(short.endPos, { x: 1, y: 2 });
  assert.ok(short.events.includes('ramp_rollback'));

  // Uphill with roll 2 -> crests ramp onto (3, 2)
  const climb = simulateShot(lvl, { x: 1, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 2 }, 1);
  assert.deepEqual(climb.endPos, { x: 3, y: 2 });

  // Downhill with roll 1 -> gains bonus step onto (1, 2)
  const down = simulateShot(lvl, { x: 3, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 3);
  assert.deepEqual(down.endPos, { x: 1, y: 2 });
  assert.ok(down.events.includes('ramp_boost'));
});

test('spring pad launching onto a ramp rolls downhill instead of stopping on the slope', () => {
  const lvl = makeFlatLevel(7, 5);
  lvl.grid[2][1].terrain = TERRAIN.SPRING;
  lvl.grid[1][3].elev = 1;
  lvl.grid[2][3].terrain = TERRAIN.RAMP_N; // downhill S -> (3, 3)

  // Roll 1 onto spring -> lands on rampN -> slides downhill to (3, 3)
  const fromRoll = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(fromRoll.endPos, { x: 3, y: 3 });
  assert.ok(fromRoll.events.includes('spring'));
  assert.ok(fromRoll.events.includes('ramp_slide'));

  // Roll 3 onto spring -> lands on rampN with extra roll -> rolls 2 tiles downhill to (3, 4)
  const fromDrive = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 1);
  assert.deepEqual(fromDrive.endPos, { x: 3, y: 4 });
  assert.ok(fromDrive.events.includes('ramp_slide'));

  // Chip onto spring -> lands on rampN -> slides downhill to (3, 3)
  const fromChip = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.CHIP, air: 1 }, 1);
  assert.deepEqual(fromChip.endPos, { x: 3, y: 3 });
  assert.ok(fromChip.events.includes('spring'));
  assert.ok(fromChip.events.includes('ramp_slide'));

  // Spring landing on a ramp whose downhill exit is blocked by a hedge must not bounce uphill
  lvl.grid[3][3].terrain = TERRAIN.WALL;
  const blockedRoll = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 1 }, 1);
  assert.deepEqual(blockedRoll.endPos, { x: 3, y: 2 });
  assert.equal(blockedRoll.events.includes('ramp_slide'), false);
  const blockedChip = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.CHIP, air: 1 }, 1);
  assert.deepEqual(blockedChip.endPos, { x: 3, y: 2 });
  assert.equal(blockedChip.events.includes('ramp_slide'), false);
});

test('losing remaining momentum on a wall rebound while on a ramp slides downhill when open', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[4][2].terrain = TERRAIN.WALL; // first bounce S from (2, 3)
  lvl.grid[0][2].terrain = TERRAIN.WALL; // second bounce N from (2, 1)
  lvl.grid[1][1].elev = 1;
  lvl.grid[1][2].terrain = TERRAIN.RAMP_W; // uphill W, downhill E -> (3, 1)

  // Start at (2, 3), roll S with 3 -> bounce N off (2, 4) -> (2, 2) -> (2, 1) rampW (1 step left) -> bounce off (2, 0) drains last step -> slides E to (3, 1)
  const shot = simulateShot(lvl, { x: 2, y: 3 }, { kind: CARD_KINDS.ROLL, roll: 3 }, 2);
  assert.deepEqual(shot.endPos, { x: 3, y: 1 });
  assert.equal(shot.events.filter((e) => e === 'wall_bounce').length, 2);
  assert.ok(shot.events.includes('ramp_slide'));
});

test('trapped sideways between two hedges on a ramp still slides downhill when open', () => {
  const lvl = makeFlatLevel(6, 5);
  lvl.grid[2][0].elev = 2; // drop off ledge onto (1, 2)
  lvl.grid[2][2].terrain = TERRAIN.WALL;
  lvl.grid[1][1].elev = 1;
  lvl.grid[2][1].terrain = TERRAIN.RAMP_N; // uphill N, downhill S -> (1, 3) grass

  const shot = simulateShot(lvl, { x: 0, y: 2 }, { kind: CARD_KINDS.ROLL, roll: 4 }, 1);
  assert.deepEqual(shot.endPos, { x: 1, y: 3 });
  assert.equal(shot.events.filter((e) => e === 'wall_bounce').length, 2);
  assert.ok(shot.events.includes('ramp_slide'));
});

test('procedural generator produces BFS-solvable holes for all 4 presets', () => {
  for (const presetId of Object.keys(DIFFICULTY_PRESETS)) {
    for (let i = 1; i <= 5; i++) {
      const level = generateLevel(`test-${presetId}-${i}`, presetId);
      const sol = solveLevel(level);
      assert.ok(sol && sol.length >= 1, `Expected solvable ${presetId} hole #${i}`);
      // Verify executing BFS solution actually wins!
      let pos = { ...level.start };
      let won = false;
      for (const m of sol) {
        const res = simulateShot(level, pos, level.cards[m.cardIndex], m.dir);
        pos = res.endPos;
        if (res.won) won = true;
      }
      assert.equal(won, true, `BFS solution must sink the ball on ${presetId} #${i}`);
    }
  }
});

test('CaddieNet-v1 loads weights and produces valid softmax distribution', () => {
  const data = JSON.parse(readFileSync(new URL('../models/caddie_net.json', import.meta.url), 'utf8'));
  const net = new CaddieNet();
  net.loadFromJSON(data);
  const level = generateLevel('caddie-test-1', 'classic');
  const ev = net.evaluateBoard(level, level.start, 0);
  assert.ok(ev && ev.ranked.length > 0);
  const sumProb = ev.ranked.reduce((a, b) => a + b.prob, 0);
  assert.ok(Math.abs(sumProb - 1.0) < 1e-4, `Softmax probs must sum to 1, got ${sumProb}`);
  assert.equal(ev.best.activations.length, 32);
});
