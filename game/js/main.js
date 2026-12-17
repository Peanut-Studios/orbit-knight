// Wires the rules (logic.js), the canvas (scene.js), sounds (audio.js) and the page
// (ui.js primitives, hud.js the in-game HUD, screens.js the modal screens).
import { ARENA } from './data.js';
import { EXTRA_ICONS } from './shapes.js';
import { Game } from './logic.js';
import { Scene } from './scene.js';
import * as audio from './audio.js';
import { $, closeModal, modalOn, banner, toast, replay, initTips, addIcons, upg, LOGO, SOUND_ON, SOUND_OFF, PAUSE_ICON } from './ui.js';
import { run, resetRun, trackEvents, tickRun, initHud, renderHud, renderBuild } from './hud.js';
import { titleModal, settingsModal, pauseModal, pickModal, endModal } from './screens.js';
import { settings, saveSettings, records, recordRun } from './store.js';

const STEP = 1 / 60;
const params = new URLSearchParams(location.search);
const SPEED = Math.max(1, Math.min(8, Number(params.get('speed')) || 1)); // tests run faster

const state = { phase: 'title', game: new Game(1) }; // title | play | pick | pause | over
const input = { tx: null, ty: null, kx: 0, ky: 0, hold: false, key: false };
const keys = new Set();
const scene = new Scene($('scene'), $('floaters'));
let endTimer = 0;

function applyAudio() {
  audio.setMuted?.(settings.muted);
  audio.setVolume?.({ master: 1, music: settings.music, sfx: settings.sfx });
  $('mute').innerHTML = settings.muted ? SOUND_OFF : SOUND_ON;
  $('mute').classList.toggle('off', settings.muted);
}

function setPhase(p) {
  state.phase = p;
  document.body.dataset.phase = p;
}

function start() {
  audio.initAudio?.();
  applyAudio();
  clearTimeout(endTimer);
  const seed = params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 1e9);
  state.game = new Game(seed);
  setPhase('play');
  input.tx = ARENA.w / 2; input.ty = ARENA.h / 2; input.hold = false;
  scene.mode = 'play';
  scene.trails = []; scene.sparks = []; scene.rings = [];
  $('floaters').innerHTML = '';
  resetRun();
  closeModal();
  banner('WAVE 1', '', 'MOVE TO SWING · TURN HARD TO WHIP');
  renderBuild(state.game);
  renderHud(state.game);
}

function toTitle() {
  clearTimeout(endTimer);
  setPhase('title');
  scene.mode = 'title';
  $('floaters').innerHTML = '';
  titleModal();
}

function pause() {
  if (state.phase !== 'play') return;
  setPhase('pause');
  input.hold = false; input.key = false; keys.clear();
  pauseModal(state.game);
}
function resume() {
  if (state.phase !== 'pause') return;
  setPhase('play');
  closeModal();
  last = performance.now();
}

function choose(id) {
  const g = state.game;
  if (state.phase !== 'pick' || !g.choose(id)) return false;
  audio.playEvents?.(g.events);
  scene.handle(g.events, g);
  onSpecial(g.events);
  const u = upg(id);
  toast(`${u.name.toUpperCase()}${g.owned[id] > 1 ? ` · LV ${g.owned[id]}` : ''}`, 'gold', u.icon || id);
  renderBuild(g);
  if (g.choices) pickModal(g);
  else { setPhase('play'); closeModal(); }
  return true;
}

