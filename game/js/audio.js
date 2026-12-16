// Orbit Knight audio: a procedural synthwave soundtrack and synth sound effects,
// all made live with WebAudio. No files, no samples, no libraries.
//
// API (main.js):
//   initAudio()                 first user gesture; safe to call again (resumes)
//   playEvents(events)          sound effects for one step of game.events
//   musicTick(game, phase)      every animation frame; phase 'title'|'play'|'pick'|'over'
//   setMuted(bool) / isMuted()
//   setVolume({ master, music, sfx })   0..1 each, any subset
// Everything is a no-op without an AudioContext or before initAudio, and never throws.
//
// Signal flow:
//   music voices -> layer gains -> (pad/bass) duck -> musicBus -> muffle LP -> musicFade -> musicVol -+
//   sfx voices -> pan -> sfxBus ---------------------------------------------------------------------+-> limiter -> out
//   reverb sends (music, sfx) -> convolver -> revOut ------------------------------------------------+

const A2 = 110;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const hz = (semi) => A2 * Math.pow(2, semi / 12);
const PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27, 29, 31, 34, 36];

let ac = null;
let muted = false;
const vol = { master: 1, music: 1, sfx: 1 };
let N = null; // node graph
let noiseBuf = null;
let active = 0; // live sfx voices
const MAX_VOICES = 32; // soft cap: small, frequent sounds give way first
const HARD_CAP = 56; // nothing plays past this, not even the big moments
const lastAt = {};

// ---------------------------------------------------------------- setup

export function initAudio() {
  try {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    ac = new AC({ latencyHint: 'interactive' });
    build();
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    M.timer = setInterval(() => { try { schedule(); } catch (e) { /* never break the game */ } }, 25);
  } catch (e) { ac = null; N = null; }
}

function gain(v = 1) { const g = ac.createGain(); g.gain.value = v; return g; }
function biquad(type, f, q = 0.7) { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
function shaperCurve(k) {
  const n = 1024; const c = new Float32Array(n); const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / norm; }
  return c;
}

function build() {
  const sr = ac.sampleRate;
  // one shared 2 s noise buffer, read from random offsets
  noiseBuf = ac.createBuffer(1, sr * 2, sr);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  // reverb impulse: 2.2 s stereo, diffuse exponential tail with a darker end
  const len = Math.floor(sr * 2.2);
  const ir = ac.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const k = 0.15 + 0.8 * t; // more smoothing (darker) as it decays
      lp += (Math.random() * 2 - 1 - lp) * (1 - k);
      d[i] = lp * Math.pow(1 - t, 3.2) * (i < sr * 0.01 ? i / (sr * 0.01) : 1);
    }
  }

  const n = {};
  // master: sum -> limiter -> volume/mute -> out
  n.sum = gain(1);
  n.limiter = ac.createDynamicsCompressor();
  n.limiter.threshold.value = -9; n.limiter.knee.value = 4; n.limiter.ratio.value = 16;
  n.limiter.attack.value = 0.002; n.limiter.release.value = 0.22;
  n.out = gain(0);
  n.sum.connect(n.limiter).connect(n.out).connect(ac.destination);

  // reverb
  n.verb = ac.createConvolver(); n.verb.buffer = ir;
  n.revOut = gain(0.55);
  n.verb.connect(n.revOut).connect(n.sum);

  // sfx
  n.sfx = gain(0.85);
  n.sfx.connect(n.sum);
  n.sfxRev = gain(1); // sends from sfx voices
  n.sfxRev.connect(n.verb);
  n.hurtShaper = ac.createWaveShaper(); n.hurtShaper.curve = shaperCurve(6); n.hurtShaper.oversample = '2x';
  n.hurtShaper.connect(n.sfx);

  // music bus
  n.music = gain(1);
  n.muffle = biquad('lowpass', 20000, 0.9);
  n.musicFade = gain(1);
  n.musicVol = gain(0.5);
  n.music.connect(n.muffle).connect(n.musicFade).connect(n.musicVol).connect(n.sum);
  // music reverb: its own send, muffled together with the music
  n.mRev = gain(0.5);
  n.mRevMuffle = biquad('lowpass', 20000, 0.7);
  n.mRev.connect(n.mRevMuffle).connect(n.verb);
  // tempo-synced feedback delay for arps and lead (dotted eighth)
  n.delay = ac.createDelay(2); n.delay.delayTime.value = 0.43;
  n.dFb = gain(0.38); n.dLp = biquad('lowpass', 2600); n.dHp = biquad('highpass', 300);
  n.dOut = gain(0.55); n.dSend = gain(1);
  n.dSend.connect(n.delay); n.delay.connect(n.dLp).connect(n.dHp).connect(n.dFb).connect(n.delay);
  n.dHp.connect(n.dOut).connect(n.music);

  // sidechain-style duck for pad and bass, pumped by the kick
  n.duck = gain(1); n.duck.connect(n.music);
  // layers
  const L = {};
  for (const k of ['pad', 'bass', 'kick', 'snare', 'hat', 'lead', 'arp']) L[k] = gain(0);
  n.drums = gain(0.75); n.drums.connect(n.music);
  L.kick.connect(n.drums); L.snare.connect(n.drums); L.hat.connect(n.drums);
  L.lead.connect(n.music); L.arp.connect(n.music);
  L.pad.connect(n.duck); L.bass.connect(n.duck);
  n.L = L;
  // pad chain: voices -> filter -> trance gate -> layer
  n.padF = biquad('lowpass', 900, 1.2);
  n.padGate = gain(1);
  n.padF.connect(n.padGate).connect(L.pad);
  // bass chain: voices -> drive -> soft clip -> layer
  n.bassIn = gain(1); n.bassDrive = gain(1);
  n.bassShaper = ac.createWaveShaper(); n.bassShaper.curve = shaperCurve(2.2);
  n.bassPost = gain(0.8);
  n.bassIn.connect(n.bassDrive).connect(n.bassShaper).connect(n.bassPost).connect(L.bass);
  // hats share one highpass
  n.hatHP = biquad('highpass', 7200, 0.8); n.hatHP.connect(L.hat);
  N = n;
  applyVolume(true);
}

function applyVolume(now = false) {
  if (!ac || !N) return;
  const t = ac.currentTime; const tc = now ? 0.005 : 0.04;
  N.out.gain.setTargetAtTime(muted ? 0 : 0.9 * vol.master, t, tc);
  N.musicVol.gain.setTargetAtTime(0.5 * vol.music, t, tc);
  N.mRev.gain.setTargetAtTime(0.5 * vol.music, t, tc);
  N.sfx.gain.setTargetAtTime(0.85 * vol.sfx, t, tc);
  N.sfxRev.gain.setTargetAtTime(vol.sfx, t, tc);
}

