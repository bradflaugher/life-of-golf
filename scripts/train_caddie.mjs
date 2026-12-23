#!/usr/bin/env node
// Trains CaddieNet: a compact 32->64->32->2 on-device Policy+Value MLP
// on BFS-solved procedural Life of Golf holes and exports models/caddie_net.json.

import { writeFileSync, mkdirSync } from 'node:fs';
import {
  generateLevel,
  simulateShot,
  solveLevel,
  extractMoveFeatures,
  DIFFICULTY_PRESETS,
  createRng,
} from '../src/engine.js';

const PRESETS = Object.keys(DIFFICULTY_PRESETS);
const rng = createRng('caddie-net-v2-train');

// Each sample is one position: every playable move from it, labelled by the exact solver.
// { moves: [{ x: Float32Array(32), best: boolean, value: number }] }
console.log('Generating BFS-solved training dataset...');
const HOLES_PER_PRESET = 700;
const UNREACHABLE = 6; // strokes-to-cup label for a move that strands the ball
const samples = [];
let totalHoles = 0;

/** Label all moves from a position with the exact strokes left after them. */
function labelPosition(level, pos, hand) {
  const moves = [];
  hand.forEach((ci, i) => {
    const left = hand.filter((_, j) => j !== i);
    const cards = left.map((c) => level.cards[c]);
    for (let dir = 0; dir < 4; dir++) {
      const sim = simulateShot(level, pos, level.cards[ci], dir);
      const rest = sim.won ? [] : sim.stuckInSand ? null : solveLevel({ ...level, start: sim.endPos, cards });
      moves.push({
        x: extractMoveFeatures(level, pos, level.cards[ci], dir, sim, cards),
        strokes: rest ? rest.length : UNREACHABLE,
        won: sim.won,
        endPos: sim.endPos,
        left,
      });
    }
  });
  const fewest = Math.min(...moves.map((mv) => mv.strokes));
  if (fewest >= UNREACHABLE) return null; // already lost: nothing to learn from
  for (const mv of moves) {
    mv.best = mv.strokes === fewest;
    mv.value = mv.strokes / 6;
  }
  return moves;
}

for (const presetId of PRESETS) {
  for (let h = 0; h < HOLES_PER_PRESET; h++) {
    const level = generateLevel(`train-${presetId}-${h}`, presetId);
    totalHoles++;
    // Play each hole twice: once along the best line, once wandering off it (while the cup stays in
    // reach), so the network also learns the positions a real player gets into.
    for (const wander of [0, 0.6]) {
      let pos = level.start;
      let hand = level.cards.map((_, i) => i);
      while (hand.length > 0) {
        const moves = labelPosition(level, pos, hand);
        if (!moves) break;
        // The opening position is the same on both passes
        if (!(wander && hand.length === level.cards.length)) samples.push({ moves });
        const pool = moves.filter((mv) => (rng() < wander ? mv.strokes < UNREACHABLE : mv.best));
        const played = (pool.length ? pool : moves.filter((mv) => mv.best))[Math.floor(rng() * (pool.length || moves.filter((mv) => mv.best).length))];
        if (played.won) break;
        pos = played.endPos;
        hand = played.left;
      }
    }
  }
}

// Shuffle deterministically
for (let i = samples.length - 1; i > 0; i--) {
  const j = Math.floor(rng() * (i + 1));
  [samples[i], samples[j]] = [samples[j], samples[i]];
}

const split = Math.floor(samples.length * 0.9);
const trainSet = samples.slice(0, split);
const valSet = samples.slice(split);
const totalMoves = samples.reduce((n, s) => n + s.moves.length, 0);
console.log(`Collected ${totalMoves} moves in ${samples.length} positions from ${totalHoles} BFS-solved holes (train=${trainSet.length}, val=${valSet.length})`);

// MLP: 32 -> 64 (ReLU) -> 32 (ReLU) -> 2 (policyLogit, valuePred)
const IN = 32, H1 = 64, H2 = 32, OUT = 2;

function initMat(rows, cols, scale) {
  const arr = new Float32Array(rows * cols);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = (rng() * 2 - 1) * scale;
  }
  return arr;
}

const W1 = initMat(H1, IN, Math.sqrt(2 / IN));
const b1 = new Float32Array(H1);
const W2 = initMat(H2, H1, Math.sqrt(2 / H1));
const b2 = new Float32Array(H2);
const W3 = initMat(OUT, H2, Math.sqrt(1 / H2));
const b3 = new Float32Array(OUT);

// Adam state
const params = [W1, b1, W2, b2, W3, b3];
const m = params.map((p) => new Float32Array(p.length));
const v = params.map((p) => new Float32Array(p.length));
const grads = params.map((p) => new Float32Array(p.length));

const h1 = new Float32Array(H1);
const h2 = new Float32Array(H2);
const dh1 = new Float32Array(H1);
const dh2 = new Float32Array(H2);

function forward(x) {
  for (let i = 0; i < H1; i++) {
    let s = b1[i];
    const off = i * IN;
    for (let j = 0; j < IN; j++) s += W1[off + j] * x[j];
    h1[i] = s > 0 ? s : 0;
  }
  for (let i = 0; i < H2; i++) {
    let s = b2[i];
    const off = i * H1;
    for (let j = 0; j < H1; j++) s += W2[off + j] * h1[j];
    h2[i] = s > 0 ? s : 0;
  }
  let logit = b3[0];
  let val = b3[1];
  for (let j = 0; j < H2; j++) {
    logit += W3[j] * h2[j];
    val += W3[H2 + j] * h2[j];
  }
  return { logit, val };
}

