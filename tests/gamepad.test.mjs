import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUTTONS,
  GamepadController,
  cycleUnusedCard,
  isButtonPressed,
  nextFocusIndex,
  pickPrimaryGamepad,
  readDirectionVector,
  readDpadVector,
  readStick,
  vectorToCardinal,
  vectorToIsoScreen,
} from '../src/gamepad.js';

function makeGamepad({
  id = 'Standard Gamepad',
  index = 0,
  connected = true,
  axes = [0, 0, 0, 0],
  pressed = [],
  analog = {},
} = {}) {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: pressed.includes(i),
    value: analog[i] !== undefined ? analog[i] : pressed.includes(i) ? 1 : 0,
  }));
  return { id, index, connected, axes, buttons };
}

test('isButtonPressed handles digital buttons, analog triggers, and missing slots', () => {
  const gp = makeGamepad({ pressed: [BUTTONS.A], analog: { [BUTTONS.RT]: 0.72, [BUTTONS.LT]: 0.2 } });
  assert.equal(isButtonPressed(gp, BUTTONS.A), true);
  assert.equal(isButtonPressed(gp, BUTTONS.B), false);
  assert.equal(isButtonPressed(gp, BUTTONS.RT), true);
  assert.equal(isButtonPressed(gp, BUTTONS.LT), false);
  assert.equal(isButtonPressed(null, BUTTONS.A), false);
  assert.equal(isButtonPressed(gp, 99), false);
});

test('readStick enforces radial deadzone and rescales magnitude cleanly', () => {
  const inside = makeGamepad({ axes: [0.2, -0.2, 0, 0] });
  assert.deepEqual(readStick(inside), { x: 0, y: 0, magnitude: 0, active: false });

  const edge = makeGamepad({ axes: [1, 0, 0, 0] });
  const r = readStick(edge, 0, 1, 0.35);
  assert.equal(r.active, true);
  assert.ok(Math.abs(r.x - 1) < 1e-6);
  assert.ok(Math.abs(r.y) < 1e-6);
  assert.ok(Math.abs(r.magnitude - 1) < 1e-6);
});

test('readDirectionVector prioritizes D-Pad over Left Stick and supports diagonals', () => {
  const dpadAndStick = makeGamepad({
    axes: [0.9, 0, 0, 0],
    pressed: [BUTTONS.DPAD_UP, BUTTONS.DPAD_LEFT],
  });
  assert.deepEqual(readDpadVector(dpadAndStick), { x: -1, y: -1, active: true });
  assert.deepEqual(readDirectionVector(dpadAndStick), { x: -1, y: -1, source: 'dpad', active: true });

  const stickOnly = makeGamepad({ axes: [0, 0.85, 0, 0] });
  const dir = readDirectionVector(stickOnly);
  assert.equal(dir.source, 'stick');
  assert.equal(dir.active, true);
  assert.ok(dir.y > 0.7);
});

test('vectorToCardinal and vectorToIsoScreen map D-Pad and analog stick cleanly', () => {
  assert.equal(vectorToCardinal(0, 0), null);
  assert.equal(vectorToCardinal(0.8, 0.2), 'right');
  assert.equal(vectorToCardinal(-0.8, 0.1), 'left');
  assert.equal(vectorToCardinal(0.1, -0.9), 'up');
  assert.equal(vectorToCardinal(0.1, 0.9), 'down');

  // Cardinal D-Pad matches keyboard isometric directions
  assert.deepEqual(vectorToIsoScreen(0, -1, 'dpad'), { dx: 1, dy: -1 });
  assert.deepEqual(vectorToIsoScreen(1, 0, 'dpad'), { dx: 1, dy: 1 });
  assert.deepEqual(vectorToIsoScreen(0, 1, 'dpad'), { dx: -1, dy: 1 });
  assert.deepEqual(vectorToIsoScreen(-1, 0, 'dpad'), { dx: -1, dy: -1 });

  // Diagonal D-Pad and analog stick pass through directly
  assert.deepEqual(vectorToIsoScreen(-1, -1, 'dpad'), { dx: -1, dy: -1 });
  assert.deepEqual(vectorToIsoScreen(0.6, -0.8, 'stick'), { dx: 0.6, dy: -0.8 });
});

test('cycleUnusedCard skips played cards and wraps around', () => {
  // 4 cards, card 1 already used (mask 0b0010 = 2)
  assert.equal(cycleUnusedCard(4, 0b0010, 0, 1), 2);
  assert.equal(cycleUnusedCard(4, 0b0010, 2, 1), 3);
  assert.equal(cycleUnusedCard(4, 0b0010, 3, 1), 0);
  assert.equal(cycleUnusedCard(4, 0b0010, 0, -1), 3);
  assert.equal(cycleUnusedCard(4, 0b0010, 2, -1), 0);
  // If current card is null or used, picks first/last unused
  assert.equal(cycleUnusedCard(4, 0b0011, null, 1), 2);
  assert.equal(cycleUnusedCard(4, 0b0011, null, -1), 3);
  // All cards used
  assert.equal(cycleUnusedCard(3, 0b0111, 0, 1), null);
});

test('nextFocusIndex wraps cleanly in both directions', () => {
  assert.equal(nextFocusIndex(-1, 3, 1), 0);
  assert.equal(nextFocusIndex(-1, 3, -1), 2);
  assert.equal(nextFocusIndex(0, 3, -1), 2);
  assert.equal(nextFocusIndex(2, 3, 1), 0);
  assert.equal(nextFocusIndex(0, 0, 1), -1);
});