export function setMuted(m) { muted = !!m; try { applyVolume(); } catch (e) { /* ignore */ } }
export const isMuted = () => muted;
export function setVolume(v = {}) {
  for (const k of ['master', 'music', 'sfx']) if (typeof v[k] === 'number' && isFinite(v[k])) vol[k] = clamp(v[k], 0, 1);
  try { applyVolume(); } catch (e) { /* ignore */ }
}

const live = () => ac && N && ac.state === 'running' && !muted && vol.master > 0;

// ---------------------------------------------------------------- sfx primitives

function panNode(pan) {
  if (!pan || !ac.createStereoPanner) return null;
  const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); return p;
}
const panX = (e) => (e && typeof e.x === 'number' ? clamp((e.x / 480) * 2 - 1, -1, 1) * 0.75 : 0);

function finish(src, stopAt, counted = true) {
  if (counted) { active++; src.onended = () => { active--; }; }
  src.stop(stopAt);
}

// One oscillator voice with pitch glide, optional filter sweep, pan and reverb send.
function sOsc({ type = 'square', f0 = 440, f1 = f0, dur = 0.1, vol: v = 0.2, at = 0, a = 0.004, pan = 0, rev = 0, lp = 0, lp1 = lp, q = 1, detune = 0, dest = null, curve = 'exp' }) {
  if (active >= HARD_CAP) return;
  const t = ac.currentTime + 0.005 + at;
  const o = ac.createOscillator(); const g = ac.createGain();
  o.type = type; o.detune.value = detune;
  o.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 !== f0) {
    if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    else o.frequency.linearRampToValueAtTime(Math.max(20, f1), t + dur);
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a + 0.01));
  let head = o;
  if (lp) {
    const f = biquad('lowpass', lp, q);
    if (lp1 !== lp) { f.frequency.setValueAtTime(lp, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, lp1), t + dur); }
    head.connect(f); head = f;
  }
  head.connect(g);
  const p = panNode(pan);
  if (p) { g.connect(p); p.connect(dest || N.sfx); } else g.connect(dest || N.sfx);
  if (rev) { const s = gain(rev); g.connect(s); s.connect(N.sfxRev); }
  o.start(t); finish(o, t + Math.max(dur, a + 0.01) + 0.03);
}

// Filtered noise burst with a sweepable filter.
function sNoise({ dur = 0.2, vol: v = 0.2, at = 0, a = 0.002, ftype = 'lowpass', f0 = 1200, f1 = f0, q = 0.8, pan = 0, rev = 0, dest = null, swell = false }) {
  if (active >= HARD_CAP) return;
  const t = ac.currentTime + 0.005 + at;
  const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = dur > 1.8;
  const f = biquad(ftype, f0, q);
  if (f1 !== f0) { f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); }
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  if (swell) { g.gain.exponentialRampToValueAtTime(v, t + dur * 0.95); g.gain.linearRampToValueAtTime(0.0001, t + dur); } else {
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  src.connect(f).connect(g);
  const p = panNode(pan);
  if (p) { g.connect(p); p.connect(dest || N.sfx); } else g.connect(dest || N.sfx);
  if (rev) { const s = gain(rev); g.connect(s); s.connect(N.sfxRev); }
  src.start(t, Math.random() * 1.5);
  finish(src, t + dur + 0.03);
}

function limited(key, gapMs) {
  const now = performance.now();
  if (lastAt[key] && now - lastAt[key] < gapMs) return false;
  lastAt[key] = now; return true;
}
const room = (need = 1, important = false) => important || active + need <= MAX_VOICES;

// ---------------------------------------------------------------- sfx

const streak = { kill: 0, killAt: 0, shard: 0, shardAt: 0 };

function sfxHit(e) {
  const pan = panX(e);
  const big = clamp((e.dmg || 1) / 12, 0, 1);
  if (e.wide) {
    if (!limited('hitW', 38) || !room(3)) return;
    const f = rnd(150, 175) * (1 - big * 0.15);
    // crunchy: saw body through a closing filter + sub knock + noise crack
    sOsc({ type: 'sawtooth', f0: f, f1: f * 0.45, dur: 0.11, vol: 0.13 + big * 0.05, lp: 3200, lp1: 400, q: 3, pan });
    sOsc({ type: 'sine', f0: 120, f1: 48, dur: 0.12, vol: 0.2, pan: pan * 0.5 });
    sNoise({ dur: 0.07, vol: 0.12, ftype: 'bandpass', f0: rnd(1800, 2600), f1: 700, q: 1.2, pan });
  } else {
    if (!limited('hitT', 30) || !room(2)) return;
    const f = rnd(1050, 1250);
    // light and quick: glassy tick + tiny click
    sOsc({ type: 'triangle', f0: f, f1: f * 0.72, dur: 0.045, vol: 0.09, pan });
    sNoise({ dur: 0.025, vol: 0.05, ftype: 'highpass', f0: 4500, pan });
  }
}

function sfxCrit(e) {
  if (!limited('crit', 60) || !room(3)) return;
  const pan = panX(e); const f = rnd(880, 960);
  sOsc({ type: 'sawtooth', f0: f * 2, f1: f, dur: 0.12, vol: 0.09, lp: 6000, lp1: 1500, q: 4, pan });
  sOsc({ type: 'square', f0: f * 3, f1: f * 3.01, dur: 0.08, vol: 0.05, pan, rev: 0.25 });
  sNoise({ dur: 0.09, vol: 0.12, ftype: 'bandpass', f0: 3000, f1: 900, q: 1.5, pan });
}

function sfxBlock(e) {
  if (!limited('block', 45) || !room(3)) return;
  const pan = panX(e); const f = rnd(2300, 2600);
  // bright metallic ping: inharmonic partials, fast decay, a touch of room
  sOsc({ type: 'sine', f0: f, dur: 0.22, vol: 0.09, pan, rev: 0.3 });
  sOsc({ type: 'sine', f0: f * 1.483, dur: 0.14, vol: 0.06, pan });
  sOsc({ type: 'triangle', f0: f * 0.5, f1: f * 0.49, dur: 0.06, vol: 0.06, pan });
}

function sfxReflect(e) {
  if (!limited('reflect', 50) || !room(2)) return;
  const pan = panX(e); const f = rnd(1700, 1900);
  sOsc({ type: 'sine', f0: f, f1: f * 1.9, dur: 0.12, vol: 0.09, pan, rev: 0.25 });
  sOsc({ type: 'square', f0: f * 0.5, f1: f, dur: 0.06, vol: 0.035, lp: 4000, pan });
}

