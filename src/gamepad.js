// Pure, unit-testable Web Gamepad API input module for Life of Golf.
// Standard W3C Gamepad mapping: https://w3c.github.io/gamepad/#remapping

export const BUTTONS = Object.freeze({
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
});

export const DEFAULT_CONFIG = Object.freeze({
  deadzone: 0.35,
  cameraDeadzone: 0.18,
  triggerThreshold: 0.5,
  repeatDelayMs: 360,
  repeatIntervalMs: 140,
});

/**
 * Safely check whether a gamepad button is pressed (supports both digital `.pressed` and analog `.value`).
 */
export function isButtonPressed(gamepad, index, threshold = DEFAULT_CONFIG.triggerThreshold) {
  if (!gamepad || !Array.isArray(gamepad.buttons) && !(gamepad.buttons && typeof gamepad.buttons.length === 'number')) {
    return false;
  }
  const btn = gamepad.buttons[index];
  if (btn == null) return false;
  if (typeof btn === 'number') return btn >= threshold;
  return Boolean(btn.pressed) || (typeof btn.value === 'number' && btn.value >= threshold);
}

/**
 * Read a 2-axis analog stick with radial deadzone filtering.
 */
export function readStick(gamepad, xAxis = 0, yAxis = 1, deadzone = DEFAULT_CONFIG.deadzone) {
  if (!gamepad || !gamepad.axes || gamepad.axes.length <= Math.max(xAxis, yAxis)) {
    return { x: 0, y: 0, magnitude: 0, active: false };
  }
  const rx = Number(gamepad.axes[xAxis]) || 0;
  const ry = Number(gamepad.axes[yAxis]) || 0;
  const mag = Math.hypot(rx, ry);
  if (mag < deadzone) {
    return { x: 0, y: 0, magnitude: 0, active: false };
  }
  const clamped = Math.min(1, mag);
  const scaled = (clamped - deadzone) / (1 - deadzone);
  const nx = (rx / mag) * scaled;
  const ny = (ry / mag) * scaled;
  return { x: nx, y: ny, magnitude: scaled, active: true };
}

/**
 * Read the D-Pad buttons as a normalized-ish screen vector (x: -1..1, y: -1..1).
 */
export function readDpadVector(gamepad) {
  const up = isButtonPressed(gamepad, BUTTONS.DPAD_UP);
  const down = isButtonPressed(gamepad, BUTTONS.DPAD_DOWN);
  const left = isButtonPressed(gamepad, BUTTONS.DPAD_LEFT);
  const right = isButtonPressed(gamepad, BUTTONS.DPAD_RIGHT);
  const x = (right ? 1 : 0) - (left ? 1 : 0);
  const y = (down ? 1 : 0) - (up ? 1 : 0);
  return { x, y, active: x !== 0 || y !== 0 };
}

/**
 * Combine D-Pad (takes priority when pressed) and Left Stick into a single direction vector.
 */
export function readDirectionVector(gamepad, deadzone = DEFAULT_CONFIG.deadzone) {
  const dpad = readDpadVector(gamepad);
  if (dpad.active) {
    return { x: dpad.x, y: dpad.y, source: 'dpad', active: true };
  }
  const stick = readStick(gamepad, 0, 1, deadzone);
  if (stick.active) {
    return { x: stick.x, y: stick.y, source: 'stick', active: true };
  }
  return { x: 0, y: 0, source: null, active: false };
}

/**
 * Quantize a 2D input vector into a 4-way cardinal UI navigation direction.
 */
export function vectorToCardinal(x, y) {
  if (x === 0 && y === 0) return null;
  if (Math.abs(x) >= Math.abs(y)) {
    return x > 0 ? 'right' : 'left';
  }
  return y > 0 ? 'down' : 'up';
}

/**
 * Map a gamepad direction vector to screen-space isometric aim coordinates.
 * Pure cardinal D-Pad presses mirror the keyboard Arrow/WASD mapping:
 *   Up -> (1, -1), Right -> (1, 1), Down -> (-1, 1), Left -> (-1, -1).
 * Diagonal D-Pad presses and analog Left Stick vectors pass through directly.
 */
