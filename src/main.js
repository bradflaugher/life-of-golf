// Life of Golf — Main App Controller

import {
  CARD_KINDS,
  DIFFICULTY_PRESETS,
  DIRS,
  generateLevel,
  hashSeed,
  cardClimb,
  simulateShot,
  solveLevel,
  formatCardLabel,
  formatCardName,
} from './engine.js';
import { GolfRenderer3D } from './renderer3d.js';
import { CaddieNet } from './caddie.js';
import { sound } from './audio.js';
import { icon, hydrateIcons } from './icons.js';
import {
  BUTTONS,
  GamepadController,
  cycleUnusedCard,
  nextFocusIndex,
} from './gamepad.js';

const DAILY_RE = /^\d{4}-\d{2}-\d{2}$/;

const $ = (id) => document.getElementById(id);

const state = {
  holeNumber: 1,
  dailyMode: false,
  dailyDate: null, // YYYY-MM-DD of the daily course being played
  holeDone: false, // this hole has already been counted toward the streak
  doneKeys: new Set(), // identities of every completed hole, so replays and reloads never count twice
  difficultyId: 'classic',
  customConfig: null,
  level: null,
  ballPos: { x: 0, y: 0 },
  usedMask: 0,
  history: [], // { pos, usedMask, cardIndex, dir }
  selectedCard: null,
  animating: false,
  shotToken: 0,
  won: false,
  streak: 0,
  totalSolved: 0,
  theme: 'light',
  caddieEval: null,
  hintMove: null,
  aimDir: null,
  gamepadActive: false,
};

const caddie = new CaddieNet();
let renderer = null;
let gamepad = null;
let gpFocusedEl = null;
let toastTimer = null;
let dockHintTimer = null;

function wakeDockHint() {
  const el = $('dock-hint');
  if (!el) return;
  el.classList.remove('is-dimmed');
  clearTimeout(dockHintTimer);
  dockHintTimer = setTimeout(() => el.classList.add('is-dimmed'), 6000);
}

function setGamepadUiActive(active) {
  const changed = state.gamepadActive !== active;
  state.gamepadActive = active;
  document.body.classList.toggle('gamepad-active', active);
  if (changed) wakeDockHint();
}

function loadPrefs() {
  try {
    state.streak = parseInt(localStorage.getItem('life-of-golf:streak') || '0', 10) || 0;
    state.totalSolved = parseInt(localStorage.getItem('life-of-golf:solved') || '0', 10) || 0;
    state.holeNumber = parseInt(localStorage.getItem('life-of-golf:hole') || '1', 10) || 1;
    state.difficultyId = localStorage.getItem('life-of-golf:diff') || 'classic';
    const done = JSON.parse(localStorage.getItem('life-of-golf:done') || '[]');
    if (Array.isArray(done)) state.doneKeys = new Set(done.filter((k) => typeof k === 'string'));
    // 'light' = Ivory (the default), 'dark' = Evergreen.
    const savedTheme = localStorage.getItem('life-of-golf:palette');
    if (savedTheme === 'dark' || savedTheme === 'light') {
      state.theme = savedTheme;
    }
  } catch {}
}

function savePrefs() {
  try {
    localStorage.setItem('life-of-golf:streak', String(state.streak));
    localStorage.setItem('life-of-golf:solved', String(state.totalSolved));
    localStorage.setItem('life-of-golf:hole', String(state.holeNumber));
    localStorage.setItem('life-of-golf:diff', state.difficultyId);
    // one short hash per hole, never evicted: a hole must not become countable again later
    localStorage.setItem('life-of-golf:done', JSON.stringify([...state.doneKeys]));
    localStorage.setItem('life-of-golf:palette', state.theme);
  } catch {}
}