function sfxKill(e) {
  const pan = panX(e);
  const now = performance.now();
  streak.kill = now - streak.killAt < 1000 ? streak.kill + 1 : 0;
  streak.killAt = now;
  if (e.boss) { sfxBossDeath(e); return; }
  if (!limited('kill', 38) || !room(3)) return;
  const semi = PENTA[Math.min(streak.kill, PENTA.length - 1)];
  const f = 330 * Math.pow(2, semi / 12) * rnd(0.985, 1.015);
  // zap down + pop up + a little air
  sOsc({ type: 'square', f0: f * 2, f1: f * 0.5, dur: 0.1, vol: 0.075, lp: 4500, lp1: 900, pan });
  sOsc({ type: 'sine', f0: f, f1: f * 2.4, dur: 0.07, vol: 0.11, pan });
  sNoise({ dur: 0.06, vol: 0.06, ftype: 'highpass', f0: 2500, pan });
  if (e.kind === 'brute' || e.kind === 'ram' || e.elite) sOsc({ type: 'sine', f0: 140, f1: 40, dur: 0.18, vol: 0.2, pan: pan * 0.5 });
}

function sfxBossDeath(e) {
  if (!limited('bossDeath', 2000)) return;
  const pan = panX(e) * 0.5;
  // long explosion: sweeping noise, falling sub, crackle bursts, big room
  sNoise({ dur: 3.2, vol: 0.38, ftype: 'lowpass', f0: 5000, f1: 90, q: 0.9, pan, rev: 0.6 });
  sOsc({ type: 'sine', f0: 90, f1: 24, dur: 2.4, vol: 0.38, a: 0.01 });
  sOsc({ type: 'sawtooth', f0: 70, f1: 30, dur: 1.6, vol: 0.12, lp: 900, lp1: 120 });
  for (let i = 0; i < 6; i++) sNoise({ at: 0.15 + i * rnd(0.12, 0.25), dur: 0.35, vol: 0.18 - i * 0.02, ftype: 'bandpass', f0: rnd(500, 1600), f1: 150, q: 1.4, pan: rnd(-0.8, 0.8), rev: 0.4 });
  // the victory chord rises out of the smoke
  [0, 4, 7, 12, 16].forEach((s, i) => sOsc({ type: 'sawtooth', f0: hz(s + 12), dur: 2.6, vol: 0.035, a: 0.5, at: 0.9 + i * 0.04, lp: 2400, q: 0.7, detune: i % 2 ? 7 : -7, rev: 0.5 }));
}

function sfxHurt(e) {
  if (!limited('hurt', 120)) return;
  const pan = panX(e) * 0.5;
  // big low thump + distorted growl + dirt; dip the music for impact
  sOsc({ type: 'sine', f0: 130, f1: 38, dur: 0.45, vol: 0.45, a: 0.003 });
  sOsc({ type: 'sawtooth', f0: 220, f1: 55, dur: 0.38, vol: 0.22, lp: 1800, lp1: 200, q: 2, dest: N.hurtShaper, pan });
  sNoise({ dur: 0.3, vol: 0.22, ftype: 'lowpass', f0: 2400, f1: 200, pan });
  const t = ac.currentTime;
  N.musicFade.gain.cancelScheduledValues(t);
  N.musicFade.gain.setTargetAtTime(M.fade * 0.35, t, 0.01);
  N.musicFade.gain.setTargetAtTime(M.fade, t + 0.12, 0.25);
}

function sfxLevel() {
  if (!limited('level', 150)) return;
  // sparkling arpeggio in A major pentatonic, with shimmer
  [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => {
    sOsc({ type: 'triangle', f0: hz(s + 24), dur: 0.3, vol: 0.075, at: i * 0.045, pan: (i / 6) * 1.2 - 0.6, rev: 0.4 });
    sOsc({ type: 'sine', f0: hz(s + 36), dur: 0.18, vol: 0.03, at: i * 0.045 + 0.01 });
  });
  sNoise({ dur: 0.6, vol: 0.05, ftype: 'highpass', f0: 6000, f1: 9000, at: 0.05, rev: 0.4 });
}

function sfxShard() {
  if (!limited('shard', 28) || !room(1)) return;
  const now = performance.now();
  streak.shard = now - streak.shardAt < 550 ? Math.min(streak.shard + 1, PENTA.length - 1) : 0;
  streak.shardAt = now;
  const f = 880 * Math.pow(2, PENTA[streak.shard] / 12);
  sOsc({ type: 'sine', f0: f, f1: f * 1.06, dur: 0.07, vol: 0.05, a: 0.003 });
}

function sfxBossArrive() {
  if (!limited('bossIn', 3000)) return;
  // riser (noise sweep + saw climb) then a huge impact at ~1.9 s
  sNoise({ dur: 1.85, vol: 0.2, ftype: 'bandpass', f0: 250, f1: 6000, q: 2, swell: true, rev: 0.3 });
  sOsc({ type: 'sawtooth', f0: 70, f1: 560, dur: 1.85, vol: 0.07, a: 1.6, lp: 300, lp1: 5000, q: 5 });
  sOsc({ type: 'sawtooth', f0: 71, f1: 566, dur: 1.85, vol: 0.07, a: 1.6, lp: 300, lp1: 5000, q: 5, detune: 12 });
  const at = 1.9;
  sOsc({ type: 'sine', f0: 95, f1: 28, dur: 1.4, vol: 0.5, at, a: 0.002 });
  sOsc({ type: 'sawtooth', f0: hz(-12), dur: 1.6, vol: 0.12, at, lp: 1200, lp1: 150, dest: N.hurtShaper });
  sOsc({ type: 'sawtooth', f0: hz(-11), dur: 1.6, vol: 0.08, at, lp: 1200, lp1: 150, dest: N.hurtShaper });
  sNoise({ dur: 1.4, vol: 0.32, at, ftype: 'lowpass', f0: 6000, f1: 120, rev: 0.7 });
}

function sfxEnrage(e) {
  if (!limited('enrage', 1000)) return;
  const pan = panX(e) * 0.5;
  sOsc({ type: 'sawtooth', f0: 58, f1: 42, dur: 1.2, vol: 0.16, a: 0.08, lp: 1400, lp1: 200, q: 6, dest: N.hurtShaper, pan });
  sOsc({ type: 'sawtooth', f0: 61.5, f1: 44, dur: 1.2, vol: 0.12, a: 0.08, lp: 1400, lp1: 200, q: 6, dest: N.hurtShaper, pan });
  sNoise({ dur: 1.0, vol: 0.14, ftype: 'bandpass', f0: 300, f1: 2400, q: 3, pan, rev: 0.4 });
}