const WAVE_SUB = { 2: 'DARTS INCOMING', 3: 'BRUTES AND RAMS', 4: 'SPITTERS', 5: 'HOLD THE LINE' };
const FORMATION = { ring: 'ENCIRCLED', line: 'LINE ASSAULT' };
const PHASE_SUB = { 2: 'THE PRISM SPLITS ITS LIGHT', 3: 'LAST STAND' };
const caps = (s) => String(s || '').toUpperCase();
// Banners and toasts for the events that matter (wave, formation, elite, chest, evolve, phase, boss).
function onSpecial(ev) {
  for (const e of ev) {
    if (e.type === 'evolve') { const u = upg(e.id); banner('EVOLVED', 'evo', caps(u.name)); toast(`EVOLVED · ${caps(u.name)}`, 'evo', u.icon || e.id); }
    else if (e.type === 'elite') toast(`ELITE ${caps(e.kind)} INBOUND`.replace('  ', ' '), 'bad');
    else if (e.type === 'chest') toast(e.text || 'CACHE OPENED · FREE UPGRADE', 'gold');
    else if (e.type === 'formation' && e.shape !== 'pack') toast(`${FORMATION[e.shape]}${e.side ? ` · ${caps(e.side)}` : ''} · ${caps(e.kind)}S`, 'bad');
    else if (e.type === 'breather') toast('BREATHER · COLLECT YOUR SHARDS', '');
    else if (e.type === 'revive') banner('REBORN', 'evo', 'PHOENIX CORE');
    else if (e.type === 'phase' && e.n < 3) banner(`PHASE ${e.n === 2 ? 'II' : e.n}`, 'lose', PHASE_SUB[e.n]);
  }
}

function onEvents(g) {
  const ev = g.events;
  if (!ev.length) return;
  scene.handle(ev, g);
  audio.playEvents?.(ev);
  const m = trackEvents(ev);
  if (m >= 25) toast(`x${m} STREAK`, m >= 50 ? 'evo' : 'gold'); // smaller streaks show on the meter only
  onSpecial(ev);
  for (const e of ev) {
    if (e.type === 'hurt') replay($('stageWrap'), 'chroma');
    else if (e.type === 'wave') banner(`WAVE ${e.n}`, '', WAVE_SUB[e.n] || 'HOLD THE LINE');
    else if (e.type === 'boss') banner('THE PRISM', 'lose', 'BREAK IT TO WIN');
    else if (e.type === 'enrage') banner('ENRAGED', 'lose', 'PHASE III · LAST STAND');
    else if (e.type === 'level') replay($('xp'), 'flash');
  }
}

function checkPhase() {
  const g = state.game;
  if (state.phase === 'play' && g.choices) { setPhase('pick'); input.hold = false; pickModal(g); }
  if (state.phase === 'play' && g.over) {
    setPhase('over');
    const fresh = recordRun(g, run);
    banner(g.won ? 'VICTORY' : 'KNIGHT DOWN', g.won ? 'win' : 'lose');
    endTimer = setTimeout(() => endModal(g, run, fresh), 1300);
  }
}

let last = performance.now();
let acc = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const g = state.game;
  if (state.phase === 'play') {
    acc += dt * SPEED;
    let kx = 0; let ky = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) kx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) kx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) ky -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) ky += 1;
    if (kx || ky) input.tx = null;
    const inp = { tx: input.tx, ty: input.ty, kx, ky }; // the flail has no attack button
    if (scene.hitStop > 0) acc = 0; // true hit-stop: the rules freeze while the scene holds the frame
    while (acc >= STEP && state.phase === 'play') {
      acc -= STEP;
      g.step(STEP, inp);
      tickRun(STEP);
      onEvents(g);
      checkPhase();
    }
    renderHud(g);
  } else acc = 0;
  const musicPhase = { pause: 'pick' }[state.phase] || state.phase;
  audio.musicTick?.(g, musicPhase);
  if (state.phase !== 'pause') scene.update(dt, g);
  if (!settings.shake) scene.shake = 0;
  scene.draw(state.phase === 'title' ? null : g);
  requestAnimationFrame(frame);
}