test('GamepadController fires edge-triggered button presses and tracks connection', () => {
  const buttons = [];
  const connections = [];
  let inputs = 0;

  const ctrl = new GamepadController({
    onButtonDown: (b) => buttons.push(b),
    onConnectionChange: (conn) => connections.push(conn),
    onAnyInput: () => { inputs += 1; },
  });

  // Connect and press A + RB
  ctrl.poll([makeGamepad({ pressed: [BUTTONS.A, BUTTONS.RB] })], 100);
  assert.equal(ctrl.connected, true);
  assert.deepEqual(connections, [true]);
  assert.deepEqual(buttons, [BUTTONS.A, BUTTONS.RB]);
  assert.equal(inputs, 1);

  // Holding A + RB should not re-fire
  ctrl.poll([makeGamepad({ pressed: [BUTTONS.A, BUTTONS.RB] })], 200);
  assert.deepEqual(buttons, [BUTTONS.A, BUTTONS.RB]);
  assert.equal(inputs, 1);

  // Release A, then press A again
  ctrl.poll([makeGamepad({ pressed: [BUTTONS.RB] })], 250);
  ctrl.poll([makeGamepad({ pressed: [BUTTONS.A, BUTTONS.RB] })], 300);
  assert.deepEqual(buttons, [BUTTONS.A, BUTTONS.RB, BUTTONS.A]);

  // Disconnect
  ctrl.poll([null], 400);
  assert.equal(ctrl.connected, false);
  assert.deepEqual(connections, [true, false]);
});

test('GamepadController applies key-repeat timing for held D-Pad / stick navigation', () => {
  const navs = [];
  const ctrl = new GamepadController({
    config: { repeatDelayMs: 300, repeatIntervalMs: 100 },
    onNav: (dir) => navs.push(dir),
  });

  const downGp = makeGamepad({ pressed: [BUTTONS.DPAD_DOWN] });
  const idleGp = makeGamepad();

  ctrl.poll([downGp], 0);     // initial press -> fires
  ctrl.poll([downGp], 150);   // before delay -> no fire
  ctrl.poll([downGp], 300);   // at delay -> fires
  ctrl.poll([downGp], 350);   // before interval -> no fire
  ctrl.poll([downGp], 400);   // at interval -> fires
  ctrl.poll([idleGp], 450);   // release resets repeat timer
  ctrl.poll([downGp], 460);   // fresh press -> fires immediately

  assert.deepEqual(navs, ['down', 'down', 'down', 'down']);
});

test('GamepadController right-stick flick rotates camera once per flick', () => {
  const rots = [];
  const ctrl = new GamepadController({
    onCameraRotate: (d) => rots.push(d),
  });

  ctrl.poll([makeGamepad({ axes: [0, 0, 0.9, 0] })], 0);
  ctrl.poll([makeGamepad({ axes: [0, 0, 0.95, 0] })], 50);
  ctrl.poll([makeGamepad({ axes: [0, 0, 0, 0] })], 100);
  ctrl.poll([makeGamepad({ axes: [0, 0, -0.9, 0] })], 150);

  assert.deepEqual(rots, [1, -1]);
});

test('GamepadController right-stick analog orbit emits continuous smooth vectors and R3 button events', () => {
  const orbits = [];
  const buttons = [];
  const ctrl = new GamepadController({
    onCameraOrbit: (x, y, dt) => orbits.push({ x, y, dt }),
    onButtonDown: (b) => buttons.push(b),
  });

  // Below camera deadzone: no orbit
  ctrl.poll([makeGamepad({ axes: [0, 0, 0.1, -0.05] })], 0);
  assert.equal(orbits.length, 0);

  // Deflected right stick emits smooth orbit vector with dt
  ctrl.poll([makeGamepad({ axes: [0, 0, 0.85, -0.4] })], 16);
  ctrl.poll([makeGamepad({ axes: [0, 0, 0.85, -0.4] })], 32);
  assert.equal(orbits.length, 2);
  assert.ok(orbits[0].x > 0 && orbits[0].y < 0);
  assert.ok(orbits[1].dt > 0 && orbits[1].dt <= 0.05);

  // R3 click triggers button down for camera reset
  ctrl.poll([makeGamepad({ pressed: [BUTTONS.R3] })], 48);
  assert.deepEqual(buttons, [BUTTONS.R3]);
});

test('GamepadController start/stop manages requestAnimationFrame loop and picks first connected pad', () => {
  assert.equal(pickPrimaryGamepad([null, makeGamepad({ connected: false }), makeGamepad({ index: 2 })]).index, 2);

  let rafCb = null;
  let cancelled = null;
  const pressed = [];
  const ctrl = new GamepadController({
    getGamepads: () => [makeGamepad({ pressed: [BUTTONS.START] })],
    requestAnimationFrame: (fn) => { rafCb = fn; return 42; },
    cancelAnimationFrame: (id) => { cancelled = id; },
    now: () => 1000,
    onButtonDown: (b) => pressed.push(b),
  });

  ctrl.start();
  assert.equal(typeof rafCb, 'function');
  rafCb();
  assert.deepEqual(pressed, [BUTTONS.START]);
  ctrl.stop();
  assert.equal(cancelled, 42);
});