function sfxExplode(e) {
  if (!limited('explode', 55) || !room(3)) return;
  const pan = panX(e); const s = clamp((e.r || 30) / 60, 0.4, 1.4);
  sNoise({ dur: 0.35 + 0.35 * s, vol: 0.16 + 0.08 * s, ftype: 'lowpass', f0: 2600, f1: 120, pan, rev: 0.25 });
  sOsc({ type: 'sine', f0: 110, f1: 32, dur: 0.3 + 0.2 * s, vol: 0.24 * Math.min(1, s), pan: pan * 0.4 });
  sOsc({ type: 'square', f0: 220 * rnd(0.9, 1.1), f1: 50, dur: 0.12, vol: 0.05, lp: 1500, pan });
}

function sfxLaser(e) {
  const pan = panX(e);
  if (e.phase === 'fire') {
    if (!limited('laserF', 80) || !room(4)) return;
    sOsc({ type: 'sawtooth', f0: 1900, f1: 180, dur: 0.4, vol: 0.12, lp: 7000, lp1: 600, q: 6, pan });
    sOsc({ type: 'square', f0: 950, f1: 90, dur: 0.4, vol: 0.06, lp: 3000, lp1: 300, pan, detune: 9 });
    sNoise({ dur: 0.45, vol: 0.12, ftype: 'bandpass', f0: 4000, f1: 500, q: 1.5, pan, rev: 0.3 });
    sOsc({ type: 'sine', f0: 80, f1: 40, dur: 0.3, vol: 0.2 });
  } else {
    if (!limited('laserW', 150) || !room(2)) return;
    sOsc({ type: 'sine', f0: 600, f1: 2400, dur: 0.7, vol: 0.05, a: 0.4, pan });
    sOsc({ type: 'square', f0: 300, f1: 1200, dur: 0.7, vol: 0.02, a: 0.4, lp: 2000, pan });
  }
}

function sfxSplit(e) {
  if (!limited('split', 50) || !room(2)) return;
  const pan = panX(e); const f = rnd(450, 520);
  sOsc({ type: 'sine', f0: f, f1: f * 1.9, dur: 0.09, vol: 0.09, pan: pan - 0.15 });
  sOsc({ type: 'sine', f0: f, f1: f * 0.55, dur: 0.09, vol: 0.09, pan: pan + 0.15 });
}

function sfxElite(e) {
  if (!limited('elite', 300)) return;
  const pan = panX(e);
  // ominous minor-second bell with long room
  sOsc({ type: 'square', f0: hz(-5), dur: 0.9, vol: 0.06, lp: 1600, lp1: 300, pan, rev: 0.6 });
  sOsc({ type: 'square', f0: hz(-4), dur: 0.9, vol: 0.05, lp: 1600, lp1: 300, pan, rev: 0.6 });
  sOsc({ type: 'sine', f0: hz(19), dur: 0.7, vol: 0.05, pan, rev: 0.6 });
}

function sfxEvolve() {
  if (!limited('evolve', 400)) return;
  // big shimmering chord swell + rising sparkle
  [0, 7, 12, 16, 19, 24].forEach((s, i) => sOsc({ type: 'sawtooth', f0: hz(s + 12), dur: 1.4, vol: 0.035, a: 0.25, lp: 1200, lp1: 5000, q: 1.5, detune: (i % 2 ? 1 : -1) * 8, rev: 0.6 }));
  [0, 4, 7, 12, 16, 19, 24, 28].forEach((s, i) => sOsc({ type: 'triangle', f0: hz(s + 36), dur: 0.25, vol: 0.05, at: 0.15 + i * 0.05, pan: (i / 7) * 1.4 - 0.7, rev: 0.5 }));
  sNoise({ dur: 1.2, vol: 0.06, ftype: 'highpass', f0: 4000, f1: 10000, swell: true, rev: 0.5 });
}

function sfxChest(e) {
  if (!limited('chest', 200)) return;
  const pan = panX(e);
  [0, 4, 7, 11, 12, 16].forEach((s, i) => sOsc({ type: 'sine', f0: hz(s + 27), dur: 0.5, vol: 0.06, at: i * 0.06, pan, rev: 0.5 }));
  sOsc({ type: 'triangle', f0: hz(15), f1: hz(27), dur: 0.15, vol: 0.08, pan });
  sNoise({ dur: 0.5, vol: 0.04, ftype: 'highpass', f0: 7000, at: 0.1, rev: 0.5 });
}

function sfxUpgrade() {
  if (!limited('upgrade', 80)) return;
  sOsc({ type: 'triangle', f0: hz(19), dur: 0.16, vol: 0.09, rev: 0.4 });
  sOsc({ type: 'triangle', f0: hz(31), dur: 0.3, vol: 0.09, at: 0.08, rev: 0.4 });
  sOsc({ type: 'sine', f0: hz(43), dur: 0.25, vol: 0.03, at: 0.1, rev: 0.4 });
}

function sfxWave() {
  if (!limited('wave', 800)) return;
  sNoise({ dur: 0.6, vol: 0.12, ftype: 'bandpass', f0: 400, f1: 5000, q: 2, swell: true, rev: 0.4 });
  sOsc({ type: 'triangle', f0: hz(12), f1: hz(24), dur: 0.45, vol: 0.08, a: 0.3, rev: 0.3 });
}

function sfxWin() {
  if (!limited('win', 2000)) return;
  // high sparkle cascade (musicTick adds the big major chord)
  for (let i = 0; i < 12; i++) {
    const s = [0, 4, 7, 11, 12, 16][i % 6] + 24 + Math.floor(i / 6) * 12;
    sOsc({ type: 'triangle', f0: hz(s), dur: 0.35, vol: 0.05, at: 0.3 + i * 0.07, pan: Math.sin(i) * 0.6, rev: 0.6 });
  }
}

function sfxOver() {
  if (!limited('over', 2000)) return;
  [7, 3, 0, -5].forEach((s, i) => sOsc({ type: 'sawtooth', f0: hz(s + 12), f1: hz(s + 11), dur: 0.5, vol: 0.07, at: i * 0.2, lp: 1500, lp1: 300, rev: 0.4 }));
  sOsc({ type: 'sine', f0: 90, f1: 30, dur: 1.4, vol: 0.25, at: 0.6 });
  sNoise({ dur: 1.4, vol: 0.08, ftype: 'lowpass', f0: 1500, f1: 80, at: 0.5, rev: 0.4 });
}