// ---------- input ----------
const wrap = $('stageWrap');
function toArena(ev) {
  const r = wrap.getBoundingClientRect();
  return [((ev.clientX - r.left) / r.width) * ARENA.w, ((ev.clientY - r.top) / r.height) * ARENA.h];
}
wrap.addEventListener('pointermove', (ev) => { [input.tx, input.ty] = toArena(ev); });
wrap.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 && ev.pointerType === 'mouse') return;
  audio.initAudio?.();
  [input.tx, input.ty] = toArena(ev);
  input.hold = true;
  wrap.setPointerCapture?.(ev.pointerId);
});
const release = () => { input.hold = false; };
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('blur', () => { release(); input.key = false; keys.clear(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
wrap.addEventListener('contextmenu', (ev) => ev.preventDefault());

const ACTS = {
  start, restart: start, resume, pause, title: toTitle, settings: settingsModal,
  mute: () => { settings.muted = !settings.muted; saveSettings(); applyAudio(); if (state.phase === 'title') titleModal(); },
};
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-pick],[data-act]');
  if (!t) return;
  audio.initAudio?.();
  if (t.dataset.pick) { if (t.classList.contains('armed')) choose(t.dataset.pick); }
  else ACTS[t.dataset.act]?.();
});
// Settings: sliders and switches in the pause and settings screens.
document.addEventListener('input', (ev) => {
  const el = ev.target.closest('[data-set]');
  if (!el) return;
  const k = el.dataset.set;
  if (el.type === 'range') {
    settings[k] = Number(el.value) / 100;
    el.style.setProperty('--v', `${el.value}%`);
    const out = document.querySelector(`[data-val="${k}"]`); if (out) out.textContent = el.value;
  } else if (k === 'sound') settings.muted = !el.checked;
  else settings[k] = el.checked;
  saveSettings(); applyAudio();
});

document.addEventListener('keydown', (ev) => {
  if (ev.target.closest?.('input')) { if (ev.code !== 'Escape') return; }
  const ph = state.phase;
  if (ev.code === 'Space') {
    ev.preventDefault();
    if (ph === 'title' && modalOn() && $('modalCard').classList.contains('title')) { start(); return; }
    if (ph === 'over' && modalOn()) { start(); return; }
    if (ph === 'pause') { resume(); return; }
    input.key = true;
  }
  if (ev.code === 'Escape' || ev.code === 'KeyP') {
    if (ph === 'play') pause(); else if (ph === 'pause') resume();
    else if (ph === 'title' && !$('modalCard').classList.contains('title')) titleModal();
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.code)) { keys.add(ev.code); ev.preventDefault(); }
  if (ev.code === 'KeyM') ACTS.mute();
  if (ph === 'pick') {
    const n = Number(ev.key);
    const card = n >= 1 && n <= 3 ? document.querySelectorAll('.pick')[n - 1] : null;
    if (card?.classList.contains('armed')) choose(card.dataset.pick);
  }
});
document.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space') input.key = false;
  keys.delete(ev.code);
});

// The stage keeps 16:9 and takes all the room under the top bar (which scales with it).
let ui = 1;
function fit() {
  const W = window.innerWidth; const H = window.innerHeight;
  const pad = W < 700 ? 6 : 10;
  const bar = $('topbar').getBoundingClientRect().height / ui; // unscaled top bar height
  let w = 0;
  for (let i = 0; i < 3; i++) {
    w = Math.max(320, Math.floor(Math.min(W - pad * 2, ((H - pad - 4 - bar * ui) * 16) / 9)));
    ui = Math.max(0.8, Math.min(1.35, w / 1150));
  }
  const h = Math.round((w * 9) / 16);
  const css = document.documentElement.style;
  css.setProperty('--sw', `${w}px`);
  css.setProperty('--sh', `${h}px`);
  css.setProperty('--ui', ui.toFixed(3));
  css.setProperty('--mz', Math.max(0.9, Math.min(1.3, Math.min(W / 1280, H / 720))).toFixed(3));
  css.setProperty('--toast-top', `${Math.round((pad + bar * ui) / ui + 62)}px`);
  scene.resize(w, h);
}

addIcons(EXTRA_ICONS); // upgrade icons drawn by the content worker (shapes.js)

$('brand').innerHTML = `${LOGO}<span>ORBIT<br>KNIGHT</span>`;
$('pauseBtn').innerHTML = PAUSE_ICON;
applyAudio();
initTips();
initHud();
await document.fonts.ready;
fit();
new ResizeObserver(fit).observe($('topbar'));
window.addEventListener('resize', fit);
setPhase('title');
renderHud(state.game);
renderBuild(state.game);
titleModal();
requestAnimationFrame(frame);

// Hooks for the browser smoke test (tests/smoke.mjs). Keep these.
window.__pw = { state, start, choose, input, ARENA, pause, resume, records };
document.body.dataset.ready = '1';