function showToast(msg, ms = 2200, tone = '') {
  const el = $('stage-toast');
  el.textContent = msg;
  el.className = `stage-toast show${tone ? ` ${tone}` : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function cardSvg(card) {
  if (card.kind === CARD_KINDS.ROLL) {
    return `<svg class="card-svg" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
      <line x1="6" y1="28" x2="36" y2="28" stroke-dasharray="3 4"/>
      <polyline points="30,22 38,28 30,34"/>
      <circle cx="9" cy="28" r="3.5" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (card.kind === CARD_KINDS.CHIP) {
    return `<svg class="card-svg" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 30 Q24 4 40 28" stroke-dasharray="3 4"/>
      <polyline points="35,23 41,29 33,30"/>
      <circle cx="7" cy="30" r="3.5" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (card.kind === CARD_KINDS.CHIP_ROLL) {
    return `<svg class="card-svg" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 30 Q16 7 26 28" stroke-dasharray="3 3"/>
      <line x1="26" y1="28" x2="41" y2="28"/>
      <polyline points="36,23 42,28 36,33"/>
      <circle cx="5" cy="30" r="3" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  if (card.kind === CARD_KINDS.BACKSPIN) {
    return `<svg class="card-svg" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M7 30 Q24 6 38 26" stroke-dasharray="3 3"/>
      <path d="M38 26 Q32 34 24 31"/>
      <polyline points="28,27 23,31 28,35"/>
      <circle cx="7" cy="30" r="3" fill="currentColor" stroke="none"/>
    </svg>`;
  }
  // SUPER_LOB
  return `<svg class="card-svg" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 34 Q22 -2 40 16" stroke-dasharray="3 3"/>
    <polyline points="34,12 41,16 37,22"/>
    <circle cx="7" cy="34" r="3.5" fill="currentColor" stroke="none"/>
  </svg>`;
}

function buzz(pattern) {
  if (sound.muted) return;
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {}
}

function cardLabelHtml(card) {
  // U+FE0E keeps the arrows as text glyphs instead of emoji on phones.
  return formatCardLabel(card).replace(/([↩↑])/, '<small>$1\uFE0E</small>');
}

function setText(id, text, bump = false) {
  const el = $(id);
  if (el.textContent === text) return;
  el.textContent = text;
  if (bump) {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function activeConfig() {
  // The daily course is always Classic, so everyone plays the same hole.
  if (state.dailyMode) return DIFFICULTY_PRESETS.classic;
  if (state.difficultyId === 'custom' && state.customConfig) {
    return state.customConfig;
  }
  return DIFFICULTY_PRESETS[state.difficultyId] || DIFFICULTY_PRESETS.classic;
}

/**
 * A hole's identity: a hash of what was actually generated (layout, tee, cup and hand), so the same
 * hole is recognised however it was reached and two different custom courses never share one.
 */
function holeKey(level) {
  const layout = level.grid.map((row) => row.map((c) => `${c.terrain}${c.elev}`).join(',')).join(';');
  const body = `${level.seed}|${layout}|${level.start.x},${level.start.y}|${level.cup.x},${level.cup.y}|${JSON.stringify(level.cards)}`;
  // two independent 32-bit hashes, so an accidental collision is not a practical concern
  return `${hashSeed(body).toString(36)}-${hashSeed(`${body}#`).toString(36)}`;
}

function startHole(seedOverride = null) {
  disarmSkipHole();
  state.shotToken += 1;
  if (renderer) renderer.cancelAnimation();
  state.animating = false;
  state.won = false;
  state.usedMask = 0;
  state.history = [];
  state.selectedCard = null;
  state.hintMove = null;
  state.aimDir = null;
  setHoleOver(false);
  $('modal-win').classList.add('hidden');
  const prevKey = state.level ? holeKey(state.level) : null;
  const prevDone = state.holeDone;

  const cfg = activeConfig();
  if (state.dailyMode && !state.dailyDate) state.dailyDate = todayISO();
  const seed = seedOverride || (state.dailyMode ? `daily-${state.dailyDate}` : `hole-${state.holeNumber}-${cfg.id || 'custom'}`);
  state.level = generateLevel(seed, cfg);
  state.ballPos = { ...state.level.start };

  // Walking away from an unsolved hole breaks the streak, whichever button did it (skip, daily, a new
  // course). Reloading the very same hole is not walking away, and a hole already sunk never counts again.
  const key = holeKey(state.level);
  if (prevKey && prevKey !== key && !prevDone && state.streak > 0) {
    state.streak = 0;
    savePrefs();
    showToast('Hole left unfinished · streak reset', 2400);
  }
  state.holeDone = state.doneKeys.has(key);
  delete $('card-hand').dataset.handKey; // always deal a fresh hand for a new hole

  renderer.loadLevel(state.level, state.ballPos);
  evaluateCaddie();
  renderHUD();
  renderHand();

  // Auto-select first card for zero-friction play on mobile & desktop!
  if (state.level.cards.length > 0) {
    selectCard(0, true);
  }
}

function renderHUD() {
  const lvl = state.level;
  if (!lvl) return;
  if (state.dailyMode) {
    const [, month, day] = (state.dailyDate || todayISO()).split('-');
    $('hud-hole-k').textContent = 'Daily';
    setText('hud-hole', `${Number(day)} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month) - 1] || ''}`);
  } else {
    $('hud-hole-k').textContent = 'Hole';
    setText('hud-hole', String(state.holeNumber));
  }
  $('hud-hole').classList.toggle('date', state.dailyMode);
  setText('hud-par', String(lvl.par));
  const strokes = state.history.length;
  setText('hud-strokes', String(strokes), true);
  $('hud-strokes').classList.toggle('over', strokes > lvl.par);
  setText('hud-streak', String(state.streak), true);
  $('hud-streak').classList.toggle('zero', state.streak === 0);
  $('lbl-diff').textContent = activeConfig().label || 'Custom';
  $('btn-undo').disabled = state.history.length === 0 || state.animating;
}

function renderHand() {
  const container = $('card-hand');
  const lvl = state.level;
  if (!lvl) {
    container.innerHTML = '';
    return;
  }

  // Build the hand once per hole (with a deal-in), then patch classes so CSS transitions can run.
  const handKey = `${lvl.seed}|${JSON.stringify(lvl.cards)}`;
  if (container.dataset.handKey !== handKey) {
    container.dataset.handKey = handKey;
    container.innerHTML = '';
    container.style.setProperty('--n', String(lvl.cards.length));
    lvl.cards.forEach((card, idx) => {
      const btn = document.createElement('button');
      btn.className = `golf-card kind-${card.kind} deal`;
      btn.style.setProperty('--i', String(idx));
      btn.setAttribute('role', 'option');
      btn.dataset.cardIndex = String(idx);
      btn.setAttribute('aria-label', `${formatCardName(card)} ${formatCardLabel(card)}`);
      btn.innerHTML = `
        <span class="card-kind">${formatCardName(card)}</span>
        ${cardSvg(card)}
        <span class="card-val">${cardLabelHtml(card)}</span>
      `;
      btn.addEventListener('click', () => {
        if (state.animating || state.won || (state.usedMask & (1 << idx))) return;
        selectCard(idx);
      });
      btn.addEventListener('animationend', () => btn.classList.remove('deal'), { once: true });
      container.appendChild(btn);
    });
  }

  const aiTopCard = state.caddieEval?.best?.cardIndex ?? -1;
  const caddieOpen = !$('drawer-caddie').classList.contains('hidden');

  lvl.cards.forEach((card, idx) => {
    const btn = container.children[idx];
    const used = Boolean(state.usedMask & (1 << idx));
    const selected = state.selectedCard === idx && !used;
    const isAiPick = Boolean(!used && state.hintMove && state.hintMove.cardIndex === idx);

    btn.classList.toggle('selected', selected);
    btn.classList.toggle('used', used);
    btn.classList.toggle('ai-pick', isAiPick);
    btn.disabled = used || state.animating || state.won;
    btn.setAttribute('aria-selected', String(selected));

    const badgeText = isAiPick ? state.hintMove.source : (!used && idx === aiTopCard && caddieOpen) ? 'Guess' : '';
    let badge = btn.querySelector('.card-badge-ai');
    if (badgeText) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'card-badge-ai';
        btn.appendChild(badge);
      }
      badge.textContent = badgeText;
    } else if (badge) {
      badge.remove();
    }
  });

  // Show the diagonal pad when a card is selected
  $('mobile-dir-pad').classList.toggle('hidden', state.selectedCard === null || state.won);
}

function selectCard(idx, silent = false) {
  if (state.usedMask & (1 << idx)) return;
  state.selectedCard = idx;
  if (!silent) sound.cardSelect();
  const card = state.level.cards[idx];
  const recDir = state.hintMove && state.hintMove.cardIndex === idx ? state.hintMove.dir : null;
  renderer.showDirections(card, recDir);
  if (state.gamepadActive) {
    state.aimDir = recDir !== null ? recDir : (state.aimDir !== null ? state.aimDir : defaultAimDir());
    renderer.setAimDirection(state.aimDir);
  }
  renderHand();
  if (state.gamepadActive && !activeOverlay()) {
    syncGameplayFocus();
  }
  if (!silent) {
    showToast(`${formatCardName(card)} ${formatCardLabel(card)} · swipe or tap an arrow`, 1800);
  }
}

async function playDirection(dirId) {
  if (state.animating || state.won || state.selectedCard === null) return;
  const ci = state.selectedCard;
  if (state.usedMask & (1 << ci)) return;

  const card = state.level.cards[ci];
  const sim = simulateShot(state.level, state.ballPos, card, dirId);

  // A putt can't leave a bunker. Don't burn the card on a shot that goes nowhere.
  if (sim.stuckInSand) {
    sound.sand();
    buzz(18);
    showToast('Bunkered · only a chip, pitch, spin or lob gets out', 2600, 'warn');
    return;
  }

  // Push undo snapshot
  state.history.push({
    pos: { ...state.ballPos },
    usedMask: state.usedMask,
    cardIndex: ci,
    dir: dirId,
  });

  const token = ++state.shotToken;
  state.animating = true;
  state.usedMask |= 1 << ci;
  state.selectedCard = null;
  state.hintMove = null;
  state.aimDir = null;
  renderHUD();
  renderHand();

  if (card.kind === CARD_KINDS.ROLL) sound.putt();
  else sound.chip();
  buzz(12);

  await renderer.animateShot(sim, (ev) => {
    if (token !== state.shotToken) return;
    if (ev === 'bounce' || ev === 'water' || ev === 'sink') buzz(ev === 'bounce' ? 18 : [30, 40, 60]);
    if (ev === 'bounce') sound.bounce();
    else if (ev === 'sand') sound.sand();
    else if (ev === 'water') sound.water();
    else if (ev === 'ice') sound.ice();
    else if (ev === 'spring') sound.spring();
    else if (ev === 'portal') sound.portal();
    else if (ev === 'sink') sound.sink();
  });

  if (token !== state.shotToken) return;

  state.ballPos = { ...sim.endPos };
  state.animating = false;

  if (sim.hazard === 'water') {
    showToast('In the water · ball returned', 2400, 'warn');
  } else if (sim.hazard === 'void') {
    showToast('Off the edge · ball returned', 2400, 'warn');
  } else {
    // Say why a flight was turned back, so the height rule explains itself.
    const hit = sim.path.find((seg) => seg.type === 'impact');
    if (hit) {
      const reach = hit.launch === 'arc' ? cardClimb(card) : 1;
      const what = hit.launch === 'arc' ? `a ${formatCardName(card).toLowerCase()}` : 'a toadstool';
      showToast(
        hit.impact === 'cliff' ? `Too tall · ${what} clears ${reach === 1 ? 'one level' : 'two levels'}` : 'Into the hedge · ball bounced back',
        2600,
        'warn'
      );
    }
  }

  if (sim.won) {
    handleWin();
    return;
  }

  evaluateCaddie();
  renderHUD();

  // Auto-select next available card
  const nextCard = state.level.cards.findIndex((_, i) => !(state.usedMask & (1 << i)));
  if (nextCard !== -1) {
    selectCard(nextCard, true);
  } else {
    renderHand();
  }

  // Only call the hole over when it is: with cards left, a dead end is the player's to find out.
  const over = nextCard === -1;
  setHoleOver(over);
  if (over) showToast('Out of cards · undo or reset to try another line', 3400, 'warn');
}

/** Shortest solution from the current ball position with the unused cards, or null. */
function remainingSolution() {
  const cards = [];
  const origIdx = [];
  state.level.cards.forEach((c, i) => {
    if (!(state.usedMask & (1 << i))) {
      cards.push(c);
      origIdx.push(i);
    }
  });
  if (cards.length === 0) return null;
  const sol = solveLevel({ ...state.level, start: { ...state.ballPos }, cards });
  return sol && sol.length > 0 ? sol.map((m) => ({ cardIndex: origIdx[m.cardIndex], dir: m.dir })) : null;
}

/** Draw the eye to Undo once every card is spent. Never earlier: that would give away a dead end. */
function setHoleOver(over) {
  $('btn-undo').classList.toggle('attn', over);
}

let skipConfirmTimer = null;

function setSkipHoleLabel(text) {
  const btn = $('btn-new-hole');
  if (!btn) return;
  const textNode = [...btn.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
  if (textNode) textNode.textContent = text;
}

function disarmSkipHole() {
  if (!skipConfirmTimer) return;
  clearTimeout(skipConfirmTimer);
  skipConfirmTimer = null;
  const btn = $('btn-new-hole');
  if (btn) btn.classList.remove('confirming');
  setSkipHoleLabel('Skip');
}

/** Move on to the next hole. startHole breaks the streak if this one was left unsolved. */
function advanceHole(force = false) {
  if (state.animating) return;
  const unsolved = !state.won && !state.holeDone;
  if (!force && unsolved && !skipConfirmTimer) {
    const btn = $('btn-new-hole');
    if (btn) btn.classList.add('confirming');
    setSkipHoleLabel('Skip?');
    showToast('Tap Skip again to move to the next hole', 4000);
    skipConfirmTimer = setTimeout(disarmSkipHole, 4000);
    return;
  }
  disarmSkipHole();
  state.dailyMode = false;
  state.dailyDate = null;
  state.holeNumber += 1;
  savePrefs();
  startHole();
}

function handleWin() {
  state.won = true;
  // A hole counts once, however many times it is replayed or undone.
  if (!state.holeDone) {
    state.holeDone = true;
    state.doneKeys.add(holeKey(state.level));
    state.streak += 1;
    state.totalSolved += 1;
  }
  setHoleOver(false);
  savePrefs();
  renderHUD();
  renderHand();

  const strokes = state.history.length;
  const par = state.level.par;
  const diff = strokes - par;
  let title = 'Par';
  let result = 'par';
  if (strokes === 1) {
    title = 'Hole in One';
    result = 'ace';
  } else if (diff <= -2) {
    title = 'Eagle';
    result = 'eagle';
  } else if (diff === -1) {
    title = 'Birdie';
    result = 'birdie';
  } else if (diff > 0) {
    title = 'Sunk';
    result = 'over';
  }

  document.querySelector('#modal-win .modal-card').dataset.result = result;
  $('win-emoji').textContent = strokes === 1 ? 'Ace' : diff === 0 ? 'E' : diff > 0 ? `+${diff}` : `−${-diff}`;
  $('win-emoji').classList.toggle('long', strokes === 1);
  $('win-title').textContent = title;
  $('win-detail').textContent = `${strokes} ${strokes === 1 ? 'stroke' : 'strokes'} on a par ${par}`;
  const badges = $('win-badges');
  badges.innerHTML = '';
  [
    [`Streak ${state.streak}`, 'pill pill-accent'],
    [`${state.level.width}×${state.level.height}`, 'pill'],
    [`Seed ${state.level.seed}`, 'pill'],
  ].forEach(([text, cls]) => {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = text;
    badges.appendChild(el);
  });
  // Let the ball drop and the confetti fly before the card slides in.
  setTimeout(() => {
    if (state.won) {
      $('modal-win').classList.remove('hidden');
      if (state.gamepadActive) syncOverlayFocus(true);
    }
  }, 520);
}

function undoShot() {
  disarmSkipHole();
  if (state.animating || state.history.length === 0) return;
  const prev = state.history.pop();
  state.won = false;
  $('modal-win').classList.add('hidden');
  state.ballPos = { ...prev.pos };
  state.usedMask = prev.usedMask;
  state.hintMove = null;
  state.aimDir = null;
  const tile = state.level.grid[state.ballPos.y][state.ballPos.x];
  renderer.placeBallImmediate(state.ballPos.x, state.ballPos.y, tile.elev);
  sound.undo();
  setHoleOver(false); // the undone card is back in hand
  evaluateCaddie();
  renderHUD();
  selectCard(prev.cardIndex, true);
}

function resetHole() {
  disarmSkipHole();
  if (!state.level) return;
  state.shotToken += 1;
  if (renderer) renderer.cancelAnimation();
  state.animating = false;
  state.won = false;
  $('modal-win').classList.add('hidden');
  state.ballPos = { ...state.level.start };
  state.usedMask = 0;
  state.history = [];
  state.hintMove = null;
  state.aimDir = null;
  const tile = state.level.grid[state.ballPos.y][state.ballPos.x];
  renderer.placeBallImmediate(state.ballPos.x, state.ballPos.y, tile.elev);
  sound.undo();
  setHoleOver(false);
  evaluateCaddie();
  renderHUD();
  if (state.level.cards.length > 0) selectCard(0, true);
  else renderHand();
}

function evaluateCaddie() {
  if (!caddie.loaded || !state.level || state.won) return;
  const res = caddie.evaluateBoard(state.level, state.ballPos, state.usedMask);
  state.caddieEval = res;

  if (!res) {
    $('caddie-val').textContent = '—';
    $('caddie-ms').textContent = '—';
    $('caddie-moves').innerHTML = '<p class="ai-subtitle">No unused cards left.</p>';
    return;
  }

  $('caddie-meta').textContent = `${caddie.meta.name} · ${caddie.meta.parameters.toLocaleString()} params · ${caddie.dims.join('→')} MLP running 100% locally in your browser (zero server calls).`;
  $('caddie-val').textContent = `${res.predictedStrokesLeft.toFixed(1)}`;
  $('caddie-ms').textContent = `${res.elapsedMs.toFixed(2)} ms`;

  const movesEl = $('caddie-moves');
  movesEl.innerHTML = '';
  res.ranked.slice(0, 5).forEach((m, rank) => {
    const pct = (m.prob * 100).toFixed(1);
    const row = document.createElement('div');
    row.className = 'caddie-row';
    row.innerHTML = `
      <div class="caddie-row-top" title="Logit ${m.logit.toFixed(2)}">
        <span>#${rank + 1} ${m.cardLabel} → ${m.dirName}${m.won ? ' ⛳' : ''}</span>
        <span>${pct}%</span>
      </div>
      <div class="caddie-bar-bg">
        <div class="caddie-bar-fill" style="width:${Math.max(4, Math.min(100, m.prob * 100))}%"></div>
      </div>
    `;
    row.addEventListener('click', () => showCaddieGuess(m));
    movesEl.appendChild(row);
  });

  // Render 32 hidden ReLU unit activations for top pick
  const actEl = $('caddie-activations');
  actEl.innerHTML = '';
  const acts = res.best.activations;
  let maxA = 0.001;
  for (let i = 0; i < acts.length; i++) if (acts[i] > maxA) maxA = acts[i];
  for (let i = 0; i < acts.length; i++) {
    const bar = document.createElement('div');
    bar.className = 'act-bar';
    bar.style.height = `${Math.max(6, Math.round((acts[i] / maxA) * 100))}%`;
    bar.title = `H2[${i}] = ${acts[i].toFixed(3)}`;
    actEl.appendChild(bar);
  }
}

/** Name a move for a toast, such as "Chip 2". */
function moveLabel({ cardIndex }) {
  const card = state.level.cards[cardIndex];
  return `${formatCardName(card)} ${formatCardLabel(card)}`;
}

/** Point the gold arrow along a move, and badge its card with who suggested it. */
function showSuggestion(move, source, message) {
  state.hintMove = { cardIndex: move.cardIndex, dir: move.dir, source };
  $('drawer-caddie').classList.add('hidden');
  selectCard(move.cardIndex);
  showToast(message, 3200, 'gold');
}

function showCaddieGuess(move) {
  if (!move || state.animating || state.won) return;
  showSuggestion(move, 'Guess', `Caddie’s guess: ${moveLabel(move)} · it could be wrong`);
}

function applyTheme(t) {
  state.theme = t;
  document.documentElement.setAttribute('data-theme', t);
  $('btn-theme').innerHTML = icon(t === 'dark' ? 'moon' : 'sun');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0c241b' : '#f3eee3');
  if (renderer) renderer.applyTheme(t);
  savePrefs();
}

function buildPresetGrid() {
  const grid = $('preset-grid');
  grid.innerHTML = '';
  Object.values(DIFFICULTY_PRESETS).forEach((p) => {
    const btn = document.createElement('button');
    btn.className = `preset-btn${state.difficultyId === p.id ? ' active' : ''}`;
    btn.innerHTML = `<strong>${p.label}</strong><span>${p.subtitle}</span>`;
    btn.addEventListener('click', () => {
      state.difficultyId = p.id;
      state.dailyMode = false;
      state.dailyDate = null;
      state.customConfig = null;
      syncCustomControlsFromPreset(p);
      savePrefs();
      buildPresetGrid();
      $('drawer-difficulty').classList.add('hidden');
      startHole();
      showToast(`${p.label} course`, 1800, 'gold');
    });
    grid.appendChild(btn);
  });
}

function syncCustomControlsFromPreset(p) {
  $('opt-size').value = p.size;
  $('val-size').textContent = `${p.size}×${p.size}`;
  $('opt-elev').value = p.maxElev;
  $('val-elev').textContent = String(p.maxElev);
  // "Longest Par" shows the course's par limit, not its hand size
  const longest = Math.min(6, Math.max(3, p.maxPar ?? p.cardCount));
  $('opt-cards').value = longest;
  $('val-cards').textContent = String(longest);
  document.querySelectorAll('#mechanic-toggles input[data-mech]').forEach((cb) => {
    cb.checked = Boolean(p.mechanics[cb.dataset.mech]);
  });
}

function bindUI() {
  window.addEventListener('resize', updateInsets);
  window.addEventListener('orientationchange', updateInsets);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(updateInsets);
    ro.observe($('top-bar'));
    ro.observe($('bottom-dock'));
  }
  $('scrim').addEventListener('click', closeDrawers);

  $('btn-undo').addEventListener('click', undoShot);
  $('btn-reset').addEventListener('click', resetHole);
  $('btn-new-hole').addEventListener('click', () => advanceHole(false));

  $('btn-daily').addEventListener('click', () => {
    state.dailyMode = true;
    state.dailyDate = todayISO();
    startHole();
    showToast("Today's daily course", 2200, 'gold');
  });

  $('btn-difficulty').addEventListener('click', () => {
    $('drawer-caddie').classList.add('hidden');
    $('drawer-difficulty').classList.toggle('hidden');
  });

  $('btn-caddie').addEventListener('click', () => {
    $('drawer-difficulty').classList.add('hidden');
    $('drawer-caddie').classList.toggle('hidden');
    evaluateCaddie();
    renderHand();
  });

  $('btn-rotate').addEventListener('click', () => {
    renderer.rotateCamera(1);
    sound.cardSelect();
  });

  $('btn-theme').addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    showToast(state.theme === 'dark' ? 'Evergreen' : 'Ivory', 1400);
  });

  const syncMute = () => {
    $('btn-mute').innerHTML = icon(sound.muted ? 'mute' : 'sound');
  };
  $('btn-mute').addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    syncMute();
    if (!sound.muted) sound.cardSelect();
  });
  syncMute();

  const canFullscreen = () => {
    if (isFullscreen()) return true;
    const alreadyNativeFs =
      window.matchMedia?.('(display-mode: fullscreen)').matches ||
      window.navigator?.standalone === true;
    if (alreadyNativeFs) return false;
    const el = document.documentElement;
    if (!el.requestFullscreen && !el.webkitRequestFullscreen) return false;
    if (typeof document.fullscreenEnabled === 'boolean') return document.fullscreenEnabled;
    if (typeof document.webkitFullscreenEnabled === 'boolean') return document.webkitFullscreenEnabled;
    return true;
  };
  const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const syncFullscreen = () => {
    const btn = $('btn-fullscreen');
    if (!btn) return;
    const supported = canFullscreen();
    btn.classList.toggle('hidden', !supported);
    if (!supported) return;
    const active = isFullscreen();
    btn.innerHTML = icon(active ? 'fullscreenExit' : 'fullscreen');
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    btn.title = active ? 'Exit Fullscreen (F)' : 'Toggle Fullscreen (F)';
  };
  const toggleFullscreen = () => {
    if (!canFullscreen()) return;
    try {
      if (isFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        Promise.resolve(exit?.call(document)).catch(() => {});
      } else {
        const el = document.documentElement;
        if (el.requestFullscreen) {
          Promise.resolve(el.requestFullscreen({ navigationUI: 'hide' }))
            .catch(() => el.requestFullscreen())
            .catch(() => {});
        } else if (el.webkitRequestFullscreen) {
          Promise.resolve(el.webkitRequestFullscreen()).catch(() => {});
        }
      }
    } catch {
      // browser declined fullscreen
    }
  };
  $('btn-fullscreen')?.addEventListener('click', toggleFullscreen);
  const onFsChange = () => {
    syncFullscreen();
    updateInsets();
    setTimeout(updateInsets, 150);
  };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  syncFullscreen();

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $(btn.dataset.close).classList.add('hidden');
      renderHand();
      if (state.gamepadActive && !activeOverlay()) {
        syncGameplayFocus();
      }
    });
  });

  // Custom sliders
  $('opt-size').addEventListener('input', (e) => ($('val-size').textContent = `${e.target.value}×${e.target.value}`));
  $('opt-elev').addEventListener('input', (e) => ($('val-elev').textContent = e.target.value));
  $('opt-cards').addEventListener('input', (e) => ($('val-cards').textContent = e.target.value));

  $('btn-apply-custom').addEventListener('click', () => {
    const mechanics = {};
    document.querySelectorAll('#mechanic-toggles input[data-mech]').forEach((cb) => {
      mechanics[cb.dataset.mech] = cb.checked;
    });
    const size = parseInt($('opt-size').value, 10);
    const maxElev = parseInt($('opt-elev').value, 10);
    const maxPar = parseInt($('opt-cards').value, 10);
    const cardCount = Math.min(6, maxPar + 1); // room for one decoy card
    state.difficultyId = 'custom';
    state.dailyMode = false;
    state.dailyDate = null;
    state.customConfig = {
      id: 'custom',
      label: 'Custom',
      size,
      maxElev,
      cardCount,
      minPar: Math.min(3, Math.max(2, maxPar - 1)),
      maxPar,
      decoyCards: 1,
      mechanics,
    };
    const customSeed = $('opt-seed').value.trim();
    savePrefs();
    buildPresetGrid();
    $('drawer-difficulty').classList.add('hidden');
    startHole(customSeed || `custom-${Date.now().toString(36)}`);
    showToast(`Custom ${size}×${size} course`);
  });

  // Caddie AI buttons
  $('btn-caddie-play').addEventListener('click', () => {
    if (!state.caddieEval?.best || state.animating || state.won) return;
    const best = state.caddieEval.best;
    state.selectedCard = best.cardIndex;
    $('drawer-caddie').classList.add('hidden');
    playDirection(best.dir);
  });

  $('btn-caddie-show').addEventListener('click', () => showCaddieGuess(state.caddieEval?.best));

  $('btn-caddie-hint').addEventListener('click', () => {
    if (!state.level || state.animating || state.won) return;
    const sol = remainingSolution();
    if (!sol) {
      showToast('Exact hint: no way to the cup from here · undo or reset', 3200, 'warn');
      return;
    }
    const left = sol.length === 1 ? 'this one goes in' : `cup in ${sol.length} shots`;
    showSuggestion(sol[0], 'Exact', `Exact hint: ${moveLabel(sol[0])} · ${left}`);
  });

  // Diagonal pad: each button's screen vector maps onto the nearest isometric axis
  document.querySelectorAll('#mobile-dir-pad .dir-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dx = parseFloat(btn.dataset.sx);
      const dy = parseFloat(btn.dataset.sy);
      playDirection(renderer.screenVectorToDir(dx, dy));
    });
  });

  // Victory modal buttons
  $('btn-win-next').addEventListener('click', () => advanceHole(true));

  $('btn-replay-hole').addEventListener('click', resetHole);

  $('btn-share').addEventListener('click', async () => {
    const strokes = state.history.length;
    const par = state.level.par;
    const url = state.dailyMode
      ? `${location.origin}${location.pathname}?daily=${state.dailyDate}`
      : `${location.origin}${location.pathname}?seed=${encodeURIComponent(state.level.seed)}&diff=${encodeURIComponent(state.difficultyId)}`;
    const text = `⛳ Life of Golf · ${state.dailyMode ? `Daily ${state.dailyDate}` : `Hole #${state.holeNumber}`}\nSunk in ${strokes} (Par ${par}) · 🔥 Streak ${state.streak}\n${url}`;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(text);
      showToast('Scorecard copied', 2000, 'gold');
    } catch {
      $('btn-share').focus();
      showToast('Press Enter or tap Share to copy scorecard', 3200, 'warn');
    }
  });

  // Keyboard controls
  wakeDockHint();

  window.addEventListener('keydown', (e) => {
    if (state.gamepadActive) {
      setGamepadUiActive(false);
      state.aimDir = null;
      clearGpFocus();
      if (renderer) renderer.setAimDirection(null);
    }
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key >= '1' && e.key <= '9') {
      const idx = parseInt(e.key, 10) - 1;
      if (state.level && idx < state.level.cards.length) selectCard(idx);
    } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      playDirection(renderer.screenVectorToDir(1, -1));
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      playDirection(renderer.screenVectorToDir(1, 1));
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      playDirection(renderer.screenVectorToDir(-1, 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      playDirection(renderer.screenVectorToDir(-1, -1));
    } else if (e.key === 'z' || e.key === 'Z') {
      undoShot();
    } else if (e.key === 'r' || e.key === 'R') {
      resetHole();
    } else if (e.key === 'n' || e.key === 'N') {
      advanceHole(false);
    } else if (e.key === 'q' || e.key === 'Q') {
      renderer.rotateCamera(-1);
    } else if (e.key === 'e' || e.key === 'E') {
      renderer.rotateCamera(1);
    } else if (e.key === 'h' || e.key === 'H') {
      $('btn-caddie').click();
    } else if (e.key === 'm' || e.key === 'M') {
      $('btn-mute').click();
    } else if (e.key === 'f' || e.key === 'F') {
      toggleFullscreen();
    } else if (e.key === 'Escape') {
      closeDrawers();
    }
  });
}