function sfxDeflect(e) {
  if (!limited('deflect', 70) || !room(2)) return;
  const pan = panX(e); const f = e.boss ? rnd(520, 600) : rnd(1300, 1500);
  // dull clank off a shield: detuned squares through a resonant band + a short scrape
  sOsc({ type: 'square', f0: f, f1: f * 0.8, dur: 0.09, vol: 0.05, lp: 2600, lp1: 700, q: 5, pan });
  sNoise({ dur: 0.06, vol: 0.05, ftype: 'bandpass', f0: f * 2, q: 4, pan });
}

function sfxFuse(e) {
  if (!limited('fuse', 120) || !room(3)) return;
  const pan = panX(e);
  // three rising beeps: a countdown you can hear over the fight
  for (let i = 0; i < 3; i++) sOsc({ type: 'square', f0: 880 + i * 220, dur: 0.05, vol: 0.035, at: i * 0.12, lp: 3500, pan });
}

function sfxChain(e) {
  if (!limited('chain', 80) || !room(3)) return;
  const pts = Array.isArray(e.pts) ? e.pts : [];
  const x = pts.length ? pts[pts.length - 1][0] : 240;
  const pan = panX({ x });
  // electric arc: buzzy saw with a fast warble + a crackle
  sOsc({ type: 'sawtooth', f0: 2400, f1: 300, dur: 0.14, vol: 0.05, lp: 6000, lp1: 1200, q: 3, pan, detune: 30 });
  sNoise({ dur: 0.12, vol: 0.07, ftype: 'bandpass', f0: 5000, f1: 1800, q: 3, pan });
}

function sfxBoomer(e) {
  if (!limited('boomer', 90) || !room(1)) return;
  sOsc({ type: 'triangle', f0: 300, f1: 900, dur: 0.18, vol: 0.05, lp: 2400, pan: panX(e), curve: 'lin' });
}

function sfxNova(e) {
  if (!limited('nova', 150) || !room(3)) return;
  const pan = panX(e) * 0.6;
  // expanding ring: whoosh up through a bandpass + a soft sub push
  sNoise({ dur: 0.35, vol: 0.12, ftype: 'bandpass', f0: 300, f1: 4000, q: 1.6, pan, rev: 0.3 });
  sOsc({ type: 'sine', f0: 70, f1: 140, dur: 0.25, vol: 0.18, pan });
  sOsc({ type: 'triangle', f0: hz(24), f1: hz(31), dur: 0.25, vol: 0.04, pan, rev: 0.3 });
}

function sfxZap(e) {
  if (!limited('zap', 110) || !room(2)) return;
  const pan = panX(e);
  sOsc({ type: 'square', f0: 1600, f1: 220, dur: 0.12, vol: 0.05, lp: 5000, lp1: 900, q: 4, pan });
  sNoise({ dur: 0.08, vol: 0.06, ftype: 'highpass', f0: 3500, pan });
}

function sfxHeal(e) {
  if (!limited('heal', 200)) return;
  const pan = panX(e) * 0.5;
  [0, 4, 7, 12].forEach((s, i) => sOsc({ type: 'sine', f0: hz(s + 24), dur: 0.35, vol: 0.06, at: i * 0.06, pan, rev: 0.45 }));
}

function sfxShield(e) {
  if (!limited('shield', 150)) return;
  // aegis ate a hit: glassy shatter instead of the hurt thump
  const pan = panX(e) * 0.5;
  sOsc({ type: 'sine', f0: 2100, f1: 1400, dur: 0.3, vol: 0.08, pan, rev: 0.5 });
  sOsc({ type: 'sine', f0: 2100 * 1.37, f1: 1500, dur: 0.22, vol: 0.05, pan });
  sNoise({ dur: 0.25, vol: 0.1, ftype: 'highpass', f0: 3000, f1: 6000, pan, rev: 0.3 });
  sOsc({ type: 'sine', f0: 110, f1: 60, dur: 0.18, vol: 0.14 });
}

function sfxShieldUp() {
  if (!limited('shieldup', 300)) return;
  sOsc({ type: 'triangle', f0: hz(19), f1: hz(31), dur: 0.22, vol: 0.05, a: 0.06, rev: 0.4, curve: 'lin' });
  sOsc({ type: 'sine', f0: hz(31), dur: 0.3, vol: 0.035, at: 0.18, rev: 0.4 });
}

function sfxRevive(e) {
  if (!limited('revive', 1000)) return;
  const pan = panX(e) * 0.5;
  // phoenix: a rising saw choir and a bright burst
  [0, 7, 12, 16, 19].forEach((s, i) => sOsc({ type: 'sawtooth', f0: hz(s), f1: hz(s + 12), dur: 0.9, vol: 0.035, a: 0.05, lp: 800, lp1: 5000, q: 1.2, detune: i % 2 ? 7 : -7, pan, rev: 0.6 }));
  sNoise({ dur: 0.9, vol: 0.1, ftype: 'bandpass', f0: 500, f1: 7000, q: 1.2, swell: true, rev: 0.5 });
  sOsc({ type: 'sine', f0: 60, f1: 120, dur: 0.5, vol: 0.2, at: 0.8 });
}

function sfxPhase(e) {
  if (!limited('phase', 800)) return;
  // boss changes phase: a heavy downward slam and a crash
  const pan = panX(e) * 0.5;
  sOsc({ type: 'sine', f0: 110, f1: 30, dur: 0.9, vol: 0.4, a: 0.002 });
  sOsc({ type: 'sawtooth', f0: hz(-12), f1: hz(-24), dur: 0.8, vol: 0.1, lp: 2000, lp1: 150, dest: N.hurtShaper, pan });
  sNoise({ dur: 1.0, vol: 0.2, ftype: 'lowpass', f0: 7000, f1: 200, pan, rev: 0.6 });
}

function sfxSummon(e) {
  if (!limited('summon', 250) || !room(2)) return;
  const pan = panX(e);
  sOsc({ type: 'sawtooth', f0: hz(-5), f1: hz(7), dur: 0.4, vol: 0.05, a: 0.15, lp: 500, lp1: 2500, q: 6, pan, rev: 0.4 });
  sOsc({ type: 'sawtooth', f0: hz(-4), f1: hz(8), dur: 0.4, vol: 0.04, a: 0.15, lp: 500, lp1: 2500, q: 6, pan });
}

function sfxFormation(e) {
  if (!limited('formation', 400) || !room(2)) return;
  const side = e.side === 'left' ? -0.7 : e.side === 'right' ? 0.7 : 0;
  // a low warning swell from where they come in
  sNoise({ dur: 0.5, vol: 0.07, ftype: 'bandpass', f0: 200, f1: 1200, q: 3, pan: side, swell: true });
  sOsc({ type: 'square', f0: hz(-5), dur: 0.2, vol: 0.03, at: 0.35, lp: 900, pan: side });
}

