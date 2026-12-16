// Wires the rules (logic.js), the canvas (scene.js), sounds (audio.js) and the page (ui.js).
import { ARENA, UPGRADES } from './data.js';
import { Game } from './logic.js';
import { Scene } from './scene.js';
import { initAudio, playEvents, setMuted, isMuted } from './audio.js';
import { $, renderHud, renderBuild, modal, closeModal, banner, toast, pickModal, titleModal, endModal, initTips, LOGO, SOUND_ON, SOUND_OFF } from './ui.js';

const STEP = 1 / 60;
const params = new URLSearchParams(location.search);
const SPEED = Math.max(1, Math.min(8, Number(params.get('speed')) || 1)); // tests run faster
const BEST_KEY = 'orbit-knight.best';
const MUTE_KEY = 'orbit-knight.muted';

const state = { phase: 'title', game: new Game(1) }; // title | play | pick | over
const input = { tx: null, ty: null, kx: 0, ky: 0, hold: false, key: false };
const keys = new Set();
const bestScore = () => Number(localStorage.getItem(BEST_KEY) || 0);

const scene = new Scene($('scene'), $('floaters'));

function start() {
  initAudio();
  const seed = params.has('seed') ? Number(params.get('seed')) : Math.floor(Math.random() * 1e9);
  state.game = new Game(seed);
  state.phase = 'play';
  input.tx = ARENA.w / 2; input.ty = ARENA.h / 2;
  scene.mode = 'play';
  scene.trails = []; scene.sparks = []; scene.rings = [];
  closeModal();
  banner('WAVE 1', '', 'HOLD TO SWING WIDE');
  renderBuild(state.game);
  renderHud(state.game, bestScore());
}

function choose(id) {
  const g = state.game;
  if (state.phase !== 'pick' || !g.choose(id)) return false;
  playEvents(g.events);
  scene.handle(g.events, g);
  toast(`${UPGRADES[id].name.toUpperCase()}`, 'gold');
  renderBuild(g);
  if (g.choices) pickModal(g);
  else { state.phase = 'play'; closeModal(); }
  return true;
}

function onEvents(g) {
  const ev = g.events;
  if (!ev.length) return;
  scene.handle(ev, g);
  playEvents(ev);
  for (const e of ev) {
    if (e.type === 'hurt') { const w = $('stageWrap'); w.classList.remove('chroma'); void w.offsetWidth; w.classList.add('chroma'); }
    else if (e.type === 'wave') banner(`WAVE ${e.n}`, '', e.n === 2 ? 'DARTS INCOMING' : e.n === 3 ? 'BRUTES AND RAMS' : e.n === 4 ? 'SPITTERS' : 'HOLD THE LINE');
    else if (e.type === 'boss') banner('THE PRISM', 'lose', 'BREAK IT TO WIN');
    else if (e.type === 'enrage') toast('THE PRISM IS ENRAGED', 'bad');
    else if (e.type === 'level') { const el = $('level'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }
}

function checkPhase() {
  const g = state.game;
  if (state.phase === 'play' && g.choices) { state.phase = 'pick'; input.hold = false; pickModal(g); }
  if (state.phase === 'play' && g.over) {
    state.phase = 'over';
    const newBest = g.kills > bestScore();
    if (newBest) localStorage.setItem(BEST_KEY, String(g.kills));
    banner(g.won ? 'VICTORY' : 'KNIGHT DOWN', g.won ? 'win' : 'lose');
    setTimeout(() => endModal(g, bestScore(), newBest), 1300);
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
    if (kx || ky) { input.tx = null; }
    const inp = { tx: input.tx, ty: input.ty, kx, ky, wide: input.hold || input.key };
    while (acc >= STEP && state.phase === 'play') {
      acc -= STEP;
      g.step(STEP, inp);
      onEvents(g);
      checkPhase();
      if (kx || ky) { input.tx = null; }
    }
    renderHud(g, bestScore());
  } else acc = 0;
  scene.update(dt, g);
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
  initAudio();
  [input.tx, input.ty] = toArena(ev);
  input.hold = true;
  wrap.setPointerCapture?.(ev.pointerId);
});
const release = () => { input.hold = false; };
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('blur', () => { release(); input.key = false; keys.clear(); });
wrap.addEventListener('contextmenu', (ev) => ev.preventDefault());

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-pick],[data-act]');
  if (!t) return;
  if (t.dataset.pick) choose(t.dataset.pick);
  else if (t.dataset.act === 'start') start();
  else if (t.dataset.act === 'mute') toggleMute();
});
document.addEventListener('keydown', (ev) => {
  if (ev.code === 'Space') {
    ev.preventDefault();
    if (state.phase === 'title' || (state.phase === 'over' && $('modal').classList.contains('on'))) { start(); return; }
    input.key = true;
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.code)) { keys.add(ev.code); ev.preventDefault(); }
  if (ev.code === 'KeyM') toggleMute();
  if (state.phase === 'pick') { const n = Number(ev.key); if (n >= 1 && n <= 3) choose(state.game.choices[n - 1]); }
});
document.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space') input.key = false;
  keys.delete(ev.code);
});

function toggleMute() {
  setMuted(!isMuted());
  localStorage.setItem(MUTE_KEY, isMuted() ? '1' : '0');
  $('mute').innerHTML = isMuted() ? SOUND_OFF : SOUND_ON;
}

// The stage keeps 16:9 and fills the space next to the side panel.
function fit() {
  const wide = window.innerWidth > 1100;
  const availW = wide ? window.innerWidth - 32 - 14 - 300 - 14 : window.innerWidth - 46;
  const availH = window.innerHeight - 64 - 28 - 14;
  let w = Math.min(availW, wide ? (availH * 16) / 9 : availW, 1280);
  w = Math.max(320, Math.floor(w));
  const h = Math.round((w * 9) / 16);
  document.documentElement.style.setProperty('--sw', `${w}px`);
  document.documentElement.style.setProperty('--sh', `${h}px`);
  scene.resize(w, h);
}

$('brand').innerHTML = `${LOGO}<span>ORBIT<br>KNIGHT</span>`;
setMuted(localStorage.getItem(MUTE_KEY) === '1');
$('mute').innerHTML = isMuted() ? SOUND_OFF : SOUND_ON;
initTips();
await document.fonts.ready;
fit();
window.addEventListener('resize', fit);
renderHud(state.game, bestScore());
renderBuild(state.game);
titleModal(bestScore());
requestAnimationFrame(frame);

// Hooks for the browser smoke test (tests/smoke.mjs). Keep these.
window.__pw = { state, start, choose, input, ARENA };
document.body.dataset.ready = '1';
void modal;