/** Accumulate gradients for the activations left by the last forward(x). */
function backward(x, dLogit, dVal) {
  grads[5][0] += dLogit;
  grads[5][1] += dVal;
  for (let j = 0; j < H2; j++) {
    grads[4][j] += dLogit * h2[j];
    grads[4][H2 + j] += dVal * h2[j];
    dh2[j] = h2[j] > 0 ? dLogit * W3[j] + dVal * W3[H2 + j] : 0;
  }

  dh1.fill(0);
  for (let i = 0; i < H2; i++) {
    const g2 = dh2[i];
    if (g2 === 0) continue;
    grads[3][i] += g2;
    const off = i * H1;
    for (let j = 0; j < H1; j++) {
      grads[2][off + j] += g2 * h1[j];
      dh1[j] += g2 * W2[off + j];
    }
  }

  for (let i = 0; i < H1; i++) {
    const g1 = h1[i] > 0 ? dh1[i] : 0;
    if (g1 === 0) continue;
    grads[1][i] += g1;
    const off = i * IN;
    for (let j = 0; j < IN; j++) {
      grads[0][off + j] += g1 * x[j];
    }
  }
}

const EPOCHS = 16;
const BATCH = 24; // positions
const LR = 0.003;
let stepT = 0;

for (let epoch = 0; epoch < EPOCHS; epoch++) {
  let lossSum = 0;
  const lr = LR * (1 - epoch / EPOCHS); // linear decay to settle at the end
  for (let start = 0; start < trainSet.length; start += BATCH) {
    for (const g of grads) g.fill(0);
    const end = Math.min(trainSet.length, start + BATCH);
    const bs = end - start;

    for (let idx = start; idx < end; idx++) {
      // Policy: softmax over every move in the position, with the target shared by all the best moves.
      const { moves } = trainSet[idx];
      const logits = moves.map((mv) => forward(mv.x).logit);
      const top = Math.max(...logits);
      const exps = logits.map((z) => Math.exp(z - top));
      const sum = exps.reduce((acc, e) => acc + e, 0);
      const target = 1 / moves.filter((mv) => mv.best).length;

      moves.forEach((mv, mi) => {
        const p = exps[mi] / sum;
        if (mv.best) lossSum -= target * Math.log(Math.max(1e-7, p));
        const { val } = forward(mv.x);
        const dLogit = (p - (mv.best ? target : 0)) / bs;
        const dVal = (2.0 * (val - mv.value)) / (bs * moves.length);
        backward(mv.x, dLogit, dVal);
      });
    }

    // Adam update
    stepT++;
    const b1Pow = 1 - Math.pow(0.9, stepT);
    const b2Pow = 1 - Math.pow(0.999, stepT);
    for (let pi = 0; pi < params.length; pi++) {
      const p = params[pi];
      const g = grads[pi];
      const mp = m[pi];
      const vp = v[pi];
      for (let i = 0; i < p.length; i++) {
        const gi = g[i] + 1e-4 * p[i];
        mp[i] = 0.9 * mp[i] + 0.1 * gi;
        vp[i] = 0.999 * vp[i] + 0.001 * gi * gi;
        const mHat = mp[i] / b1Pow;
        const vHat = vp[i] / b2Pow;
        p[i] -= (lr * mHat) / (Math.sqrt(vHat) + 1e-8);
      }
    }
  }

  if ((epoch + 1) % 4 === 0 || epoch === EPOCHS - 1) {
    let correct = 0;
    for (const { moves } of valSet) {
      let pick = null;
      let best = -Infinity;
      for (const mv of moves) {
        const { logit } = forward(mv.x);
        if (logit > best) {
          best = logit;
          pick = mv;
        }
      }
      if (pick.best) correct++;
    }
    console.log(`Epoch ${epoch + 1}/${EPOCHS} · trainLoss=${(lossSum / trainSet.length).toFixed(4)} · top pick is a best move in ${((correct / valSet.length) * 100).toFixed(1)}% of held-out positions`);
  }
}

// Round weights to 4 decimal places for compact on-device bundle
const roundArr = (a) => Array.from(a, (v) => Math.round(v * 10000) / 10000);
const paramCount = params.reduce((acc, p) => acc + p.length, 0);

const modelJson = {
  name: 'CaddieNet-v2',
  architecture: [IN, H1, H2, OUT],
  parameters: paramCount,
  trainedOnHoles: totalHoles,
  trainedOnSamples: totalMoves,
  weights: {
    W1: roundArr(W1),
    b1: roundArr(b1),
    W2: roundArr(W2),
    b2: roundArr(b2),
    W3: roundArr(W3),
    b3: roundArr(b3),
  },
};

mkdirSync(new URL('../models', import.meta.url), { recursive: true });
const outPath = new URL('../models/caddie_net.json', import.meta.url);
writeFileSync(outPath, JSON.stringify(modelJson));
console.log(`Exported ${modelJson.name} (${paramCount} params) to ${outPath.pathname}`);