export function vectorToIsoScreen(x, y, source = 'stick') {
  if (x === 0 && y === 0) return null;
  if (source === 'dpad' && (x === 0 || y === 0)) {
    if (y < 0) return { dx: 1, dy: -1 };
    if (x > 0) return { dx: 1, dy: 1 };
    if (y > 0) return { dx: -1, dy: 1 };
    return { dx: -1, dy: -1 };
  }
  return { dx: x, dy: y };
}

/**
 * Cycle to the next/previous unused shot card in the hand, wrapping around.
 * Returns null if no unused cards remain.
 */
export function cycleUnusedCard(cardCount, usedMask, currentIndex, delta = 1) {
  if (cardCount <= 0) return null;
  const available = [];
  for (let i = 0; i < cardCount; i++) {
    if (!(usedMask & (1 << i))) available.push(i);
  }
  if (available.length === 0) return null;
  const pos = available.indexOf(currentIndex);
  if (pos === -1) return delta >= 0 ? available[0] : available[available.length - 1];
  const step = delta >= 0 ? 1 : -1;
  return available[(pos + step + available.length) % available.length];
}

/**
 * Wrapping index helper for UI focus navigation.
 */
export function nextFocusIndex(currentIndex, count, delta = 1) {
  if (count <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= count) {
    return delta >= 0 ? 0 : count - 1;
  }
  return (currentIndex + delta + count) % count;
}

/**
 * Select the first active connected gamepad from a getGamepads() list.
 */
export function pickPrimaryGamepad(gamepads) {
  if (!gamepads) return null;
  let fallback = null;
  for (let i = 0; i < gamepads.length; i++) {
    const gp = gamepads[i];
    if (!gp || gp.connected === false) continue;
    if (gp.mapping === 'standard') return gp;
    if (!fallback) fallback = gp;
  }
  return fallback;
}

/**
 * Stateful gamepad poller with edge detection, clean key-repeat timing, and rAF lifecycle.
 */