function sfxBreather(e) {
  if (!limited('breather', 1000)) return;
  // the arena exhales: a soft falling air sweep
  sNoise({ dur: 1.2, vol: 0.05, ftype: 'lowpass', f0: 3000, f1: 300, rev: 0.5 });
}

const SFX = {
  hit: sfxHit, crit: sfxCrit, block: sfxBlock, reflect: sfxReflect, kill: sfxKill, hurt: sfxHurt,
  level: sfxLevel, shard: sfxShard, boss: sfxBossArrive, enrage: sfxEnrage, explode: sfxExplode,
  laser: sfxLaser, split: sfxSplit, elite: sfxElite, evolve: sfxEvolve, chest: sfxChest,
  upgrade: sfxUpgrade, wave: sfxWave, win: sfxWin, over: sfxOver,
  deflect: sfxDeflect, fuse: sfxFuse, chain: sfxChain, boomer: sfxBoomer, nova: sfxNova, zap: sfxZap,
  heal: sfxHeal, shield: sfxShield, shieldup: sfxShieldUp, revive: sfxRevive, phase: sfxPhase,
  summon: sfxSummon, formation: sfxFormation, breather: sfxBreather,
  aim: (e) => { if (limited('aim', 160) && room(2)) sOsc({ type: 'sawtooth', f0: 110, f1: 330, dur: 0.5, vol: 0.05, a: 0.35, lp: 600, lp1: 3000, q: 6, pan: panX(e) }); },
  shot: (e) => { if (limited('shot', 70) && room(1)) { const f = rnd(560, 680); sOsc({ type: 'sine', f0: f, f1: f * 0.5, dur: 0.1, vol: 0.05, pan: panX(e) }); } },
  ring: (e) => { if (!limited('ring', 120)) return; sOsc({ type: 'sawtooth', f0: 90, f1: 180, dur: 0.4, vol: 0.09, lp: 600, lp1: 2400, q: 4, pan: panX(e) }); sNoise({ dur: 0.4, vol: 0.08, ftype: 'bandpass', f0: 600, f1: 3000, q: 2, pan: panX(e) }); },
};

export function playEvents(events) {
  if (!live() || !events || !events.length) return;
  for (const e of events) {
    const fn = e && SFX[e.type];
    if (!fn) continue;
    try { fn(e); } catch (err) { /* a bad event never breaks the game */ }
  }
}

// ---------------------------------------------------------------- music

// chords: root in semitones from A, intervals
const ch = (root, minor) => ({ root, iv: minor ? [0, 3, 7] : [0, 4, 7] });
const Am = ch(0, 1); const F = ch(-4); const C = ch(3); const G = ch(-2); const E = ch(7); const Dm = ch(5, 1);
const Bb = ch(1); const A = ch(0); const D = ch(5); const Fsm = ch(-3, 1); const Em = ch(7, 1);
const PROG = {
  title: [Am, F, C, G],
  low: [Am, F, C, G],
  high: [Am, F, C, G, Am, F, G, E],
  boss: [Am, Bb, Dm, E],
  over: [Am, F, Dm, Em],
  victory: [A, E, Fsm, D],
};
const BPM = { title: 100, play: 106, boss: 114, over: 92, victory: 96 };
// layer mix per state
function mix(mode, level) {
  if (mode === 'title') return { pad: 0.9, arp: 0.8, bass: 0, kick: 0, snare: 0, hat: 0, lead: 0 };
  if (mode === 'over') return { pad: 0.75, arp: 0, bass: 0, kick: 0, snare: 0, hat: 0, lead: 0 };
  if (mode === 'victory') return { pad: 1, arp: 0.9, bass: 0.6, kick: 0, snare: 0, hat: 0, lead: 0 };
  if (mode === 'boss') return { pad: 0.6, arp: 0, bass: 1, kick: 1.05, snare: 1, hat: 1, lead: level > 1 ? 0.9 : 0.7 };
  return {
    pad: 0.7, bass: 1, kick: 1, snare: 0.9,
    hat: level >= 2 ? 0.6 + 0.1 * level : 0,
    lead: level >= 3 ? 0.55 + 0.12 * (level - 3) : 0,
    arp: level >= 4 ? 0.45 : 0,
  };
}
const PAD_CUT = { title: 900, over: 520, victory: 2600 };

const M = {
  mode: 'title', level: 0, // what is playing
  want: { mode: 'title', level: 0 }, // what the game asks for (applied on the bar)
  bpm: 100, step: 0, bar: 0, nextT: 0, started: false, timer: null,
  chord: Am, muffled: false, fade: 1, lastPhase: null, sting: false, padVoices: [],
};

function wrap(s, lo) { while (s < lo) s += 12; while (s >= lo + 12) s -= 12; return s; }
const sixteenth = () => 60 / M.bpm / 4;

function setLayers(t, tc = 0.35) {
  const m = mix(M.mode, M.level);
  for (const k in N.L) N.L[k].gain.setTargetAtTime(m[k] || 0, t, tc);
  const cut = PAD_CUT[M.mode] || (M.mode === 'boss' ? 2400 + 800 * (M.level - 1) : 1000 + 520 * (M.level - 1));
  N.padF.frequency.setTargetAtTime(cut, t, 0.6);
  N.bassDrive.gain.setTargetAtTime(M.mode === 'boss' ? 2.6 : 1 + 0.12 * M.level, t, 0.2);
  N.delay.delayTime.setTargetAtTime(Math.min(1.9, sixteenth() * 3), t, 0.05);
  if (!(M.level >= 2 && (M.mode === 'play' || M.mode === 'boss'))) {
    N.padGate.gain.cancelScheduledValues(t); N.padGate.gain.setTargetAtTime(1, t, 0.05);
  }
}

function applyWant(t) {
  const w = M.want;
  if (w.mode === M.mode && w.level === M.level) return false;
  const up = w.mode === 'boss' && M.mode !== 'boss' || w.level > M.level;
  M.mode = w.mode; M.level = w.level; M.bpm = BPM[M.mode];
  setLayers(t);
  if (up && (M.mode === 'play' || M.mode === 'boss')) crash(t, 1);
  return true;
}

// restart the pattern right now (entering play, or after the tab was frozen)
function resync(at) { M.nextT = at; M.step = 0; M.bar = 0; }

function schedule() {
  if (!ac || !N || !M.started) return;
  const now = ac.currentTime;
  if (M.nextT < now - 0.25) resync(now + 0.05); // stalled (background tab, suspended)
  const until = now + 0.16;
  while (M.nextT < until) {
    playStep(M.step % 16, M.nextT);
    M.nextT += sixteenth();
    M.step++;
    if (M.step % 16 === 0) M.bar++;
  }
}