function closeDrawers() {
  $('drawer-difficulty').classList.add('hidden');
  $('drawer-caddie').classList.add('hidden');
  renderHand();
  if (state.gamepadActive && !activeOverlay()) {
    syncGameplayFocus();
  }
}

function clearGpFocus() {
  document.querySelectorAll('.gp-focus').forEach((el) => el.classList.remove('gp-focus'));
  gpFocusedEl = null;
}

function setGpFocus(el) {
  clearGpFocus();
  if (!el) return;
  gpFocusedEl = el;
  el.classList.add('gp-focus');
  if (el.closest('.drawer-body') && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function activeOverlay() {
  if (!$('modal-win').classList.contains('hidden')) return 'modal';
  if (!$('drawer-difficulty').classList.contains('hidden')) return 'difficulty';
  if (!$('drawer-caddie').classList.contains('hidden')) return 'caddie';
  return null;
}

function getOverlayFocusables(overlay) {
  if (overlay === 'modal') {
    return [$('btn-win-next'), $('btn-share'), $('btn-replay-hole')].filter(Boolean);
  }
  if (overlay === 'difficulty') {
    return [
      ...document.querySelectorAll('#drawer-difficulty .preset-btn'),
      ...document.querySelectorAll('#drawer-difficulty input[type="range"]'),
      ...document.querySelectorAll('#drawer-difficulty .chip-toggle'),
      $('btn-apply-custom'),
      document.querySelector('#drawer-difficulty .close-btn'),
    ].filter(Boolean);
  }
  if (overlay === 'caddie') {
    return [
      $('btn-caddie-show'),
      $('btn-caddie-play'),
      $('btn-caddie-hint'),
      ...document.querySelectorAll('#drawer-caddie .caddie-row'),
      document.querySelector('#drawer-caddie summary'),
      document.querySelector('#drawer-caddie .close-btn'),
    ].filter(Boolean);
  }
  return [];
}

function syncOverlayFocus(reset = false) {
  const overlay = activeOverlay();
  if (!overlay) return;
  const items = getOverlayFocusables(overlay);
  if (items.length === 0) {
    clearGpFocus();
    return;
  }
  if (!reset && gpFocusedEl && items.includes(gpFocusedEl)) {
    gpFocusedEl.classList.add('gp-focus');
    return;
  }
  setGpFocus(items[0]);
}

function defaultAimDir() {
  if (!state.level || state.selectedCard === null) return 0;
  if (state.hintMove && state.hintMove.cardIndex === state.selectedCard) {
    return state.hintMove.dir;
  }
  const card = state.level.cards[state.selectedCard];
  if (!card) return 0;
  for (const d of DIRS) {
    const sim = simulateShot(state.level, state.ballPos, card, d.id);
    const moved = sim.endPos.x !== state.ballPos.x || sim.endPos.y !== state.ballPos.y;
    if (!sim.hazard && !sim.stuckInSand && (moved || sim.won)) return d.id;
  }
  return 0;
}

function syncGameplayFocus() {
  clearGpFocus();
  if (!state.gamepadActive || activeOverlay() || state.won) {
    if (renderer) renderer.setAimDirection(null);
    return;
  }
  if (state.selectedCard !== null) {
    const cardBtn = $('card-hand').children[state.selectedCard];
    if (cardBtn && !cardBtn.classList.contains('used')) {
      cardBtn.classList.add('gp-focus');
      gpFocusedEl = cardBtn;
    }
    if (state.aimDir === null) state.aimDir = defaultAimDir();
    if (renderer) renderer.setAimDirection(state.aimDir);
    document.querySelectorAll('#mobile-dir-pad .dir-btn').forEach((btn) => {
      const dx = parseFloat(btn.dataset.sx);
      const dy = parseFloat(btn.dataset.sy);
      const dirId = renderer ? renderer.screenVectorToDir(dx, dy, true) : null;
      btn.classList.toggle('gp-focus', dirId === state.aimDir);
    });
  }
}

function setAimDir(dirId, silent = false) {
  if (dirId === state.aimDir) return;
  state.aimDir = dirId;
  if (!silent) sound.cardSelect();
  syncGameplayFocus();
}

function initGamepad() {
  let audioUnlockHintShown = false;

  // Unlock Web Audio only on real trusted user activation events (pointerdown / keydown).
  const unlockAudioFromGesture = () => {
    if (!sound.muted && (!sound.ctx || sound.ctx.state !== 'running')) {
      sound.ensure();
    }
    if (sound.ctx && sound.ctx.state === 'running') {
      audioUnlockHintShown = true;
    }
  };
  window.addEventListener('pointerdown', unlockAudioFromGesture, { passive: true });
  window.addEventListener('keydown', unlockAudioFromGesture);

  // Clear controller focus highlights when the player switches back to mouse or touch.
  window.addEventListener(
    'pointerdown',
    () => {
      if (!state.gamepadActive) return;
      setGamepadUiActive(false);
      state.aimDir = null;
      clearGpFocus();
      if (renderer) renderer.setAimDirection(null);
    },
    { passive: true }
  );

  gamepad = new GamepadController({
    onAnyInput: () => {
      if (!sound.muted && (!sound.ctx || sound.ctx.state !== 'running') && !audioUnlockHintShown) {
        audioUnlockHintShown = true;
        showToast('Tap or press a key for sound', 2600);
      }
      if (!state.gamepadActive) {
        setGamepadUiActive(true);
        if (activeOverlay()) syncOverlayFocus(true);
        else syncGameplayFocus();
      }
    },
    onConnectionChange: (connected) => {
      if (connected) {
        setGamepadUiActive(true);
        showToast('Controller connected', 1800, 'gold');
        if (activeOverlay()) syncOverlayFocus(true);
        else syncGameplayFocus();
      } else {
        setGamepadUiActive(false);
        state.aimDir = null;
        clearGpFocus();
        if (renderer) renderer.setAimDirection(null);
      }
    },
    onAim: ({ dx, dy }) => {
      if (activeOverlay() || state.animating || state.won || state.selectedCard === null || !renderer) return;
      const dirId = renderer.screenVectorToDir(dx, dy, true);
      setAimDir(dirId, false);
    },
    onNav: (cardinal) => {
      const overlay = activeOverlay();
      if (!overlay) return;
      const items = getOverlayFocusables(overlay);
      if (items.length === 0) return;

      const curIdx = gpFocusedEl ? items.indexOf(gpFocusedEl) : -1;
      const curEl = curIdx >= 0 ? items[curIdx] : null;

      if (curEl && curEl.tagName === 'INPUT' && curEl.type === 'range' && (cardinal === 'left' || cardinal === 'right')) {
        const step = Number(curEl.step) || 1;
        const min = Number(curEl.min);
        const max = Number(curEl.max);
        const nextVal = Math.min(max, Math.max(min, Number(curEl.value) + (cardinal === 'right' ? step : -step)));
        if (nextVal !== Number(curEl.value)) {
          curEl.value = String(nextVal);
          curEl.dispatchEvent(new Event('input', { bubbles: true }));
          sound.cardSelect();
        }
        return;
      }

      const delta = cardinal === 'down' || cardinal === 'right' ? 1 : -1;
      const nextIdx = nextFocusIndex(curIdx, items.length, delta);
      if (nextIdx >= 0) {
        setGpFocus(items[nextIdx]);
        sound.cardSelect();
      }
    },
    onCameraOrbit: (dx, dy, dt) => {
      const splash = $('splash');
      if ((splash && !splash.classList.contains('done')) || activeOverlay() || state.won || !renderer) return;
      renderer.orbitCamera(dx, dy, dt);
      syncGameplayFocus();
    },
    onButtonDown: (btn) => {
      const splash = $('splash');
      if (splash && !splash.classList.contains('done') && (btn === BUTTONS.A || btn === BUTTONS.START)) {
        splash.classList.add('done');
        return;
      }
      if (btn === BUTTONS.R3) {
        if ((!splash || splash.classList.contains('done')) && !activeOverlay() && !state.won && renderer) {
          renderer.resetCamera();
          sound.cardSelect();
          syncGameplayFocus();
        }
        return;
      }

      const overlay = activeOverlay();
      if (overlay === 'modal') {
        if (btn === BUTTONS.A) {
          const target = gpFocusedEl && gpFocusedEl.closest('#modal-win') ? gpFocusedEl : $('btn-win-next');
          target?.click();
        } else if (btn === BUTTONS.START) {
          $('btn-win-next').click();
        } else if (btn === BUTTONS.B) {
          $('btn-replay-hole').click();
        } else if (btn === BUTTONS.Y) {
          $('btn-share').click();
        }
        return;
      }

      // During the post-sink delay before the win modal slides in, suppress gameplay inputs.
      if (state.won) {
        return;
      }

      if (overlay === 'difficulty' || overlay === 'caddie') {
        if (btn === BUTTONS.A) {
          const items = getOverlayFocusables(overlay);
          const target = gpFocusedEl && items.includes(gpFocusedEl) ? gpFocusedEl : items[0];
          if (target) {
            if (target.classList.contains('chip-toggle')) {
              const cb = target.querySelector('input[type="checkbox"]');
              if (cb) {
                cb.checked = !cb.checked;
                cb.dispatchEvent(new Event('change', { bubbles: true }));
                sound.cardSelect();
              }
            } else {
              target.click();
            }
          }
        } else if (btn === BUTTONS.B || btn === BUTTONS.START || (btn === BUTTONS.Y && overlay === 'caddie')) {
          closeDrawers();
          sound.cardSelect();
        }
        return;
      }

      // Active gameplay controls
      if (btn === BUTTONS.LB || btn === BUTTONS.RB) {
        if (!state.level || state.animating || state.won) return;
        const nextIdx = cycleUnusedCard(state.level.cards.length, state.usedMask, state.selectedCard, btn === BUTTONS.RB ? 1 : -1);
        if (nextIdx !== null && nextIdx !== state.selectedCard) {
          selectCard(nextIdx);
        }
      } else if (btn === BUTTONS.A) {
        if (state.animating || state.won || state.selectedCard === null) return;
        if (state.aimDir === null) {
          setAimDir(defaultAimDir(), false);
        } else {
          playDirection(state.aimDir);
        }
      } else if (btn === BUTTONS.B) {
        undoShot();
      } else if (btn === BUTTONS.X) {
        resetHole();
      } else if (btn === BUTTONS.Y) {
        $('btn-caddie').click();
        syncOverlayFocus(true);
      } else if (btn === BUTTONS.LT) {
        if (!renderer) return;
        renderer.rotateCamera(-1);
        sound.cardSelect();
        syncGameplayFocus();
      } else if (btn === BUTTONS.RT) {
        if (!renderer) return;
        renderer.rotateCamera(1);
        sound.cardSelect();
        syncGameplayFocus();
      } else if (btn === BUTTONS.START) {
        $('btn-difficulty').click();
        syncOverlayFocus(true);
      }
    },
  });

  gamepad.start();
}

/** Tell the renderer how much of the screen the HUD covers, so the course is framed in what is left. */
function updateInsets() {
  if (!renderer) return;
  const top = $('top-bar').getBoundingClientRect().bottom;
  const dock = $('bottom-dock').getBoundingClientRect();
  const sideRail = window.matchMedia('(orientation: landscape) and (max-height: 520px)').matches;
  renderer.setInsets(
    sideRail
      ? { top, right: window.innerWidth - dock.left }
      : { top, bottom: window.innerHeight - dock.top }
  );
}

async function init() {
  hydrateIcons();
  loadPrefs();
  applyTheme(state.theme);

  // URL params (?seed=...&diff=... or ?daily=YYYY-MM-DD)
  const params = new URLSearchParams(location.search);
  const dailyParam = params.get('daily');
  const seedParam = params.get('seed');
  const diffParam = params.get('diff');
  if (diffParam && DIFFICULTY_PRESETS[diffParam]) {
    state.difficultyId = diffParam;
  }
  if (dailyParam && DAILY_RE.test(dailyParam)) {
    state.dailyMode = true;
    state.dailyDate = dailyParam;
  }

  renderer = new GolfRenderer3D($('game-canvas'), {
    theme: state.theme,
    quality: params.get('fx') || 'auto',
    onDirectionPick: (dirId) => playDirection(dirId),
    onSwipeDirection: (dirId) => playDirection(dirId),
  });

  buildPresetGrid();
  syncCustomControlsFromPreset(activeConfig());
  bindUI();
  initGamepad();

  startHole(state.dailyMode ? null : seedParam || null);
  updateInsets();

  // The caddie is a helper: the course must never wait for it.
  caddie
    // Relative to this module, so the weights always come from the same release as the code
    .load(new URL('../models/caddie_net.json', import.meta.url))
    .then(() => {
      evaluateCaddie();
      renderHand();
    })
    .catch((err) => console.warn('CaddieNet failed to load:', err));

  if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateInsets);

  // Lift the title card once the course is on screen.
  setTimeout(() => {
    $('splash').classList.add('done');
    let seen = true;
    try {
      seen = localStorage.getItem('life-of-golf:seen-intro') === '1';
      localStorage.setItem('life-of-golf:seen-intro', '1');
    } catch {}
    if (!seen) showToast('Pick a card, then swipe or tap an arrow', 4200);
  }, 650);

  // Expose debug handle for automated playtesting
  window.__GAME__ = { state, renderer, caddie, gamepad, playDirection, selectCard, undoShot, resetHole, startHole };
  window.__bootReady?.();
}

init();