export class GamepadController {
  constructor(options = {}) {
    this.config = { ...DEFAULT_CONFIG, ...options.config };
    this.onButtonDown = options.onButtonDown || (() => {});
    this.onNav = options.onNav || (() => {});
    this.onAim = options.onAim || (() => {});
    this.onCameraRotate = options.onCameraRotate || (() => {});
    this.onCameraOrbit = options.onCameraOrbit || (() => {});
    this.onAnyInput = options.onAnyInput || (() => {});
    this.onConnectionChange = options.onConnectionChange || (() => {});

    this._getGamepads = options.getGamepads || (() => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []));
    this._raf = options.requestAnimationFrame || ((fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : 0));
    this._caf = options.cancelAnimationFrame || ((id) => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); });
    this._now = options.now || (() => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()));

    this._rafId = null;
    this._running = false;
    this._connectedId = null;
    this._prevButtons = new Map();
    this._navDir = null;
    this._navNextTime = 0;
    this._rightStickDir = 0;
    this._aimActive = false;
    this._lastPollMs = null;
  }

  get connected() {
    return this._connectedId !== null;
  }

  resetState() {
    this._prevButtons.clear();
    this._navDir = null;
    this._navNextTime = 0;
    this._rightStickDir = 0;
    this._aimActive = false;
    this._lastPollMs = null;
  }

  /**
   * Poll a snapshot of gamepads at timestamp `nowMs`.
   * Pure with respect to external inputs — ideal for unit testing.
   */
  poll(gamepads, nowMs = this._now()) {
    const gp = pickPrimaryGamepad(gamepads);
    const id = gp ? `${gp.index ?? 0}:${gp.id || 'gamepad'}` : null;

    if (id !== this._connectedId) {
      this._connectedId = id;
      this.resetState();
      this.onConnectionChange(id !== null, gp);
    }

    if (!gp) return null;

    const dt = this._lastPollMs === null ? 1 / 60 : Math.min(0.05, Math.max(0, (nowMs - this._lastPollMs) / 1000));
    this._lastPollMs = nowMs;

    let anyInput = false;
    const events = {
      buttonsDown: [],
      nav: null,
      aim: null,
      cameraRotate: 0,
      cameraOrbit: null,
      anyInput: false,
    };

    // Edge-detect standard action buttons (A, B, X, Y, LB, RB, LT, RT, BACK, START, R3)
    const trackedButtons = [
      BUTTONS.A,
      BUTTONS.B,
      BUTTONS.X,
      BUTTONS.Y,
      BUTTONS.LB,
      BUTTONS.RB,
      BUTTONS.LT,
      BUTTONS.RT,
      BUTTONS.BACK,
      BUTTONS.START,
      BUTTONS.R3,
    ];
    for (const idx of trackedButtons) {
      const pressed = isButtonPressed(gp, idx, this.config.triggerThreshold);
      const wasPressed = Boolean(this._prevButtons.get(idx));
      this._prevButtons.set(idx, pressed);
      if (pressed && !wasPressed) {
        anyInput = true;
        events.buttonsDown.push(idx);
      }
    }

    // Left Stick / D-Pad directional input (key-repeat for UI nav + continuous aim)
    const dir = readDirectionVector(gp, this.config.deadzone);
    if (dir.active) {
      const cardinal = vectorToCardinal(dir.x, dir.y);
      if (cardinal !== this._navDir) {
        this._navDir = cardinal;
        this._navNextTime = nowMs + this.config.repeatDelayMs;
        events.nav = cardinal;
        anyInput = true;
      } else if (nowMs >= this._navNextTime) {
        this._navNextTime = nowMs + this.config.repeatIntervalMs;
        events.nav = cardinal;
        anyInput = true;
      }

      const iso = vectorToIsoScreen(dir.x, dir.y, dir.source);
      if (iso) {
        events.aim = { ...iso, source: dir.source };
        if (!this._aimActive) anyInput = true;
        this._aimActive = true;
      }
    } else {
      this._navDir = null;
      this._navNextTime = 0;
      this._aimActive = false;
    }

    // Right Stick continuous analog camera orbit (plus legacy flick event)
    const camSnapPressed = events.buttonsDown.includes(BUTTONS.R3)
      || events.buttonsDown.includes(BUTTONS.LB)
      || events.buttonsDown.includes(BUTTONS.RB);
    const rAnalog = readStick(gp, 2, 3, this.config.cameraDeadzone);
    if (!camSnapPressed && rAnalog.active && dt > 0) {
      const mag = rAnalog.magnitude;
      const scale = 0.35 + 0.65 * mag;
      events.cameraOrbit = { x: rAnalog.x * scale, y: rAnalog.y * scale, dt };
      anyInput = true;
    }
    const rStick = readStick(gp, 2, 3, Math.max(0.55, this.config.deadzone));
    const rDir = rStick.active && Math.abs(rStick.x) >= Math.abs(rStick.y) ? (rStick.x > 0 ? 1 : -1) : 0;
    if (rDir !== 0 && this._rightStickDir === 0) {
      events.cameraRotate = rDir;
      anyInput = true;
    }
    this._rightStickDir = rDir;

    events.anyInput = anyInput;
    if (anyInput) {
      this.onAnyInput(gp);
    }
    if (events.nav) {
      this.onNav(events.nav, gp);
    }
    if (events.aim) {
      this.onAim(events.aim, gp);
    }
    if (events.cameraOrbit) {
      this.onCameraOrbit(events.cameraOrbit.x, events.cameraOrbit.y, events.cameraOrbit.dt, gp);
    }
    if (events.cameraRotate !== 0) {
      this.onCameraRotate(events.cameraRotate, gp);
    }
    for (const btn of events.buttonsDown) {
      this.onButtonDown(btn, gp);
    }

    return events;
  }

  start() {
    if (this._running) return;
    this._running = true;
    const step = () => {
      if (!this._running) return;
      this._rafId = this._raf(step);
      this.poll(this._getGamepads(), this._now());
    };
    this._rafId = this._raf(step);
  }

  stop() {
    if (!this._running) return;
    this._running = false;
    if (this._rafId !== null) {
      this._caf(this._rafId);
      this._rafId = null;
    }
  }
}