function playStep(s, t) {
  if (s === 0) {
    applyWant(t);
    const prog = PROG[M.mode === 'play' ? (M.level >= 3 ? 'high' : 'low') : M.mode];
    M.chord = prog[M.bar % prog.length];
    N.delay.delayTime.setTargetAtTime(Math.min(1.9, sixteenth() * 3), t, 0.05);
  }
  if (!live()) return; // keep time, make no sound
  const m = mix(M.mode, M.level);
  const c = M.chord; const st = sixteenth();
  const play = M.mode === 'play'; const boss = M.mode === 'boss'; const L = M.level;
  const pending = M.want.mode !== M.mode || M.want.level !== M.level;

  // pad: a new chord every bar (title/over/victory: every bar, slower attack)
  if (s === 0 && m.pad > 0) pad(t, c, st * 16, M.mode === 'title' || M.mode === 'over' ? 0.7 : M.mode === 'victory' ? 0.3 : 0.04);
  // trance gate on the pad
  if ((play && L >= 2) || boss) {
    const g = N.padGate.gain;
    g.setValueAtTime(1, t); g.setTargetAtTime(boss || L >= 4 ? 0.12 : 0.3, t + st * 0.55, 0.012);
  }
  // drums
  if (m.kick > 0) {
    if (s % 4 === 0) kick(t, 1);
    if (boss && s === 14 && M.bar % 2 === 1) kick(t, 0.7);
  }
  if (m.snare > 0) {
    if (s === 4 || s === 12) clap(t, 1);
    // fill into a change, or every 4th bar when it is hot
    const fill = (pending && (play || boss)) || ((boss || L >= 5) && M.bar % 4 === 3);
    if (fill && s >= 13) clap(t, 0.35 + 0.15 * (s - 13), true);
  }
  if (m.hat > 0) {
    if (boss || L >= 5) hat(t, s % 4 === 2 ? 0.9 : s % 2 ? 0.35 : 0.55, boss && s % 4 === 2);
    else if (L >= 3) { if (s % 2 === 0) hat(t, s % 4 === 2 ? 0.85 : 0.45, L >= 4 && s % 4 === 2); }
    else if (s % 4 === 2) hat(t, 0.8, false);
  }
  // bass
  if (m.bass > 0) {
    const r = wrap(c.root, -9);
    if (M.mode === 'victory') { if (s % 4 === 0) bass(t, r, st * 3.5, 0.8, 500); }
    else if (boss) {
      const pat = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 1, 0];
      bass(t, r + pat[s], st * 0.85, s % 4 === 0 ? 1 : 0.8, 700, true);
    } else if (L >= 3) {
      const pat = [0, 0, 12, 0, 0, 0, 12, 0, 0, 0, 12, 0, 0, 12, 0, 12];
      bass(t, r + pat[s], st * 0.85, s % 4 === 0 ? 1 : 0.75, 380 + 90 * L);
    } else if (s % 2 === 0) {
      bass(t, r + (s % 4 === 2 ? 12 : 0), st * 1.6, s % 4 === 0 ? 1 : 0.8, 320 + 80 * L);
    }
  }
  // lead arp (16ths) through the delay
  const tones = [...c.iv.map((i) => wrap(c.root + i, 12))].sort((a, b) => a - b);
  tones.push(tones[0] + 12);
  if (m.lead > 0) {
    const pat = boss ? [0, 2, 1, 3, 0, 2, 1, 3, 1, 3, 2, 0, 3, 2, 1, 2] : [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 1, 2, 3, 2];
    lead(t, tones[pat[s]] + 12, st * 0.9, boss ? 0.9 : 0.75, boss);
  }
  // bell arp: slow 8ths on the title and victory, sparkle on top in hot waves
  if (m.arp > 0 && s % 2 === 0) {
    const up = [0, 1, 2, 3, 2, 1, 2, 3];
    const oct = M.mode === 'title' || M.mode === 'victory' ? 12 : 24;
    if (M.mode !== 'play' || s % 4 === 2) bell(t, tones[up[(s / 2) % 8]] + oct, M.mode === 'play' ? 0.5 : 0.8);
  }
}

// ---- music voices
function kick(t, v) {
  const o = ac.createOscillator(); const g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(165, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.95 * v, t + 0.003);
  g.gain.setTargetAtTime(0.0001, t + 0.06, 0.09);
  o.connect(g).connect(N.L.kick); o.start(t); o.stop(t + 0.5);
  // click
  const n = ac.createBufferSource(); n.buffer = noiseBuf;
  const ng = ac.createGain(); const nf = biquad('highpass', 2500);
  ng.gain.setValueAtTime(0.18 * v, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
  n.connect(nf).connect(ng).connect(N.L.kick); n.start(t, Math.random()); n.stop(t + 0.03);
  // pump pad and bass
  const d = N.duck.gain;
  d.setTargetAtTime(0.3, t, 0.005); d.setTargetAtTime(1, t + 0.06, 0.085);
}

function clap(t, v, roll = false) {
  const n = ac.createBufferSource(); n.buffer = noiseBuf;
  const f = biquad('bandpass', roll ? 1800 : 1350, 1.1);
  const g = ac.createGain();
  if (roll) { g.gain.setValueAtTime(0.4 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07); } else {
    // three quick hand slaps then the tail
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) { const s = t + i * 0.011; g.gain.setValueAtTime(0.55 * v, s); g.gain.exponentialRampToValueAtTime(0.06 * v, s + 0.009); }
    g.gain.setValueAtTime(0.45 * v, t + 0.034); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
  }
  n.connect(f).connect(g).connect(N.L.snare);
  const sG = gain(roll ? 0.2 : 0.6); g.connect(sG).connect(N.mRev);
  n.start(t, Math.random()); n.stop(t + 0.3);
  if (!roll) { // body
    const o = ac.createOscillator(); const og = ac.createGain(); o.type = 'triangle';
    o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    og.gain.setValueAtTime(0.22 * v, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(og).connect(N.L.snare); o.start(t); o.stop(t + 0.12);
  }
}

function hat(t, v, open) {
  const n = ac.createBufferSource(); n.buffer = noiseBuf;
  const g = ac.createGain(); const d = open ? 0.2 : 0.035;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16 * v, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  n.connect(g).connect(N.hatHP); n.start(t, Math.random()); n.stop(t + d + 0.02);
}

function crash(t, v) {
  const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
  const f = biquad('highpass', 4200, 0.6); const g = ac.createGain();
  g.gain.setValueAtTime(0.13 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
  n.connect(f).connect(g).connect(N.drums);
  const s = gain(0.5); g.connect(s).connect(N.mRev);
  n.start(t, Math.random()); n.stop(t + 1.85);
}

function bass(t, semi, dur, v, cut, heavy = false) {
  const f = hz(semi);
  const o1 = ac.createOscillator(); const o2 = ac.createOscillator();
  o1.type = 'sawtooth'; o2.type = heavy ? 'sawtooth' : 'square';
  o1.frequency.value = f; o2.frequency.value = f; o2.detune.value = heavy ? 14 : -7;
  const fl = biquad('lowpass', cut, heavy ? 7 : 5);
  fl.frequency.setValueAtTime(cut * (heavy ? 6 : 4.5), t);
  fl.frequency.exponentialRampToValueAtTime(cut, t + Math.min(dur, 0.18));
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.17 * v, t + 0.004);
  g.gain.setValueAtTime(0.15 * v, t + dur * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o1.connect(fl); o2.connect(fl); fl.connect(g).connect(N.bassIn);
  o1.start(t); o2.start(t); o1.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
}

function pad(t, c, dur, attack) {
  const notes = c.iv.map((i) => wrap(c.root + i, 3));
  notes.push(wrap(c.root + c.iv[1], 15));
  const end = t + dur + 0.05; const rel = Math.min(0.5, dur * 0.3);
  for (const s of notes) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.045, t + attack);
    g.gain.setValueAtTime(0.045, end - rel); g.gain.linearRampToValueAtTime(0.0001, end + rel);
    g.connect(N.padF);
    const sG = gain(0.35); g.connect(sG).connect(N.mRev);
    for (const det of [-9, 9]) {
      const o = ac.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = hz(s); o.detune.value = det + rnd(-2, 2);
      o.connect(g); o.start(t); o.stop(end + rel + 0.02);
    }
  }
}

function lead(t, semi, dur, v, heavy) {
  const o = ac.createOscillator(); o.type = heavy ? 'sawtooth' : 'square'; o.frequency.value = hz(semi);
  const fl = biquad('lowpass', 1000, heavy ? 8 : 4);
  const top = M.mode === 'boss' ? 5000 : 2200 + 600 * M.level;
  fl.frequency.setValueAtTime(top, t); fl.frequency.exponentialRampToValueAtTime(500, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06 * v, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(fl).connect(g).connect(N.L.lead);
  const s = gain(0.35); g.connect(s).connect(N.dSend);
  o.start(t); o.stop(t + dur + 0.02);
}

function bell(t, semi, v) {
  const f = hz(semi); const dur = M.mode === 'play' ? 0.35 : 0.9;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07 * v, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const o1 = ac.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
  const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.005;
  const g2 = gain(0.35); o2.connect(g2).connect(g); o1.connect(g);
  g.connect(N.L.arp);
  const s = gain(0.55); g.connect(s).connect(N.dSend);
  const r = gain(0.3); g.connect(r).connect(N.mRev);
  o1.start(t); o2.start(t); o1.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
}

// victory: a bright major resolution sting, then the major pad plays on
function sting(t) {
  for (const [i, s] of [-12, 0, 4, 7, 12, 16, 19].entries()) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.05, t + 0.04);
    g.gain.setTargetAtTime(0.0001, t + 0.9, 0.5);
    const fl = biquad('lowpass', 1200, 1.5);
    fl.frequency.setValueAtTime(800, t); fl.frequency.exponentialRampToValueAtTime(6000, t + 0.3); fl.frequency.exponentialRampToValueAtTime(1500, t + 2.5);
    fl.connect(g).connect(N.music);
    const sG = gain(0.5); g.connect(sG).connect(N.mRev);
    for (const det of [-8, 8]) {
      const o = ac.createOscillator(); o.type = i === 0 ? 'square' : 'sawtooth';
      o.frequency.value = hz(s + 12); o.detune.value = det;
      o.connect(fl); o.start(t); o.stop(t + 3.6);
    }
  }
  kick(t, 1.1); crash(t, 1.3);
}

function stateFor(game, phase) {
  if (phase === 'title' || !game) return { mode: 'title', level: 0 };
  if (phase === 'over' || game.over) return { mode: game.won ? 'victory' : 'over', level: 0 };
  if (game.bossSpawned && game.boss && !game.boss.dead && !game.won) return { mode: 'boss', level: game.boss.angry ? 3 : clamp(Number(game.boss.phase) || 1, 1, 3) };
  return { mode: 'play', level: clamp(Number(game.wave) || 1, 1, 5) };
}

export function musicTick(game, phase) {
  if (!ac || !N) return;
  try {
    const now = ac.currentTime;
    if (!M.started) { M.started = true; M.bpm = BPM.title; resync(now + 0.1); setLayers(now, 0.05); }
    const w = stateFor(game, phase);
    const prev = M.mode;
    M.want = w;
    // big changes happen now; wave changes wait for the bar line
    if (w.mode === 'play' && (prev === 'title' || prev === 'over' || prev === 'victory')) {
      M.mode = w.mode; M.level = w.level; M.bpm = BPM.play; M.sting = false;
      resync(now + 0.06); setLayers(now, 0.08);
    } else if (w.mode === 'over' && prev !== 'over') {
      M.mode = 'over'; M.level = 0; M.bpm = BPM.over;
      setLayers(now, 0.5); resync(now + 1.2);
    } else if (w.mode === 'victory' && prev !== 'victory') {
      M.mode = 'victory'; M.level = 0; M.bpm = BPM.victory;
      setLayers(now, 0.3);
      if (!M.sting && live()) sting(now + 0.05);
      M.sting = true;
      resync(now + 2.6);
    } else if (w.mode === 'title' && prev !== 'title') {
      M.mode = 'title'; M.level = 0; M.bpm = BPM.title; setLayers(now, 0.6); resync(now + 0.6);
    }
    // muffle while the pick modal is up
    const muff = phase === 'pick';
    if (muff !== M.muffled) {
      M.muffled = muff;
      const f = muff ? 480 : 20000;
      N.muffle.frequency.setTargetAtTime(f, now, muff ? 0.06 : 0.12);
      N.mRevMuffle.frequency.setTargetAtTime(f, now, 0.08);
    }
    // overall music level: a bit lower when muffled, low after a loss
    const fade = M.mode === 'over' ? 0.55 : muff ? 0.75 : 1;
    if (fade !== M.fade) { M.fade = fade; N.musicFade.gain.setTargetAtTime(fade, now, M.mode === 'over' ? 1.5 : 0.15); }
    if (ac.state === 'running') schedule();
  } catch (e) { /* never break the frame loop */ }
}
