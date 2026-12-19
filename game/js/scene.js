// The play area: neon synthwave vector shapes drawn in code at the device's full resolution.
// It only draws. The game hands it its state (draw) and events (handle).
// Layers: cached starfield + nebula (parallax), a rippling grid with color pulses, glowing
// shapes (additive), blade ribbons, sparks and line shards, then bloom, chroma, vignette.
// Speed: enemies, shots and shards are pre-rendered glow sprites (vector drawn once per
// zoom level), particles are batched into one stroke per color, no shadowBlur per frame.
import { ARENA, NEON, ENEMIES, RULES } from './data.js';
import { drawEnemyExtra, drawShotExtra, drawHazard } from './shapes.js';

const TAU = Math.PI * 2;
const GRID = 20;
const VS = 1.3; // shapes draw a bit bigger than their hit circles, so they read
// kinds with their own sprite here (others go to shapes.js first, then a generic sprite)
const KNOWN = new Set(['drone', 'dart', 'brute', 'ram', 'spitter', 'prism', 'mote', 'splitter', 'splitling', 'warden', 'bomber', 'sniper']);
const GOLD = NEON.gold || '#ffd36a';
const ROT = 32; // rotation steps for enemy sprites

// ---------- color helpers ----------
const rgbCache = new Map();
function rgb(hex) {
  let v = rgbCache.get(hex);
  if (!v) { const n = parseInt(hex.slice(1, 7), 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; rgbCache.set(hex, v); }
  return v;
}
const rgba = (hex, a) => { const [r, g, b] = rgb(hex); return `rgba(${r},${g},${b},${a})`; };
function mixHex(h1, h2, t) {
  const a = rgb(h1); const b = rgb(h2);
  const m = (i) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `#${((1 << 24) + (m(0) << 16) + (m(1) << 8) + m(2)).toString(16).slice(1)}`;
}
const hot = (hex) => mixHex(hex, '#ffffff', 0.6);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOutBack = (x) => { const c1 = 1.7; const c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; };
const enemyColor = (kind) => NEON[(ENEMIES[kind] || {}).color] || NEON.white;
function prng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// Outlines (unit radius, facing +x). Used for sprites and for the death shatter.
const HEX = [0, 1, 2, 3, 4, 5].map((i) => [Math.cos((i * TAU) / 6), Math.sin((i * TAU) / 6)]);
const SHAPES = {
  drone: [[1, 0], [0, -1], [-1, 0], [0, 1]],
  dart: [[1.8, 0], [-1, -1], [-0.4, 0], [-1, 1]],
  brute: HEX,
  ram: [[1.6, 0], [-1, -0.9], [-0.6, 0], [-1, 0.9]],
  spitter: [[1.3, 0], [-1, -1], [-1, 1]],
  mote: [[1.5, 0], [-0.8, -0.95], [-0.8, 0.95]],
  splitter: [[0.9, -0.9], [0.9, 0.9], [-0.9, 0.9], [-0.9, -0.9]],
  splitling: [[1.5, 0], [-0.9, -0.9], [-0.9, 0.9]],
  warden: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.cos(((i + 0.5) * TAU) / 8) * 0.8, Math.sin(((i + 0.5) * TAU) / 8) * 0.8]),
  bomber: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => { const r = i % 2 ? 0.7 : 1.1; return [Math.cos((i * TAU) / 10) * r, Math.sin((i * TAU) / 10) * r]; }),
  sniper: [[2, 0], [-0.5, -0.75], [-1, 0], [-0.5, 0.75]],
  generic: [0, 1, 2, 3, 4].map((i) => [Math.cos((i * TAU) / 5), Math.sin((i * TAU) / 5)]),
};
const KNIGHT = [[10, 0], [-2, -7], [-6, -6], [-3.5, 0], [-6, 6], [-2, 7]];

function polyPath(x, pts, s = 1, ox = 0, oy = 0) {
  x.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const px = ox + pts[i][0] * s; const py = oy + pts[i][1] * s;
    if (i) x.lineTo(px, py); else x.moveTo(px, py);
  }
  x.closePath();
}

// Layered neon on the current path: wide faint halo, mid glow, color core, hot white center.
function neon(x, col, lw, fillA = 0, glow = 1) {
  x.lineJoin = 'round'; x.lineCap = 'round';
  if (fillA) { x.globalAlpha = fillA; x.fillStyle = col; x.fill(); }
  x.strokeStyle = col;
  x.globalAlpha = 0.07 * glow; x.lineWidth = lw * 6; x.stroke();
  x.globalAlpha = 0.16 * glow; x.lineWidth = lw * 2.8; x.stroke();
  x.globalAlpha = 1; x.lineWidth = lw; x.stroke();
  x.globalAlpha = 0.9; x.strokeStyle = hot(col); x.lineWidth = lw * 0.42; x.stroke();
  x.globalAlpha = 1;
}

export class Scene {
  // opts.domBloom (default on when the canvas is in the page): the bloom layer is a small
  // canvas laid over the scene and blended by the browser (plus-lighter), not in the canvas.
  constructor(canvas, floatersEl, opts = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    if (typeof window !== 'undefined' && !window.__scene) window.__scene = this; // for perf checks
    this.floatersEl = floatersEl;
    this.bloom = document.createElement('canvas');
    this.bctx = this.bloom.getContext('2d');
    this.canFilter = 'filter' in this.bctx;
    this.domBloom = opts.domBloom ?? !!(canvas.parentNode && typeof CSS !== 'undefined' && (CSS.supports('mix-blend-mode', 'plus-lighter') || CSS.supports('mix-blend-mode', 'screen')));
    if (this.domBloom) {
      const st = this.bloom.style;
      st.position = 'absolute'; st.left = '0'; st.top = '0'; st.width = '100%'; st.height = '100%';
      st.pointerEvents = 'none'; st.opacity = '0.85';
      st.mixBlendMode = CSS.supports('mix-blend-mode', 'plus-lighter') ? 'plus-lighter' : 'screen';
      this.bloom.className = 'bloom';
      canvas.parentNode.insertBefore(this.bloom, canvas.nextSibling);
    }
    this.k = 1; // canvas pixels per arena unit
    this.css = 1; // css pixels per arena unit
    this.ox = 0; this.oy = 0; // world offset in canvas pixels (shake)
    this.t = 0;
    this.mode = 'title';
    this.sprites = new Map();
    this.trails = []; // kept for main.js (it clears it on start)
    this.resetFx();
    // grid points that ripple: offset + velocity from rest
    this.gw = Math.floor(ARENA.w / GRID) + 1;
    this.gh = Math.floor(ARENA.h / GRID) + 1;
    this.gpts = [];
    for (let j = 0; j < this.gh; j++) for (let i = 0; i < this.gw; i++) this.gpts.push({ ox: 0, oy: 0, vx: 0, vy: 0 });
  }

  resetFx() {
    this.sparks = []; this.frags = []; this.rings = []; this.flares = []; this.pulses = [];
    this.warps = []; this.ghosts = []; this.beams = []; this.timers = []; this.bolts = [];
    this.orbHist = []; this.unA = 0; this.lastRawA = null; this.bladeHist = [];
    this.birth = new WeakMap();
    this.shake = 0; this.flash = 0; this.flashCol = '#fff0ff'; this.chroma = 0;
    this.hitStop = 0; // seconds: main.js may pause the rules while this is > 0
    this.bossMix = 0; this.bossIntro = 0; this.knightDead = false; this.lowHp = 0;
    this.lastP = { x: ARENA.w / 2, y: ARENA.h / 2 };
    this.started = this.t;
  }

  resize(cssW, cssH) {
    // device resolution, but at most 2048 px wide (keeps big retina screens fast)
    this.cssW = cssW; this.cssH = cssH;
    const dpr = Math.min(2, window.devicePixelRatio || 1, 2048 / Math.max(1, cssW)) * (this.quality || 1);
    this.css = cssW / ARENA.w;
    this.setSize(Math.round(cssW * dpr), Math.round(cssH * dpr));
  }

  // Canvas size in device pixels. Rebuilds the cached layers.
  setSize(w, h) {
    this.cv.width = w; this.cv.height = h;
    this.k = w / ARENA.w;
    this.bloom.width = Math.max(1, Math.round(w / 4));
    this.bloom.height = Math.max(1, Math.round(h / 4));
    this.sprites.clear();
    this.buildLayers();
  }

  buildLayers() {
    const W = this.cv.width; const H = this.cv.height;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; };
    // background: field, nebula, stars, a horizon glow. 8% bigger than the view for parallax.
    const bw = Math.round(W * 1.08); const bh = Math.round(H * 1.08);
    this.bg = mk(bw, bh);
    const b = this.bg.getContext('2d');
    const g = b.createRadialGradient(bw / 2, bh * 0.55, 0, bw / 2, bh * 0.55, bw * 0.7);
    g.addColorStop(0, '#170a33'); g.addColorStop(0.55, NEON.bg1); g.addColorStop(1, NEON.bg0);
    b.fillStyle = g; b.fillRect(0, 0, bw, bh);
    const r = prng(7);
    b.globalCompositeOperation = 'lighter';
    const neb = [NEON.violet, NEON.cyan, NEON.pink, NEON.violet, NEON.magenta, '#2a5bff'];
    for (let i = 0; i < 9; i++) {
      const x = r() * bw; const y = r() * bh; const rr = (0.15 + r() * 0.3) * bw;
      const ng = b.createRadialGradient(x, y, 0, x, y, rr);
      ng.addColorStop(0, rgba(neb[i % neb.length], 0.07 + r() * 0.05)); ng.addColorStop(1, rgba(neb[i % neb.length], 0));
      b.fillStyle = ng; b.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    for (let i = 0; i < 320; i++) {
      const x = r() * bw; const y = r() * bh; const s = (r() < 0.9 ? 0.6 : 1.4) * Math.max(1, W / 900);
      b.globalAlpha = 0.15 + r() * 0.55;
      b.fillStyle = r() < 0.2 ? NEON.cyan : r() < 0.3 ? NEON.pink : NEON.white;
      b.fillRect(x, y, s, s);
    }
    b.globalAlpha = 1;
    const hz = b.createLinearGradient(0, bh, 0, bh * 0.6);
    hz.addColorStop(0, rgba(NEON.pink, 0.1)); hz.addColorStop(1, rgba(NEON.pink, 0));
    b.fillStyle = hz; b.fillRect(0, bh * 0.6, bw, bh * 0.4);
    const tz = b.createLinearGradient(0, 0, 0, bh * 0.3);
    tz.addColorStop(0, rgba(NEON.cyan, 0.08)); tz.addColorStop(1, rgba(NEON.cyan, 0));
    b.fillStyle = tz; b.fillRect(0, 0, bw, bh * 0.3);
    this.bgStars = [];
    for (let i = 0; i < 40; i++) this.bgStars.push({ x: r(), y: r(), s: 0.6 + r() * 1.2, ph: r() * TAU, c: r() < 0.5 ? NEON.white : NEON.cyan });
    // vignette with faint scanlines
    const vg = (col) => {
      const c = mk(W, H); const x = c.getContext('2d');
      const v = x.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, W * 0.62);
      v.addColorStop(0, rgba(col, 0)); v.addColorStop(1, rgba(col, col === '#000000' ? 0.6 : 0.85));
      x.fillStyle = v; x.fillRect(0, 0, W, H);
      return c;
    };
    this.vig = vg('#000000');
    const vx = this.vig.getContext('2d');
    vx.fillStyle = 'rgba(0,0,0,0.12)';
    const step = Math.max(2, Math.round(H / 240));
    for (let y = 0; y < H; y += step * 2) vx.fillRect(0, y, W, step);
    // arena border and corner brackets live in the overlay layer
    vx.setTransform(this.k, 0, 0, this.k, 0, 0);
    vx.globalCompositeOperation = 'lighter';
    this.drawBorder(vx);
    vx.setTransform(1, 0, 0, 1, 0, 0);
    this.redVig = vg(NEON.red);
    this.tmp = mk(W, H);
  }

  // ---------- sprites (vector drawn once per zoom) ----------
  sprite(key, radius, draw) {
    const full = `${key}@${this.k.toFixed(3)}`;
    let s = this.sprites.get(full);
    if (s) return s;
    const k = this.k; const half = Math.ceil(radius * k + 2);
    const cv = document.createElement('canvas'); cv.width = half * 2; cv.height = half * 2;
    const x = cv.getContext('2d');
    x.setTransform(k, 0, 0, k, half, half);
    draw(x, k);
    s = { cv, half };
    this.sprites.set(full, s);
    return s;
  }

  dotSprite(col) {
    return this.sprite(`dot${col}`, 8, (x) => {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 8);
      g.addColorStop(0, rgba('#ffffff', 0.95)); g.addColorStop(0.12, rgba(hot(col), 0.8));
      g.addColorStop(0.35, rgba(col, 0.32)); g.addColorStop(1, rgba(col, 0));
      x.fillStyle = g; x.fillRect(-8, -8, 16, 16);
    });
  }

  // ai: rotation step (0..ROT-1). Pre-rotated so the per-frame blit is a plain copy.
  enemySprite(kind, variant, ai = 0) {
    const d = ENEMIES[kind] || { r: 6 };
    const R = d.r * VS;
    return this.sprite(`e:${kind}:${variant}:${ai}`, R * (kind === 'dart' ? 1.95 : 1.7) + 3, (x, k) => {
      if (ai) x.rotate((ai * TAU) / ROT);
      const white = variant === 'w';
      const col = white ? NEON.white : enemyColor(kind);
      const pts = SHAPES[kind] || SHAPES.generic;
      // soft body glow
      const bg = x.createRadialGradient(0, 0, 0, 0, 0, R * 1.6);
      bg.addColorStop(0, rgba(col, white ? 0.12 : 0.1)); bg.addColorStop(1, rgba(col, 0));
      x.fillStyle = bg; x.fillRect(-R * 1.6, -R * 1.6, R * 3.2, R * 3.2);
      const lw = kind === 'brute' ? 1.5 : 1.15;
      const fillA = white ? 0.18 : variant === 'aim' ? 0.4 : kind === 'dart' ? 0.14 : 0.1;
      polyPath(x, pts, R);
      neon(x, col, lw, fillA);
      x.strokeStyle = hot(col); x.lineCap = 'round';
      if (kind === 'drone') {
        polyPath(x, SHAPES.drone, R * 0.5); x.globalAlpha = 0.5; x.lineWidth = 0.6; x.stroke();
      } else if (kind === 'dart') {
        x.globalAlpha = 0.9; x.lineWidth = 0.6; x.beginPath(); x.moveTo(R * 1.6, 0); x.lineTo(-R * 0.4, 0); x.stroke();
      } else if (kind === 'brute') {
        polyPath(x, HEX, R * 0.55); x.globalAlpha = 0.6; x.lineWidth = 0.8; x.strokeStyle = col; x.stroke();
        x.globalAlpha = 1; x.lineWidth = 1.3;
        x.beginPath(); x.moveTo(R * 0.8, -R * 0.5); x.lineTo(R * 1.5, -R * 0.3); x.moveTo(R * 0.8, R * 0.5); x.lineTo(R * 1.5, R * 0.3);
        neon(x, col, 1.1);
      } else if (kind === 'ram') {
        x.globalAlpha = 0.95; x.lineWidth = 0.7; x.beginPath(); x.moveTo(R * 1.6, 0); x.lineTo(R * 0.1, 0); x.stroke();
        x.beginPath(); x.moveTo(-R * 0.2, -R * 0.45); x.lineTo(R * 0.5, 0); x.lineTo(-R * 0.2, R * 0.45); x.globalAlpha = 0.6; x.stroke();
      } else if (kind === 'spitter') {
        x.beginPath(); x.arc(-R * 0.15, 0, R * 0.42, 0, TAU); neon(x, col, 0.8);
      } else if (kind === 'splitter') {
        x.globalAlpha = 0.7; x.lineWidth = 0.6; x.beginPath(); x.moveTo(-R * 0.9, 0); x.lineTo(R * 0.9, 0); x.moveTo(0, -R * 0.9); x.lineTo(0, R * 0.9); x.stroke();
      } else if (kind === 'warden') {
        const arc = RULES.shieldArc || 0.9;
        x.beginPath(); x.arc(0, 0, R * 1.3, -arc, arc); neon(x, col, 1.6);
        x.beginPath(); x.arc(0, 0, R * 1.3, -arc * 0.6, arc * 0.6); x.strokeStyle = '#ffffff'; x.lineWidth = 0.5; x.globalAlpha = 0.9; x.stroke();
      } else if (kind === 'bomber') {
        x.beginPath(); x.arc(0, 0, R * 0.4, 0, TAU); x.globalAlpha = 0.35; x.fillStyle = col; x.fill();
      } else if (kind === 'sniper') {
        x.globalAlpha = 0.9; x.lineWidth = 0.5; x.beginPath(); x.moveTo(R * 2, 0); x.lineTo(-R * 0.6, 0); x.stroke();
        x.beginPath(); x.arc(R * 0.2, 0, R * 0.35, 0, TAU); x.lineWidth = 0.6; x.stroke();
      }
      // eye
      if (!['spitter', 'splitter', 'bomber', 'warden', 'sniper'].includes(kind)) {
        const ex = kind === 'dart' ? R * 0.6 : R * 0.35;
        x.globalAlpha = 1; x.fillStyle = '#ffffff';
        x.beginPath(); x.arc(ex, 0, kind === 'brute' ? 1.8 : kind === 'mote' || kind === 'splitling' ? 0.8 : 1.2, 0, TAU); x.fill();
      }
      x.globalAlpha = 1;
    });
  }

  shotSprite(col) {
    return this.sprite(`shot${col}`, 9, (x) => {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 9);
      g.addColorStop(0, rgba(col, 0.55)); g.addColorStop(0.4, rgba(col, 0.2)); g.addColorStop(1, rgba(col, 0));
      x.fillStyle = g; x.fillRect(-9, -9, 18, 18);
      x.beginPath(); x.arc(0, 0, 3.2, 0, TAU); neon(x, col, 0.9, 0.35);
      x.beginPath(); x.arc(0, 0, 1.7, 0, TAU); x.fillStyle = '#ffffff'; x.fill();
    });
  }

  shardSprite(ai = 0) {
    return this.sprite(`shard${ai}`, 7, (x) => {
      x.rotate((ai * TAU) / 16);
      const col = NEON.yellow;
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 7);
      g.addColorStop(0, rgba(col, 0.5)); g.addColorStop(1, rgba(col, 0));
      x.fillStyle = g; x.fillRect(-7, -7, 14, 14);
      polyPath(x, [[0, -3.2], [2, 0], [0, 3.2], [-2, 0]]);
      neon(x, col, 0.7, 0.55);
      x.beginPath(); x.moveTo(0, -2); x.lineTo(0, 2); x.strokeStyle = '#ffffff'; x.lineWidth = 0.4; x.stroke();
    });
  }

  // ---------- transforms ----------
  world() { this.ctx.setTransform(this.k, 0, 0, this.k, this.ox, this.oy); }

  blit(s, x, y, a = 0, sc = 1, alpha = 1) {
    const c = this.ctx; const cs = Math.cos(a) * sc; const sn = Math.sin(a) * sc;
    c.setTransform(cs, sn, -sn, cs, x * this.k + this.ox, y * this.k + this.oy);
    c.globalAlpha = alpha;
    c.drawImage(s.cv, -s.half, -s.half);
  }

  // an enemy sprite at a world angle: pre-rotated copy, no resampling (fast in software raster)
  blitRot(kind, variant, x, y, a, sc = 1, alpha = 1) {
    if (sc !== 1) { this.blit(this.enemySprite(kind, variant, 0), x, y, a, sc, alpha); return; }
    let ai = Math.round((a / TAU) * ROT) % ROT; if (ai < 0) ai += ROT;
    const s = this.enemySprite(kind, variant, ai);
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = alpha;
    c.drawImage(s.cv, Math.round(x * this.k + this.ox - s.half), Math.round(y * this.k + this.oy - s.half));
  }

  dot(col, x, y, r, alpha = 1) {
    const s = this.dotSprite(col); const c = this.ctx;
    const px = r * this.k; const sc = px / (8 * this.k);
    c.setTransform(sc, 0, 0, sc, x * this.k + this.ox, y * this.k + this.oy);
    c.globalAlpha = alpha;
    c.drawImage(s.cv, -s.half, -s.half);
  }

  // ---------- effects from game events ----------
  handle(events, game) {
    if (game && game !== this.lastGame) { this.lastGame = game; this.resetFx(); }
    for (const e of events) {
      try { this.handleOne(e, game); } catch (err) { /* an effect must never break the game */ void err; }
    }
  }

  handleOne(e, game) {
    const p = game ? game.p : { x: ARENA.w / 2, y: ARENA.h / 2 };
    switch (e.type) {
      case 'hit': {
        const col = e.wide ? NEON.magenta : NEON.cyan;
        const a = Math.atan2(e.y - p.y, e.x - p.x);
        const big = (e.wide && e.dmg >= 14) || e.crit;
        this.burstDir(e.x, e.y, a, 0.9, e.wide ? 7 : 4, col, e.wide ? 150 : 100);
        if (big) this.burstDir(e.x, e.y, a, 0.5, 3, NEON.white, 120);
        if (big || this.flares.length < 24) this.flares.push({ x: e.x, y: e.y, life: big ? 0.16 : 0.1, max: big ? 0.16 : 0.1, size: big ? 13 : 6, color: col, rays: big, a });
        this.float(e.x, e.y - 8, `${e.dmg}`, e.crit ? 'crit' : e.wide ? 'big' : '');
        this.push(e.x, e.y, e.wide ? 6 : 3, 40);
        if (big || e.kind === 'prism') { this.hitStop = Math.max(this.hitStop, 0.035); this.shake = Math.max(this.shake, 2); }
        break;
      }
      case 'kill': this.killFx(e); break;
      case 'hurt': {
        this.burst(p.x, p.y, 30, NEON.red, 170);
        this.burst(p.x, p.y, 10, NEON.white, 120);
        this.ring(p.x, p.y, 4, 220, 0.5, NEON.red, 2.2);
        this.pulse(p.x, p.y, NEON.red, 260, 0.7);
        this.push(p.x, p.y, 26, 90);
        this.shake = 7; this.chroma = Math.max(this.chroma, 0.6);
        this.flash = 0.22; this.flashCol = '#ff3d5a';
        this.float(p.x, p.y - 14, '-1', 'hurt');
        break;
      }
      case 'block': case 'reflect': {
        const col = e.type === 'reflect' ? NEON.white : NEON.cyan;
        this.burst(e.x, e.y, 8, col, 110);
        this.ring(e.x, e.y, 1, 70, 0.25, NEON.cyan, 1.2);
        this.flares.push({ x: e.x, y: e.y, life: 0.15, max: 0.15, size: 8, color: NEON.cyan, rays: true, a: 0.6 });
        if (e.type === 'reflect') this.ring(e.x, e.y, 2, 110, 0.3, NEON.magenta, 1);
        break;
      }
      case 'shot': this.flares.push({ x: e.x, y: e.y, life: 0.12, max: 0.12, size: 6, color: NEON[e.color] || NEON.green }); break;
      case 'aim': {
        const en = game && game.enemies.find((x) => x.id === e.id);
        if (en) { this.ring(en.x, en.y, 16, -40, 0.35, NEON.red, 1.2); this.flares.push({ x: en.x, y: en.y, life: 0.25, max: 0.25, size: 10, color: NEON.red }); }
        break;
      }
      case 'boss': this.bossArrive(); break;
      case 'ring': case 'enrage': {
        const col = e.type === 'enrage' ? NEON.red : NEON.violet;
        this.ring(e.x, e.y, 18, 150, 0.55, col, 2);
        this.pulse(e.x, e.y, col, 240, 1);
        this.push(e.x, e.y, 18, 120);
        if (e.type === 'enrage') {
          this.shake = 9; this.flash = 0.6; this.flashCol = NEON.red; this.chroma = 1;
          this.ring(e.x, e.y, 10, 260, 0.9, NEON.red, 3);
          this.burst(e.x, e.y, 60, NEON.red, 220);
        }
        break;
      }
      case 'level': {
        this.ring(p.x, p.y, 6, 260, 0.7, NEON.yellow, 3);
        this.later(0.08, () => this.ring(this.lastP.x, this.lastP.y, 4, 180, 0.6, NEON.white, 1.2));
        this.pulse(p.x, p.y, NEON.yellow, 300, 1.1);
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * TAU;
          this.sparks.push({ x: p.x + Math.cos(a) * 8, y: p.y + Math.sin(a) * 8, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 30, life: 0.7, max: 0.7, color: i % 2 ? NEON.yellow : NEON.white, w: 1.2 });
        }
        this.push(p.x, p.y, 24, 170);
        this.flash = Math.max(this.flash, 0.25); this.flashCol = NEON.yellow;
        break;
      }
      case 'upgrade': case 'evolve': {
        const big = e.type === 'evolve';
        this.ring(p.x, p.y, 4, big ? 300 : 160, big ? 0.9 : 0.5, NEON.cyan, big ? 3 : 1.6);
        this.ring(p.x, p.y, 2, big ? 220 : 110, big ? 0.9 : 0.5, NEON.magenta, big ? 2.4 : 1.2);
        this.flares.push({ x: p.x, y: p.y, life: big ? 0.6 : 0.35, max: big ? 0.6 : 0.35, size: big ? 46 : 22, color: NEON.magenta, rays: true, a: 0 });
        if (big) { this.chroma = 1; this.flash = 0.5; this.flashCol = NEON.magenta; this.pulse(p.x, p.y, NEON.magenta, 340, 1.3); this.burst(p.x, p.y, 50, NEON.cyan, 220); }
        break;
      }
      case 'wave': this.pulse(ARENA.w / 2, ARENA.h / 2, NEON.cyan, 280, 1.4); this.push(ARENA.w / 2, ARENA.h / 2, 10, 300); break;
      case 'shard': this.ring(p.x, p.y, 3, 50, 0.18, NEON.yellow, 0.8); break;
      case 'over': if (game && !game.won) this.knightDown(p); break;
      case 'win': this.flash = 1; this.flashCol = '#ffffff'; break;
      case 'explode': {
        const r = e.r || 30;
        this.flares.push({ x: e.x, y: e.y, life: 0.3, max: 0.3, size: r * 0.9, color: NEON.orange, rays: true, a: Math.random() });
        this.ring(e.x, e.y, r * 0.2, r * 4, 0.3, NEON.orange, 3);
        this.ring(e.x, e.y, 2, r * 2.6, 0.4, NEON.yellow, 1.2);
        this.burst(e.x, e.y, 24, NEON.orange, 200); this.burst(e.x, e.y, 6, NEON.yellow, 140);
        this.pulse(e.x, e.y, NEON.orange, 220, 0.8);
        this.push(e.x, e.y, 30, r * 2.5);
        this.shake = Math.max(this.shake, 4);
        break;
      }
      case 'laser': {
        const col = e.boss ? NEON.magenta : NEON.azure || NEON.red;
        const a = e.a || 0; const sx = e.x + Math.cos(a) * 12; const sy = e.y + Math.sin(a) * 12;
        if (e.phase === 'fire') {
          this.beams.push({ x: sx, y: sy, a, len: e.len || 560, phase: 'fire', life: 0.12, max: 0.12, color: '#ffffff' });
          this.flares.push({ x: sx, y: sy, life: 0.25, max: 0.25, size: 16, color: col, rays: true, a });
          this.shake = Math.max(this.shake, e.boss ? 4 : 2);
          for (let i = 0; i < 12; i++) {
            const d = Math.random() * Math.min(300, e.len || 300);
            this.burstDir(sx + Math.cos(a) * d, sy + Math.sin(a) * d, a + (Math.PI / 2) * (Math.random() < 0.5 ? 1 : -1), 0.5, 1, col, 90);
          }
        } else {
          this.ring(sx, sy, 10, -20, 0.3, col, 1);
        }
        break;
      }
      case 'split': {
        const col = e.kind ? enemyColor(e.kind) : NEON.green;
        this.ring(e.x, e.y, 2, 90, 0.3, col, 1.4); this.burst(e.x, e.y, 12, col, 120); break;
      }
      case 'elite': {
        this.ring(e.x, e.y, 30, -60, 0.5, GOLD, 2); this.ring(e.x, e.y, 4, 120, 0.5, GOLD, 1.2);
        this.flares.push({ x: e.x, y: e.y, life: 0.5, max: 0.5, size: 20, color: GOLD, rays: true, a: 0.3 });
        break;
      }
      case 'chest': {
        this.beams.push({ x: e.x, y: e.y, a: -Math.PI / 2, len: 300, phase: 'pillar', life: 0.9, max: 0.9, color: GOLD });
        this.ring(e.x, e.y, 4, 160, 0.6, GOLD, 2.4); this.burst(e.x, e.y, 30, GOLD, 160);
        this.pulse(e.x, e.y, GOLD, 220, 0.9);
        break;
      }
      case 'crit': {
        this.flares.push({ x: e.x, y: e.y, life: 0.22, max: 0.22, size: 22, color: NEON.white, rays: true, a: Math.random() });
        this.ring(e.x, e.y, 3, 140, 0.25, NEON.white, 1.6);
        this.hitStop = Math.max(this.hitStop, 0.05); this.shake = Math.max(this.shake, 3);
        break;
      }
      case 'deflect': {
        this.burst(e.x, e.y, 8, NEON.ice || NEON.white, 120);
        this.flares.push({ x: e.x, y: e.y, life: 0.14, max: 0.14, size: 9, color: NEON.white, rays: true, a: Math.atan2(e.y - p.y, e.x - p.x) });
        this.ring(e.x, e.y, 2, 60, 0.2, NEON.ice || NEON.cyan, 1);
        break;
      }
      case 'fuse': this.ring(e.x, e.y, (e.r || 30) * 1.3, -(e.r || 30), 0.5, NEON.coral || NEON.orange, 1.2); break;
      case 'chain': if (e.pts && e.pts.length > 1) { this.bolt(e.pts, NEON.cyan); for (const q of e.pts) this.flares.push({ x: q[0], y: q[1], life: 0.15, max: 0.15, size: 6, color: NEON.cyan }); } break;
      case 'zap': {
        const r = e.r || 20; const pts = [];
        for (let i = 0; i <= 10; i++) { const a = (i / 10) * TAU; pts.push([e.x + Math.cos(a) * r, e.y + Math.sin(a) * r]); }
        this.bolt(pts, NEON.yellow, 0.2);
        this.flares.push({ x: e.x, y: e.y, life: 0.2, max: 0.2, size: r * 0.8, color: NEON.yellow });
        break;
      }
      case 'nova': {
        const r = e.r || 60;
        this.ring(e.x, e.y, 6, r * 2.6, 0.45, NEON.cyan, 2.6); this.ring(e.x, e.y, 2, r * 1.8, 0.45, NEON.white, 1);
        this.pulse(e.x, e.y, NEON.cyan, r * 2.5, 0.6); this.push(e.x, e.y, 24, r * 1.4);
        this.burst(e.x, e.y, 30, NEON.cyan, 200); this.shake = Math.max(this.shake, 4);
        break;
      }
      case 'boomer': this.flares.push({ x: e.x, y: e.y, life: 0.15, max: 0.15, size: 8, color: NEON.cyan }); break;
      case 'heal': {
        const x = e.x ?? p.x; const y = e.y ?? p.y;
        this.ring(x, y, 4, 60, 0.5, NEON.green, 1.4);
        for (let i = 0; i < 14; i++) { const a = Math.random() * TAU; this.sparks.push({ x: x + Math.cos(a) * 8, y: y + Math.sin(a) * 8, vx: 0, vy: -30 - Math.random() * 30, life: 0.6, max: 0.6, color: NEON.green, w: 1.2 }); }
        this.float(x, y - 14, '+1', '');
        break;
      }
      case 'shield': {
        const x = e.x ?? p.x; const y = e.y ?? p.y;
        this.ring(x, y, 10, 160, 0.5, NEON.cyan, 2.6); this.burst(x, y, 30, NEON.cyan, 180);
        this.flares.push({ x, y, life: 0.3, max: 0.3, size: 28, color: NEON.cyan, rays: true, a: 0 });
        this.flash = 0.3; this.flashCol = NEON.cyan; this.shake = Math.max(this.shake, 4);
        break;
      }
      case 'shieldup': this.ring(p.x, p.y, 24, -30, 0.5, NEON.cyan, 1.4); break;
      case 'revive': {
        const x = e.x ?? p.x; const y = e.y ?? p.y;
        this.knightDead = false;
        this.flares.push({ x, y, life: 0.9, max: 0.9, size: 70, color: GOLD, rays: true, a: 0 });
        this.ring(x, y, 4, 320, 1, GOLD, 3); this.ring(x, y, 2, 200, 1, NEON.white, 1.4);
        this.pulse(x, y, GOLD, 320, 1.5); this.push(x, y, 40, 220);
        this.burst(x, y, 60, GOLD, 220); this.flash = 0.8; this.flashCol = GOLD; this.chroma = 1;
        break;
      }
      case 'phase': {
        const b = game && (game.boss || game.enemies.find((x) => x.kind === 'prism'));
        const x = b ? b.x : ARENA.w / 2; const y = b ? b.y : 40;
        this.chroma = 1.2; this.flash = 0.6; this.flashCol = e.n >= 3 ? NEON.red : NEON.magenta; this.shake = 10;
        this.shatter(x, y, HEX, 26, NEON.violet, Math.random() * TAU, 200);
        for (let i = 0; i < 3; i++) this.later(i * 0.15, () => { this.ring(x, y, 20, 300, 0.8, i % 2 ? NEON.pink : NEON.violet, 2.5); this.pulse(x, y, NEON.violet, 280, 1); });
        this.push(x, y, 50, 300); this.bossIntro = Math.max(this.bossIntro, 0.8);
        break;
      }
      case 'summon': this.warps.push({ x: e.x, y: e.y, life: 0.45, max: 0.45, color: NEON.violet }); break;
      case 'breather': this.pulse(p.x, p.y, NEON.cyan, 200, 1.6); break;
      case 'formation': {
        const side = e.side; const col = e.kind ? enemyColor(e.kind) : NEON.pink;
        const pts = side === 0 ? [ARENA.w / 2, 0] : side === 1 ? [ARENA.w, ARENA.h / 2] : side === 2 ? [ARENA.w / 2, ARENA.h] : side === 3 ? [0, ARENA.h / 2] : [ARENA.w / 2, ARENA.h / 2];
        this.pulse(pts[0], pts[1], col, 260, 1.2);
        break;
      }
      default:
        break; // unknown events are fine
    }
  }

  killFx(e) {
    const col = enemyColor(e.kind);
    if (e.boss) { this.bossDeath(e.x, e.y); return; }
    const d = ENEMIES[e.kind] || { r: 6 };
    this.shatter(e.x, e.y, SHAPES[e.kind] || SHAPES.generic, d.r * VS * (e.elite ? 1.4 : 1), col, Math.random() * TAU, 150);
    if (e.elite) { this.ring(e.x, e.y, 4, 200, 0.6, GOLD, 2.4); this.burst(e.x, e.y, 24, GOLD, 200); this.shake = Math.max(this.shake, 4); }
    this.burst(e.x, e.y, 10, col, 160);
    this.burst(e.x, e.y, 2, NEON.white, 100);
    if (this.flares.length < 30) this.flares.push({ x: e.x, y: e.y, life: 0.18, max: 0.18, size: d.r * 1.6, color: col });
    this.ring(e.x, e.y, 2, 130, 0.35, col, 1.4);
    if (this.pulses.length < 5) this.pulse(e.x, e.y, col, 160, 0.55);
    this.push(e.x, e.y, 12, 60);
    this.shake = Math.max(this.shake, d.r >= 9 ? 3 : 1.5);
  }

  bossArrive() {
    this.bossIntro = 2.6; this.shake = 8; this.chroma = 1.2;
    this.flash = 0.7; this.flashCol = NEON.violet;
    this.push(ARENA.w / 2, 0, 50, 340);
    for (let i = 0; i < 5; i++) {
      this.later(i * 0.28, () => {
        this.ring(ARENA.w / 2, 10, 10, 260, 1, i % 2 ? NEON.pink : NEON.violet, 2.5);
        this.pulse(ARENA.w / 2, 0, i % 2 ? NEON.pink : NEON.violet, 260, 1.1);
        this.shake = Math.max(this.shake, 4);
      });
    }
  }

  bossDeath(x, y) {
    this.hitStop = 0.25; this.shake = 16; this.flash = 1; this.flashCol = '#ffffff'; this.chroma = 1.5;
    const cols = [NEON.violet, NEON.pink, NEON.cyan, NEON.yellow, NEON.white];
    for (let i = 0; i < 3; i++) this.shatter(x, y, HEX, 20 + i * 8, cols[i], Math.random() * TAU, 260);
    this.burst(x, y, 160, NEON.violet, 300, 1.4);
    this.burst(x, y, 60, NEON.white, 240, 1.4);
    this.flares.push({ x, y, life: 1, max: 1, size: 120, color: NEON.magenta, rays: true, a: 0 });
    this.ring(x, y, 10, 420, 1.4, NEON.white, 4);
    this.pulse(x, y, NEON.magenta, 360, 2);
    this.push(x, y, 70, 400);
    for (let i = 1; i <= 7; i++) {
      this.later(i * 0.14, () => {
        const a = Math.random() * TAU; const d = 10 + Math.random() * 40;
        const px = x + Math.cos(a) * d; const py = y + Math.sin(a) * d; const c = cols[i % cols.length];
        this.burst(px, py, 40, c, 220);
        this.ring(px, py, 4, 260, 0.7, c, 2.5);
        this.flares.push({ x: px, y: py, life: 0.4, max: 0.4, size: 40, color: c, rays: true, a });
        this.pulse(px, py, c, 300, 0.9);
        this.push(px, py, 30, 200);
        this.shake = Math.max(this.shake, 8);
      });
    }
  }

  knightDown(p) {
    this.knightDead = true;
    this.shatter(p.x, p.y, KNIGHT, 1.4, NEON.cyan, Math.random() * TAU, 120);
    this.burst(p.x, p.y, 70, NEON.cyan, 200); this.burst(p.x, p.y, 40, NEON.red, 160);
    this.ring(p.x, p.y, 4, 300, 1, NEON.red, 3);
    this.flares.push({ x: p.x, y: p.y, life: 0.7, max: 0.7, size: 60, color: NEON.red, rays: true, a: 0 });
    this.pulse(p.x, p.y, NEON.red, 320, 1.6);
    this.chroma = 1.5; this.shake = 12; this.flash = 0.8; this.flashCol = NEON.red;
  }

  later(d, fn) { this.timers.push({ at: this.t + d, fn }); }

  ring(x, y, r, v, life, color, w = 1.4) { this.rings.push({ x, y, r, v, life, max: life, color, w }); }

  pulse(x, y, color, v, life) {
    if (this.pulses.length > 5) this.pulses.shift();
    this.pulses.push({ x, y, r: 0, v, life, max: life, color });
  }

  burst(x, y, n, color, speed, life = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU; const s = speed * (0.3 + Math.random() * 0.7);
      const l = (0.25 + Math.random() * 0.35) * life;
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: l, max: l, color, w: 0.9 });
    }
    this.capSparks();
  }

  burstDir(x, y, a0, spread, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = a0 + (Math.random() - 0.5) * 2 * spread; const s = speed * (0.4 + Math.random() * 0.6);
      const l = 0.15 + Math.random() * 0.25;
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: l, max: l, color, w: 0.9 });
    }
    this.capSparks();
  }

  capSparks() { if (this.sparks.length > 650) this.sparks.splice(0, this.sparks.length - 650); }

  // break an outline into spinning line pieces
  shatter(x, y, pts, scale, color, rot, speed) {
    const cs = Math.cos(rot); const sn = Math.sin(rot);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]; const b = pts[(i + 1) % pts.length];
      for (let h = 0; h < 2; h++) {
        const u0 = h * 0.5; const u1 = u0 + 0.5;
        const ax = lerp(a[0], b[0], u0) * scale; const ay = lerp(a[1], b[1], u0) * scale;
        const bx = lerp(a[0], b[0], u1) * scale; const by = lerp(a[1], b[1], u1) * scale;
        const mx = (ax + bx) / 2; const my = (ay + by) / 2;
        const wx = mx * cs - my * sn; const wy = mx * sn + my * cs;
        const l = Math.hypot(wx, wy) || 1; const s = speed * (0.4 + Math.random() * 0.6);
        const life = 0.45 + Math.random() * 0.35;
        this.frags.push({
          x: x + wx, y: y + wy, vx: (wx / l) * s + (Math.random() - 0.5) * 40, vy: (wy / l) * s + (Math.random() - 0.5) * 40,
          a: Math.atan2(by - ay, bx - ax) + rot, va: (Math.random() - 0.5) * 24, len: Math.hypot(bx - ax, by - ay), life, max: life, color,
        });
      }
    }
    if (this.frags.length > 500) this.frags.splice(0, this.frags.length - 500);
  }

  // push the grid away from a point (a ripple)
  push(x, y, power, radius) {
    for (let j = 0; j < this.gh; j++) {
      for (let i = 0; i < this.gw; i++) {
        const g = this.gpts[j * this.gw + i];
        const dx = i * GRID + g.ox - x; const dy = j * GRID + g.oy - y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > radius) continue;
        const f = power * 18 * (1 - d / radius);
        g.vx = Math.max(-400, Math.min(400, g.vx + (dx / d) * f)); g.vy = Math.max(-400, Math.min(400, g.vy + (dy / d) * f));
      }
    }
  }

  float(x, y, text, kind) {
    if (!this.floatersEl) return;
    if (this.floatersEl.childElementCount > 40) this.floatersEl.firstChild.remove();
    const el = document.createElement('div');
    el.className = `floater ${kind}`;
    el.textContent = text;
    el.style.left = `${x * this.css}px`;
    el.style.top = `${y * this.css}px`;
    this.floatersEl.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  update(dt, game) {
    this.t += dt;
    // slow device: drop the canvas resolution a step (never below 75%) after 3 s under 30 fps
    if (this.mode === 'play' && dt > 0 && !(typeof navigator !== 'undefined' && navigator.webdriver)) {
      this.slowT = dt > 1 / 30 ? (this.slowT || 0) + dt : Math.max(0, (this.slowT || 0) - dt * 0.5);
      if (this.slowT > 3 && (this.quality || 1) > 0.8 && this.cssW) {
        this.quality = (this.quality || 1) - 0.125; this.slowT = 0;
        this.resize(this.cssW, this.cssH);
      }
    }
    if (game && game !== this.lastGame && this.mode === 'play') { this.lastGame = game; this.resetFx(); }
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= this.t);
      if (due.length) { this.timers = this.timers.filter((x) => x.at > this.t); for (const x of due) x.fn(); }
    }
    this.shake = Math.max(0, this.shake - dt * 30);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.chroma = Math.max(0, this.chroma - dt * 2.6);
    this.bossIntro = Math.max(0, this.bossIntro - dt);
    // hit-stop: particles freeze for a beat
    const fdt = this.hitStop > 0 ? dt * 0.1 : dt;
    this.hitStop = Math.max(0, this.hitStop - dt);
    for (const s of this.sparks) { s.life -= fdt; s.x += s.vx * fdt; s.y += s.vy * fdt; const d = Math.exp(-fdt * 5); s.vx *= d; s.vy *= d; }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const f of this.frags) { f.life -= fdt; f.x += f.vx * fdt; f.y += f.vy * fdt; f.a += f.va * fdt; const d = Math.exp(-fdt * 3); f.vx *= d; f.vy *= d; }
    this.frags = this.frags.filter((f) => f.life > 0);
    for (const r of this.rings) { r.life -= fdt; r.r = Math.max(0, r.r + r.v * fdt * (0.4 + r.life / r.max)); }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const p of this.pulses) { p.life -= dt; p.r += p.v * dt; }
    this.pulses = this.pulses.filter((p) => p.life > 0);
    for (const f of this.flares) f.life -= fdt;
    this.flares = this.flares.filter((f) => f.life > 0);
    for (const w of this.warps) w.life -= dt;
    this.warps = this.warps.filter((w) => w.life > 0);
    for (const g of this.ghosts) g.life -= dt;
    this.ghosts = this.ghosts.filter((g) => g.life > 0);
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);
    for (const b of this.beams) b.life -= dt;
    this.beams = this.beams.filter((b) => b.life > 0);
    for (const g of this.gpts) {
      g.vx += -g.ox * 60 * dt; g.vy += -g.oy * 60 * dt;
      const damp = Math.exp(-dt * 6.5); g.vx *= damp; g.vy *= damp;
      g.ox += g.vx * dt; g.oy += g.vy * dt;
      if (g.ox > 9) g.ox = 9; else if (g.ox < -9) g.ox = -9;
      if (g.oy > 9) g.oy = 9; else if (g.oy < -9) g.oy = -9;
      if (Math.abs(g.ox) + Math.abs(g.oy) < 0.05 && Math.abs(g.vx) + Math.abs(g.vy) < 0.5) { g.ox = 0; g.oy = 0; g.vx = 0; g.vy = 0; }
    }
    if (!game || this.mode !== 'play') return;
    this.bossMix += ((game.boss || this.bossIntro > 0 ? 1 : 0) - this.bossMix) * Math.min(1, dt * 1.5);
    this.lowHp += ((game.hearts <= 2 && !game.over ? (game.hearts <= 1 ? 0.7 : 0.45) : 0) - this.lowHp) * Math.min(1, dt * 4);
    // orbit history for the blade ribbons (unwrapped angle, so the arc stays smooth)
    const o = game.orbit;
    if (this.lastRawA == null) this.unA = o.angle;
    else { let d = o.angle - this.lastRawA; if (d < -Math.PI) d += TAU; else if (d > Math.PI) d -= TAU; this.unA += d; }
    this.lastRawA = o.angle;
    const h = this.orbHist; const last = h[h.length - 1];
    if (!last || last.a !== this.unA || last.r !== o.r) h.push({ a: this.unA, r: o.r, t: this.t });
    // the flail: each blade keeps its own short world-space trail
    if (!game.paused) {
      game.blades.forEach((b, i) => {
        const tr = this.bladeHist[i] || (this.bladeHist[i] = []);
        tr.push({ x: b.x, y: b.y, t: this.t, s: b.t ?? o.t });
        while (tr.length > 2 && this.t - tr[0].t > 0.16) tr.shift();
      });
      this.bladeHist.length = game.blades.length;
    }
    const span = Math.min(lerp(2.3, 1.7, o.t), (TAU / Math.max(1, game.blades.length)) * 0.92);
    if (!game.paused) while (h.length > 2 && (this.t - h[0].t > 0.6 || this.unA - h[1].a > span)) h.shift();
    // new enemies warp in
    for (const e of game.enemies) {
      if (this.birth.has(e)) continue;
      this.birth.set(e, this.t);
      const col = enemyColor(e.kind);
      if (e.kind === 'prism') continue;
      const wx = Math.max(6, Math.min(ARENA.w - 6, e.x)); const wy = Math.max(6, Math.min(ARENA.h - 6, e.y));
      this.warps.push({ x: wx, y: wy, life: 0.45, max: 0.45, color: col, elite: !!e.elite });
    }
    if (!game.paused) {
      for (const e of game.enemies) {
        if (e.kind === 'ram' && e.state === 'dash' && Math.random() < 0.7) this.ghosts.push({ kind: e.kind, x: e.x, y: e.y, face: e.face, life: 0.25 });
      }
      // thruster exhaust
      const p = game.p;
      if (!this.knightDead && Math.hypot(p.vx, p.vy) > 8) {
        const bx = p.x - Math.cos(p.face) * 6; const by = p.y - Math.sin(p.face) * 6;
        for (let i = 0; i < 2; i++) {
          const a = p.face + Math.PI + (Math.random() - 0.5) * 0.6; const s = 40 + Math.random() * 50;
          this.sparks.push({ x: bx, y: by, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.22, max: 0.22, color: i ? NEON.pink : NEON.orange, w: 1.1 });
        }
      }
      if (Math.hypot(p.x - this.lastP.x, p.y - this.lastP.y) > 0.5) this.push(p.x, p.y, 0.18, 22);
      this.lastP = { x: p.x, y: p.y };
    }
  }

  // ---------- drawing ----------
  draw(game) {
    const c = this.ctx; const k = this.k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    if (this.mode === 'title' || !game) {
      this.drawHorizon(c, this.cv.width, this.cv.height, this.t);
      this.applyBloom(0.6);
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      c.drawImage(this.vig, 0, 0);
      return;
    }
    if (game !== this.lastGame) { this.lastGame = game; this.resetFx(); }
    const W = this.cv.width; const H = this.cv.height;
    this.ox = this.shake ? (Math.random() - 0.5) * this.shake * k : 0;
    this.oy = this.shake ? (Math.random() - 0.5) * this.shake * k : 0;
    const p = game.p;
    // background with parallax
    const px = ((p.x / ARENA.w) - 0.5) * (this.bg.width - W); const py = ((p.y / ARENA.h) - 0.5) * (this.bg.height - H);
    c.globalCompositeOperation = 'copy';
    c.drawImage(this.bg, -(this.bg.width - W) / 2 - px, -(this.bg.height - H) / 2 - py);
    c.globalCompositeOperation = 'lighter';
    const ss = Math.max(1, W / 700);
    for (const s of this.bgStars) {
      c.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(this.t * 1.5 + s.ph));
      c.fillStyle = s.c;
      c.fillRect(s.x * W - px * 2.2, s.y * H - py * 2.2, s.s * ss, s.s * ss);
    }
    this.world();
    this.drawGrid(c, game);
    for (const h of game.hazards || []) {
      this.world();
      let drew = false;
      try { drew = !!drawHazard(c, h, this.t); } catch (err) { void err; }
      this.resetCtx();
      if (!drew) this.drawHazardBuiltin(c, h);
    }
    this.drawShards(c, game);
    this.drawWarps(c);
    for (const g of this.ghosts) this.blitRot(g.kind, '', g.x, g.y, g.face, 1, g.life * 2.2);
    this.drawEnemies(c, game);
    if (game.boss || game.enemies.some((e) => e.kind === 'prism')) for (const e of game.enemies) if (e.kind === 'prism') this.drawPrism(c, e);
    this.drawShots(c, game);
    this.drawBeams(c);
    this.drawBolts(c);
    this.drawFx(c);
    // the hero last, so it stays readable in the thick of it
    if (!this.knightDead) { this.drawOrbit(c, game); this.drawKnight(c, game); }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    this.applyBloom(1);
    if (this.chroma > 0.02) this.applyChroma(this.chroma);
    c.globalCompositeOperation = 'lighter';
    if (this.flash > 0.01) { c.globalAlpha = this.flash * 0.4; c.fillStyle = this.flashCol; c.fillRect(0, 0, W, H); }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.drawImage(this.vig, 0, 0);
    if (this.lowHp > 0.02) { c.globalAlpha = this.lowHp * (0.5 + 0.3 * Math.sin(this.t * 7)); c.drawImage(this.redVig, 0, 0); }
    if (this.bossIntro > 0) this.drawWarning(c, W, H);
    c.globalAlpha = 1;
  }

  resetCtx() {
    const c = this.ctx;
    c.globalAlpha = 1; c.globalCompositeOperation = 'lighter'; c.setLineDash([]); c.shadowBlur = 0;
    c.lineCap = 'round'; c.lineJoin = 'round';
  }

  // Bloom: a blurred quarter-size copy; squaring it keeps only the bright parts.
  applyBloom(strength) {
    const b = this.bctx; const c = this.ctx;
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.globalCompositeOperation = 'copy';
    b.globalAlpha = 1;
    if (this.canFilter) b.filter = 'blur(2px)';
    b.drawImage(this.cv, 0, 0, this.bloom.width, this.bloom.height);
    if (this.canFilter) b.filter = 'none';
    b.globalCompositeOperation = 'multiply'; b.drawImage(this.bloom, 0, 0);
    b.globalAlpha = 1;
    if (this.domBloom) { this.bloom.style.opacity = String(Math.min(1, 0.65 * strength)); return; }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.65 * strength;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.bloom, 0, 0, this.cv.width, this.cv.height);
    c.globalAlpha = 1;
  }

  // red channel slides sideways: an RGB split, done in the canvas
  applyChroma(amt) {
    const c = this.ctx; const W = this.cv.width; const H = this.cv.height;
    const t = this.tmp.getContext('2d');
    const d = Math.max(1, Math.round(Math.min(1.5, amt) * 2.2 * this.k));
    t.globalCompositeOperation = 'copy'; t.drawImage(this.cv, 0, 0);
    t.globalCompositeOperation = 'multiply'; t.fillStyle = '#ff0000'; t.fillRect(0, 0, W, H);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'multiply'; c.fillStyle = '#00ffff'; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'lighter'; c.drawImage(this.tmp, d, 0);
    c.globalCompositeOperation = 'source-over';
  }

  drawWarning(c, W, H) {
    const a = Math.min(1, this.bossIntro) * (0.55 + 0.45 * Math.sin(this.t * 14));
    const band = Math.round(H * 0.035); const step = band * 2;
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = a * 0.55;
    c.fillStyle = NEON.red;
    const off = (this.t * 120) % step;
    for (const y0 of [0, H - band]) {
      c.beginPath();
      for (let x = -step * 2 + off; x < W + step; x += step) {
        c.moveTo(x, y0 + band); c.lineTo(x + band, y0); c.lineTo(x + band * 1.8, y0); c.lineTo(x + band * 0.8, y0 + band);
      }
      c.fill();
    }
    c.globalCompositeOperation = 'source-over';
  }

  // The grid: tiles at rest come from a cached image; only rippling tiles are stroked.
  drawGrid(c, game) {
    const gw = this.gw; const gh = this.gh; const pts = this.gpts; const k = this.k;
    const warp = this.bossIntro > 0 ? Math.min(1, this.bossIntro) : 0;
    const X = (i, j) => i * GRID + pts[j * gw + i].ox;
    const Y = (i, j) => j * GRID + pts[j * gw + i].oy + (warp ? Math.sin(i * 0.7 + this.t * 9 - j * 0.3) * warp * 5 : 0);
    const bm = this.bossMix;
    const cMinor = mixHex(NEON.grid, '#6a1040', bm); const cMajor = mixHex(NEON.grid2, NEON.pink, bm * 0.6);
    const key = `${cMinor}${cMajor}${this.cv.width}`;
    if (this.gridKey !== key) { this.gridKey = key; this.buildGridCache(cMinor, cMajor); }
    // which tiles move
    const T = 4; const tw = Math.ceil((gw - 1) / T); const th = Math.ceil((gh - 1) / T);
    const act = new Uint8Array(tw * th);
    if (warp) act.fill(1);
    else {
      for (let j = 0; j < gh; j++) {
        for (let i = 0; i < gw; i++) {
          const g = pts[j * gw + i];
          if (Math.abs(g.ox) + Math.abs(g.oy) < 0.45) continue;
          const tx = Math.min(tw - 1, Math.floor(i / T)); const ty = Math.min(th - 1, Math.floor(j / T));
          act[ty * tw + tx] = 1;
          if (i % T === 0 && i > 0) act[ty * tw + tx - 1] = 1;
          if (j % T === 0 && j > 0) act[(ty - 1) * tw + tx] = 1;
          if (i % T === 0 && i > 0 && j % T === 0 && j > 0) act[(ty - 1) * tw + tx - 1] = 1;
        }
      }
    }
    // calm tiles: copy from the cache
    const W = this.cv.width; const H = this.cv.height;
    const ox = Math.round(this.ox); const oy = Math.round(this.oy);
    const edgeX = (tx) => (tx <= 0 ? 0 : tx >= tw ? W : Math.round(tx * T * GRID * k));
    const edgeY = (ty) => (ty <= 0 ? 0 : ty >= th ? H : Math.round(ty * T * GRID * k));
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    c.globalCompositeOperation = 'lighter';
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        if (act[ty * tw + tx]) continue;
        const x0 = edgeX(tx); const x1 = edgeX(tx + 1); const y0 = edgeY(ty); const y1 = edgeY(ty + 1);
        c.drawImage(this.gridCv, x0, y0, x1 - x0, y1 - y0, x0 + ox, y0 + oy, x1 - x0, y1 - y0);
      }
    }
    this.world();
    // moving tiles: stroke their segments, joined into runs (fewer subpaths)
    const tileOf = (i, j) => Math.min(th - 1, Math.floor(j / T)) * tw + Math.min(tw - 1, Math.floor(i / T));
    const minor = new Path2D(); const major = new Path2D(); let any = false;
    for (let j = 0; j < gh; j++) {
      const path = j % 4 === 0 ? major : minor; let down = false;
      for (let i = 0; i + 1 < gw; i++) {
        const on = act[tileOf(i, j)] || (j % T === 0 && j > 0 && act[tileOf(i, j - 1)]);
        if (on) { if (!down) { path.moveTo(X(i, j), Y(i, j)); down = true; } path.lineTo(X(i + 1, j), Y(i + 1, j)); any = true; } else down = false;
      }
    }
    for (let i = 0; i < gw; i++) {
      const path = i % 4 === 0 ? major : minor; let down = false;
      for (let j = 0; j + 1 < gh; j++) {
        const on = act[tileOf(i, j)] || (i % T === 0 && i > 0 && act[tileOf(i - 1, j)]);
        if (on) { if (!down) { path.moveTo(X(i, j), Y(i, j)); down = true; } path.lineTo(X(i, j + 1), Y(i, j + 1)); any = true; } else down = false;
      }
    }
    c.lineJoin = 'miter'; c.lineCap = 'butt';
    if (any) this.strokeGrid(c, minor, major, cMinor, cMajor, false);
    c.globalCompositeOperation = 'lighter';
    // color pulses: a ring of light running along the grid lines (exact pieces inside the band)
    const maxX = (gw - 1) * GRID; const maxY = (gh - 1) * GRID;
    for (const pu of this.pulses) {
      const f = pu.life / pu.max; const w = 5 + pu.r * 0.03;
      const R2 = pu.r + w; const R1 = Math.max(0, pu.r - w);
      const seg = new Path2D(); let any = false;
      // one line (row j or column i): walk from rest-coord a to b through the moved points
      const piece = (horiz, line, a0, b0, lim) => {
        const a1 = Math.max(0, a0); const b1 = Math.min(lim, b0); if (b1 <= a1) return;
        const P = (u) => {
          const n = Math.min(Math.floor(u / GRID), (horiz ? gw : gh) - 2); const fr = u / GRID - n;
          const x0 = horiz ? X(n, line) : X(line, n); const y0 = horiz ? Y(n, line) : Y(line, n);
          const x1 = horiz ? X(n + 1, line) : X(line, n + 1); const y1 = horiz ? Y(n + 1, line) : Y(line, n + 1);
          return [x0 + (x1 - x0) * fr, y0 + (y1 - y0) * fr];
        };
        let [x, y] = P(a1); seg.moveTo(x, y);
        for (let u = (Math.floor(a1 / GRID) + 1) * GRID; u < b1; u += GRID) { [x, y] = P(u); seg.lineTo(x, y); }
        [x, y] = P(b1); seg.lineTo(x, y); any = true;
      };
      const lines = (horiz) => {
        const count = horiz ? gh : gw; const c0 = horiz ? pu.y : pu.x; const c1 = horiz ? pu.x : pu.y; const lim = horiz ? maxX : maxY;
        for (let L = 0; L < count; L++) {
          const d = Math.abs(L * GRID - c0); if (d >= R2) continue;
          const xo = Math.sqrt(R2 * R2 - d * d); const xi = d < R1 ? Math.sqrt(R1 * R1 - d * d) : 0;
          if (xi > 0) { piece(horiz, L, c1 - xo, c1 - xi, lim); piece(horiz, L, c1 + xi, c1 + xo, lim); } else piece(horiz, L, c1 - xo, c1 + xo, lim);
        }
      };
      lines(true); lines(false);
      c.strokeStyle = pu.color; c.lineCap = 'round';
      c.globalAlpha = 0.07 * f; c.lineWidth = w * 1.6; c.beginPath(); c.arc(pu.x, pu.y, pu.r, 0, TAU); c.stroke();
      if (!any) continue;
      c.globalAlpha = 0.3 * f; c.lineWidth = 2.6; c.stroke(seg);
      c.globalAlpha = f; c.lineWidth = 0.8; c.stroke(seg);
    }
    // a soft light pool under the knight
    const p = game.p; const t = game.orbit.t;
    const lc = mixHex(NEON.cyan, NEON.magenta, t);
    const R = 60 + t * 40;
    const lg = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
    lg.addColorStop(0, rgba(lc, 0.16)); lg.addColorStop(1, rgba(lc, 0));
    c.globalAlpha = 1; c.fillStyle = lg; c.fillRect(p.x - R, p.y - R, R * 2, R * 2);
  }

  strokeGrid(c, minor, major, cMinor, cMajor, glow = true) {
    c.strokeStyle = cMinor; c.globalAlpha = 0.55; c.lineWidth = 0.4; c.stroke(minor);
    c.strokeStyle = cMajor;
    if (glow) { c.globalAlpha = 0.12; c.lineWidth = 2.4; c.stroke(major); }
    c.globalAlpha = glow ? 0.55 : 0.62; c.lineWidth = 0.6; c.stroke(major);
  }

  buildGridCache(cMinor, cMajor) {
    if (!this.gridCv) this.gridCv = document.createElement('canvas');
    const g = this.gridCv; g.width = this.cv.width; g.height = this.cv.height;
    const x = g.getContext('2d');
    x.setTransform(this.k, 0, 0, this.k, 0, 0);
    const minor = new Path2D(); const major = new Path2D();
    for (let j = 0; j < this.gh; j++) { const p = j % 4 === 0 ? major : minor; p.moveTo(0, j * GRID); p.lineTo((this.gw - 1) * GRID, j * GRID); }
    for (let i = 0; i < this.gw; i++) { const p = i % 4 === 0 ? major : minor; p.moveTo(i * GRID, 0); p.lineTo(i * GRID, (this.gh - 1) * GRID); }
    x.globalCompositeOperation = 'lighter'; x.lineCap = 'butt';
    this.strokeGrid(x, minor, major, cMinor, cMajor);
  }

  drawBorder(c) {
    const pulse = 0.7;
    const g = c.createLinearGradient(0, 0, ARENA.w, ARENA.h);
    const bm = this.bossMix;
    g.addColorStop(0, mixHex(NEON.cyan, NEON.red, bm * 0.5)); g.addColorStop(0.5, NEON.violet); g.addColorStop(1, NEON.pink);
    c.strokeStyle = g;
    c.globalAlpha = pulse * 0.2; c.lineWidth = 4; c.strokeRect(2, 2, ARENA.w - 4, ARENA.h - 4);
    c.globalAlpha = pulse; c.lineWidth = 0.9; c.strokeRect(2, 2, ARENA.w - 4, ARENA.h - 4);
    // corner brackets
    c.globalAlpha = 1; c.lineWidth = 1.4; c.strokeStyle = NEON.white;
    const L = 14; const m = 2;
    c.beginPath();
    c.moveTo(m, m + L); c.lineTo(m, m); c.lineTo(m + L, m);
    c.moveTo(ARENA.w - m - L, m); c.lineTo(ARENA.w - m, m); c.lineTo(ARENA.w - m, m + L);
    c.moveTo(ARENA.w - m, ARENA.h - m - L); c.lineTo(ARENA.w - m, ARENA.h - m); c.lineTo(ARENA.w - m - L, ARENA.h - m);
    c.moveTo(m + L, ARENA.h - m); c.lineTo(m, ARENA.h - m); c.lineTo(m, ARENA.h - m - L);
    c.globalAlpha = 0.5; c.stroke();
    c.globalAlpha = 1;
  }

  drawShards(c, game) {
    if (!game.shards.length) return;
    const p = game.p;
    const streak = new Path2D(); let any = false;
    for (const s of game.shards) {
      if (s.chest) {
        this.dot(GOLD, s.x, s.y, 14 + 2 * Math.sin(this.t * 6), 0.6);
        this.world();
        const a = this.t * 1.5; const z = 5;
        const sq = [0, 1, 2, 3].map((i) => [Math.cos(a + (i * TAU) / 4) * z, Math.sin(a + (i * TAU) / 4) * z]);
        polyPath(c, sq, 1, s.x, s.y); neon(c, GOLD, 1, 0.25);
        polyPath(c, sq, 0.5, s.x, s.y); c.strokeStyle = '#ffffff'; c.lineWidth = 0.6; c.stroke();
        continue;
      }
      let ai = Math.floor(((this.t * 3 + s.x * 0.1) / TAU) * 16) % 16; if (ai < 0) ai += 16;
      const sp = this.shardSprite(ai);
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = s.v > 1 ? 1 : 0.85;
      c.drawImage(sp.cv, Math.round(s.x * this.k + this.ox - sp.half), Math.round(s.y * this.k + this.oy - sp.half));
      if (s.pull) {
        const dx = s.x - p.x; const dy = s.y - p.y; const l = Math.hypot(dx, dy) || 1; const len = 6 + Math.min(14, s.t * 30);
        streak.moveTo(s.x, s.y); streak.lineTo(s.x + (dx / l) * len, s.y + (dy / l) * len); any = true;
      }
    }
    if (any) {
      this.world();
      c.lineCap = 'round'; c.strokeStyle = NEON.yellow;
      c.globalAlpha = 0.15; c.lineWidth = 2.2; c.stroke(streak);
      c.globalAlpha = 0.5; c.lineWidth = 0.6; c.stroke(streak);
    }
    c.globalAlpha = 1;
  }

  drawWarps(c) {
    if (!this.warps.length) return;
    this.world();
    for (const w of this.warps) {
      const u = 1 - w.life / w.max; // 0 -> 1
      const r = lerp(16, 2, u * u);
      c.strokeStyle = w.color;
      c.globalAlpha = 0.25 * (1 - u * 0.5); c.lineWidth = 3;
      c.beginPath(); c.arc(w.x, w.y, r, 0, TAU); c.stroke();
      c.globalAlpha = 0.9 * (1 - u * 0.3); c.lineWidth = 0.8; c.stroke();
      // a crosshair that closes in
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * TAU) / 4 + u * 1.5;
        c.moveTo(w.x + Math.cos(a) * (r + 3), w.y + Math.sin(a) * (r + 3));
        c.lineTo(w.x + Math.cos(a) * (r + 7), w.y + Math.sin(a) * (r + 7));
      }
      c.stroke();
    }
    for (const w of this.warps) {
      const u = 1 - w.life / w.max;
      this.dot(w.color, w.x, w.y, 6 + u * 8, 0.8 * u);
    }
    this.world();
    c.globalAlpha = 1;
  }

  drawEnemies(c, game) {
    const k = this.k; const t = this.t;
    const inner = new Path2D(); let anyInner = false;
    const bars = [];
    for (const e of game.enemies) {
      if (e.kind === 'prism') continue;
      const age = this.t - (this.birth.get(e) ?? -9);
      let sc = age < 0.32 ? Math.max(0.05, easeOutBack(age / 0.32)) : 1;
      if (e.flash > 0) sc *= 1 + e.flash * 0.9;
      if (e.elite) sc *= 1.3;
      if (e.kind === 'ram' && e.state === 'aim') {
        // telegraph: a flashing lane where it will charge
        this.world();
        const a = 0.3 + 0.3 * Math.sin(t * 40);
        c.strokeStyle = NEON.red; c.setLineDash([5, 4]); c.lineDashOffset = -t * 60;
        c.globalAlpha = a; c.lineWidth = 1;
        c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x + e.dx * 160, e.y + e.dy * 160); c.stroke();
        c.setLineDash([]);
        c.globalAlpha = a * 0.25; c.lineWidth = e.r * 2;
        c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x + e.dx * 160, e.y + e.dy * 160); c.stroke();
      }
      if (e.elite) {
        this.world();
        c.strokeStyle = GOLD; c.globalAlpha = 0.8; c.lineWidth = 0.8; c.setLineDash([3, 3]); c.lineDashOffset = t * 20;
        c.beginPath(); c.arc(e.x, e.y, e.r * VS * 1.9, 0, TAU); c.stroke(); c.setLineDash([]);
      }
      let custom = false;
      if (!KNOWN.has(e.kind)) {
        const col = e.flash > 0 ? NEON.white : enemyColor(e.kind);
        const cs = Math.cos(e.face) * sc * k; const sn = Math.sin(e.face) * sc * k;
        c.setTransform(cs, sn, -sn, cs, e.x * k + this.ox, e.y * k + this.oy);
        c.globalAlpha = 1;
        try { custom = !!drawEnemyExtra(c, e, col, t); } catch (err) { void err; }
        this.resetCtx();
      }
      if (!custom) {
        let variant = e.flash > 0 ? 'w' : e.kind === 'ram' && e.state === 'aim' ? 'aim' : '';
        if (e.kind === 'bomber' && e.state === 'fuse') {
          const f = (ENEMIES.bomber && ENEMIES.bomber.fuse) || 1; const left = Math.max(0, e.timer / f);
          if (Math.sin(t * (14 + (1 - left) * 40)) > 0) variant = 'w';
          sc *= 1 + (1 - left) * 0.35;
        }
        this.blitRot(e.kind, variant, e.x, e.y, e.face, sc, 1);
        if (e.kind === 'drone') {
          // rotating inner square, batched
          const R = e.r * VS * 0.45 * sc; const a = t * 3 + e.t;
          for (let i = 0; i < 4; i++) {
            const aa = a + (i * TAU) / 4; const x = e.x + Math.cos(aa) * R; const y = e.y + Math.sin(aa) * R;
            if (i) inner.lineTo(x, y); else inner.moveTo(x, y);
          }
          inner.closePath(); anyInner = true;
        } else if (e.kind === 'mote' || e.kind === 'splitling') {
          // nothing extra
        } else if (e.kind === 'spitter') {
          const f = ENEMIES.spitter.fire || 2.6;
          const charge = Math.max(0, Math.min(1, (f - e.timer) / f));
          const R = e.r * VS * 1.3;
          this.dot(NEON.green, e.x + Math.cos(e.face) * R, e.y + Math.sin(e.face) * R, 2 + charge * 5, 0.5 + charge * 0.5);
        }
      }
      if (e.hp < e.maxHp && e.maxHp) bars.push(e);
    }
    this.world();
    if (anyInner) { c.strokeStyle = NEON.pink; c.globalAlpha = 0.65; c.lineWidth = 0.6; c.stroke(inner); }
    if (bars.length) {
      c.globalAlpha = 0.25; c.fillStyle = NEON.white;
      for (const e of bars) c.fillRect(e.x - e.r, e.y - e.r * VS - 5, 2 * e.r, 1);
      c.globalAlpha = 0.95;
      for (const e of bars) c.fillRect(e.x - e.r, e.y - e.r * VS - 5, 2 * e.r * Math.max(0, e.hp / e.maxHp), 1);
    }
    c.globalAlpha = 1;
  }

  drawPrism(c, e) {
    const r = e.r; const t = this.t;
    this.world();
    const angry = !!e.angry;
    // light rays behind
    c.save();
    c.translate(e.x, e.y);
    const rays = 10;
    for (let i = 0; i < rays; i++) {
      const a = t * 0.3 + (i * TAU) / rays;
      c.globalAlpha = 0.06 + 0.04 * Math.sin(t * 3 + i);
      c.fillStyle = i % 2 ? NEON.violet : (angry ? NEON.red : NEON.pink);
      c.beginPath(); c.moveTo(0, 0);
      c.lineTo(Math.cos(a - 0.08) * r * 7, Math.sin(a - 0.08) * r * 7);
      c.lineTo(Math.cos(a + 0.08) * r * 7, Math.sin(a + 0.08) * r * 7);
      c.closePath(); c.fill();
    }
    const aura = c.createRadialGradient(0, 0, 0, 0, 0, r * 2.6);
    aura.addColorStop(0, rgba(angry ? NEON.red : NEON.violet, 0.35)); aura.addColorStop(1, rgba(NEON.violet, 0));
    c.globalAlpha = 1; c.fillStyle = aura; c.fillRect(-r * 2.6, -r * 2.6, r * 5.2, r * 5.2);
    const layers = [[8, r * 1.2, NEON.violet, 0.5, 1.6], [6, r * 0.88, angry ? NEON.red : NEON.pink, -0.9, 1.4], [3, r * 0.55, NEON.cyan, 1.4, 1.3]];
    for (const [n, rr, lc, spin, lw] of layers) {
      const off = t * spin * (angry ? 1.7 : 1);
      const pts = [];
      for (let i = 0; i < n; i++) pts.push([Math.cos(off + (i * TAU) / n), Math.sin(off + (i * TAU) / n)]);
      polyPath(c, pts, rr);
      neon(c, e.flash > 0 ? NEON.white : lc, lw, angry ? 0.2 : 0.1);
    }
    // facets: spokes from the core to the outer layer
    c.globalAlpha = 0.35; c.strokeStyle = NEON.violet; c.lineWidth = 0.5;
    c.beginPath();
    for (let i = 0; i < 8; i++) { const a = t * 0.5 + (i * TAU) / 8; c.moveTo(0, 0); c.lineTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2); }
    c.stroke();
    c.restore();
    if (e.shield > 0) {
      this.world();
      const hx = []; const rot = t * 0.8;
      for (let i = 0; i < 6; i++) hx.push([Math.cos(rot + (i * TAU) / 6), Math.sin(rot + (i * TAU) / 6)]);
      polyPath(c, hx, r * 1.75, e.x, e.y);
      neon(c, NEON.cyan, 1.2, 0.08 + 0.05 * Math.sin(t * 9), 1);
    }
    // the eye looks at the knight
    const ex = e.x + Math.cos(e.face) * r * 0.25; const ey = e.y + Math.sin(e.face) * r * 0.25;
    this.dot(angry ? NEON.red : NEON.violet, ex, ey, 14, 1);
    this.world();
    c.globalAlpha = 1; c.fillStyle = '#ffffff';
    c.beginPath(); c.arc(ex, ey, 3.4, 0, TAU); c.fill();
    c.fillStyle = angry ? NEON.red : NEON.violet;
    c.beginPath(); c.arc(ex + Math.cos(e.face) * 1.2, ey + Math.sin(e.face) * 1.2, 1.6, 0, TAU); c.fill();
  }

  drawShots(c, game) {
    if (!game.shots.length) return;
    const tails = new Map();
    for (const s of game.shots) {
      this.world();
      let drew = false;
      try { drew = drawShotExtra(c, s, this.t); } catch (err) { void err; }
      if (drew) { this.resetCtx(); continue; }
      const col = NEON[s.color] || NEON.green;
      if (s.kind === 'spike') {
        const a = Math.atan2(s.vy || 0, s.vx || 1);
        const cs = Math.cos(a) * this.k; const sn = Math.sin(a) * this.k;
        c.setTransform(cs, sn, -sn, cs, s.x * this.k + this.ox, s.y * this.k + this.oy);
        polyPath(c, [[5, 0], [-1, -1.6], [-6, 0], [-1, 1.6]]);
        neon(c, col, 0.8, 0.35);
        continue;
      }
      let tp = tails.get(col); if (!tp) { tp = new Path2D(); tails.set(col, tp); }
      tp.moveTo(s.x, s.y); tp.lineTo(s.x - (s.vx || 0) * 0.08, s.y - (s.vy || 0) * 0.08);
      this.blit(this.shotSprite(col), s.x, s.y, 0, ((s.r || 3) / 3) * (1 + 0.15 * Math.sin(this.t * 22 + s.x)), 1);
    }
    this.world();
    c.lineCap = 'round';
    for (const [col, tp] of tails) {
      c.strokeStyle = col; c.globalAlpha = 0.3; c.lineWidth = 3.2; c.stroke(tp);
      c.globalAlpha = 0.8; c.lineWidth = 0.9; c.stroke(tp);
    }
    c.globalAlpha = 1;
  }

  drawOrbit(c, game) {
    const p = game.p; const o = game.orbit; const t = o.t;
    const col = mixHex(NEON.cyan, NEON.magenta, t * t * (3 - 2 * t));
    this.world();
    // tight: a cyan shield bubble that shimmers (it eats shots)
    const sh = 1 - t;
    if (sh > 0.03) {
      const R = o.r + 3;
      const g = c.createRadialGradient(p.x, p.y, R * 0.35, p.x, p.y, R);
      g.addColorStop(0, rgba(NEON.cyan, 0)); g.addColorStop(0.85, rgba(NEON.cyan, 0.12 * sh)); g.addColorStop(1, rgba(NEON.cyan, 0.0));
      c.fillStyle = g; c.globalAlpha = 1;
      c.beginPath(); c.arc(p.x, p.y, R, 0, TAU); c.fill();
      c.strokeStyle = NEON.cyan;
      c.globalAlpha = 0.15 * sh; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, o.r, 0, TAU); c.stroke();
      c.setLineDash([1.5, 2.5]); c.lineDashOffset = -this.t * 30;
      c.globalAlpha = 0.7 * sh; c.lineWidth = 0.6; c.stroke();
      c.setLineDash([]);
      // shimmer arcs running around the ring
      c.strokeStyle = NEON.white; c.lineWidth = 0.7;
      for (let i = 0; i < 3; i++) {
        const a = this.t * 5 + (i * TAU) / 3;
        c.globalAlpha = 0.55 * sh * (0.6 + 0.4 * Math.sin(this.t * 13 + i * 2));
        c.beginPath(); c.arc(p.x, p.y, o.r, a, a + 0.5); c.stroke();
      }
    }
    // wide: the full reach as a dashed magenta ring
    c.strokeStyle = NEON.magenta; c.setLineDash([3, 5]); c.lineDashOffset = this.t * 8;
    c.globalAlpha = 0.1 + 0.3 * t; c.lineWidth = 0.6;
    c.beginPath(); c.arc(p.x, p.y, game.stats.rWide, 0, TAU); c.stroke();
    c.setLineDash([]);
    this.drawTethers(c, game);
    this.drawTrails(c, game, col);
    // blades
    const size = (game.bladeR() / 6) * lerp(1, 1.2, t);
    const blade = [[12, 0], [1, -3.2], [-5, 0], [1, 3.2]];
    const bladeA = (b) => (b.vx || b.vy ? b.h : b.a + lerp(0.5, 0.25, t)); // blades point where they fly
    for (const b of game.blades) {
      const bc = mixHex(NEON.cyan, NEON.magenta, b.t ?? t);
      this.dot(bc, b.x, b.y, 10 * size, 0.3);
      const a = bladeA(b);
      const cs = Math.cos(a) * this.k; const sn = Math.sin(a) * this.k;
      c.setTransform(cs, sn, -sn, cs, b.x * this.k + this.ox, b.y * this.k + this.oy);
      polyPath(c, blade, size);
      neon(c, bc, 1, 0.25, 1);
      c.strokeStyle = '#ffffff'; c.globalAlpha = 1; c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(-3 * size, 0); c.lineTo(10 * size, 0); c.stroke();
    }
    for (const b of game.blades) {
      const a = bladeA(b);
      this.dot('#ffffff', b.x + Math.cos(a) * 10 * size, b.y + Math.sin(a) * 10 * size, 4, 0.9);
    }
    this.world();
    c.globalAlpha = 1;
  }

  // Ribbons drawn around the knight's current position, from the orbit history,
  // so they always read as clean arcs even while the knight moves.
  drawTrails(c, game, col) {
    // tapered ribbons behind each blade, brighter and wider the faster it swings
    this.world();
    const W0 = game.bladeR() / 6;
    game.blades.forEach((bl, i) => {
      const tr = this.bladeHist[i]; if (!tr || tr.length < 3) return;
      const n = tr.length; const sp = bl.t ?? game.orbit.t;
      if (sp < 0.08) return;
      const bc = mixHex(NEON.cyan, NEON.magenta, sp);
      const W = (1.5 + 6 * sp) * W0;
      const left = []; const right = [];
      for (let q = 0; q < n; q++) {
        const a = tr[Math.max(0, q - 1)]; const b = tr[Math.min(n - 1, q + 1)];
        let dx = b.x - a.x; let dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const u = q / (n - 1); const w = W * u ** 1.4;
        left.push([tr[q].x - dy * w, tr[q].y + dx * w]); right.push([tr[q].x + dy * w, tr[q].y - dx * w]);
      }
      c.beginPath();
      left.forEach(([x, y], q) => (q ? c.lineTo(x, y) : c.moveTo(x, y)));
      for (let q = n - 1; q >= 0; q--) c.lineTo(right[q][0], right[q][1]);
      c.closePath();
      const g = c.createLinearGradient(tr[0].x, tr[0].y, tr[n - 1].x, tr[n - 1].y);
      g.addColorStop(0, rgba(bc, 0)); g.addColorStop(0.6, rgba(bc, 0.25 + 0.25 * sp)); g.addColorStop(1, rgba(bc, 0.8));
      c.fillStyle = g; c.globalAlpha = 1; c.fill();
      c.beginPath();
      for (let q = Math.floor(n * 0.4); q < n; q++) { const { x, y } = tr[q]; if (q > Math.floor(n * 0.4)) c.lineTo(x, y); else c.moveTo(x, y); }
      c.strokeStyle = '#ffffff'; c.globalAlpha = 0.5 + 0.4 * sp; c.lineWidth = 0.5 + 0.5 * sp; c.stroke();
    });
    c.globalAlpha = 1;
    void col;
  }

  // the tethers: thin glowing chains from the knight to each blade
  drawTethers(c, game) {
    const p = game.p;
    this.world();
    for (const b of game.blades) {
      const sp = b.t ?? game.orbit.t;
      const bc = mixHex(NEON.cyan, NEON.magenta, sp);
      c.strokeStyle = bc; c.lineWidth = 0.7 + 0.5 * sp; c.globalAlpha = 0.25 + 0.35 * sp;
      c.setLineDash([2, 2.5]); c.lineDashOffset = -this.t * 40;
      c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(b.x, b.y); c.stroke();
    }
    c.setLineDash([]); c.globalAlpha = 1;
  }

  drawKnight(c, game) {
    const p = game.p; const k = this.k;
    const inv = p.inv > 0;
    const S = 1.15;
    const moving = Math.hypot(p.vx, p.vy) > 8;
    // dark backing so the knight never washes out in additive clutter
    this.world();
    c.globalCompositeOperation = 'source-over';
    if (!this.knightShade) {
      this.knightShade = document.createElement('canvas'); this.knightShade.width = this.knightShade.height = 64;
      const x = this.knightShade.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(7,3,15,0.75)'); g.addColorStop(0.6, 'rgba(7,3,15,0.55)'); g.addColorStop(1, 'rgba(7,3,15,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    }
    c.globalAlpha = 1; c.drawImage(this.knightShade, p.x - 13, p.y - 13, 26, 26);
    c.globalCompositeOperation = 'lighter';
    this.dot(NEON.cyan, p.x, p.y, 16, 0.22);
    const at = (dx = 0, dy = 0) => {
      const cs = Math.cos(p.face) * k; const sn = Math.sin(p.face) * k;
      c.setTransform(cs, sn, -sn, cs, (p.x + dx) * k + this.ox, (p.y + dy) * k + this.oy);
    };
    // thruster flame
    if (moving) {
      at();
      const fl = 6 + Math.random() * 5;
      c.globalAlpha = 0.6; c.fillStyle = NEON.pink;
      c.beginPath(); c.moveTo(-3.5 * S, -2.4); c.lineTo(-3.5 * S - fl, 0); c.lineTo(-3.5 * S, 2.4); c.closePath(); c.fill();
      c.globalAlpha = 0.9; c.fillStyle = NEON.yellow;
      c.beginPath(); c.moveTo(-3.5 * S, -1.1); c.lineTo(-3.5 * S - fl * 0.55, 0); c.lineTo(-3.5 * S, 1.1); c.closePath(); c.fill();
    }
    // invulnerable: an RGB-split ghost and a flickering hex shield
    if (inv) {
      const f = Math.sin(this.t * 40) > 0 ? 1 : 0.5;
      const nx = -Math.sin(p.face) * 1.6; const ny = Math.cos(p.face) * 1.6;
      at(nx, ny); polyPath(c, KNIGHT, S); c.strokeStyle = NEON.red; c.globalAlpha = 0.7 * f; c.lineWidth = 0.8; c.stroke();
      at(-nx, -ny); polyPath(c, KNIGHT, S); c.strokeStyle = NEON.cyan; c.globalAlpha = 0.7 * f; c.stroke();
      this.world();
      const hx = []; const rot = this.t * 2;
      for (let i = 0; i < 6; i++) hx.push([Math.cos(rot + (i * TAU) / 6), Math.sin(rot + (i * TAU) / 6)]);
      polyPath(c, hx, 13, p.x, p.y);
      c.strokeStyle = NEON.white; c.globalAlpha = 0.35 + 0.35 * f; c.lineWidth = 0.6; c.stroke();
    }
    at();
    polyPath(c, KNIGHT, S);
    neon(c, NEON.cyan, 1.1, 0.12, 1);
    c.strokeStyle = '#ffffff'; c.lineWidth = 0.55; c.globalAlpha = 1; c.stroke();
    // cockpit and wing struts
    c.lineWidth = 0.7; c.strokeStyle = '#ffffff';
    polyPath(c, [[5.5, 0], [0.5, -2.2], [-1.5, 0], [0.5, 2.2]], S); c.globalAlpha = 0.95; c.stroke();
    c.lineWidth = 0.5; c.strokeStyle = NEON.magenta; c.globalAlpha = 0.9;
    c.beginPath(); c.moveTo(-1.5 * S, -4.6 * S); c.lineTo(-4.5 * S, -5.4 * S); c.moveTo(-1.5 * S, 4.6 * S); c.lineTo(-4.5 * S, 5.4 * S); c.stroke();
    // a hero ring under the knight (a hex ward when the aegis charge is up)
    this.world();
    if (game.aegis && game.aegis.on) {
      const hx = []; const rot = -this.t * 1.2;
      for (let i = 0; i < 6; i++) hx.push([Math.cos(rot + (i * TAU) / 6), Math.sin(rot + (i * TAU) / 6)]);
      polyPath(c, hx, 11.5, p.x, p.y);
      c.strokeStyle = NEON.cyan; c.globalAlpha = 0.25; c.lineWidth = 2; c.stroke();
      c.globalAlpha = 0.8; c.lineWidth = 0.5; c.stroke();
    }
    c.strokeStyle = '#ffffff'; c.globalAlpha = 0.5; c.lineWidth = 0.45;
    c.beginPath(); c.arc(p.x, p.y, 10, 0, TAU); c.stroke();
    c.strokeStyle = NEON.cyan; c.globalAlpha = 0.15; c.lineWidth = 2.2; c.stroke();
    this.dot('#ffffff', p.x - Math.cos(p.face) * 1.2, p.y - Math.sin(p.face) * 1.2, 3.5, 0.9);
    this.world();
    c.globalAlpha = 1;
  }

  drawHazardBuiltin(c, h) {
    const t = this.t;
    if (h.kind === 'laser') {
      const col = NEON[h.color] || NEON.red;
      const off = h.off || 0;
      const sx = h.x + Math.cos(h.a) * off; const sy = h.y + Math.sin(h.a) * off;
      const ex = h.x + Math.cos(h.a) * h.len; const ey = h.y + Math.sin(h.a) * h.len;
      c.lineCap = 'butt';
      c.beginPath(); c.moveTo(sx, sy); c.lineTo(ex, ey);
      c.strokeStyle = col;
      if (h.phase === 'warn') {
        const u = clamp01(h.t / (h.warn || 1));
        c.globalAlpha = 0.06 + u * 0.12; c.lineWidth = h.w || 4; c.stroke();
        c.setLineDash([6, 4]); c.lineDashOffset = -t * 80;
        c.globalAlpha = (0.4 + u * 0.6) * (0.6 + 0.4 * Math.sin(t * (20 + u * 40))); c.lineWidth = 0.6; c.stroke();
        c.setLineDash([]);
        this.dot(col, sx, sy, 4 + u * 6, 0.5 + u * 0.5);
      } else {
        const f = 1 - clamp01(h.t / (h.dur || 0.2)) * 0.6; const w = (h.w || 4) * (0.85 + 0.15 * Math.sin(t * 60));
        c.globalAlpha = 0.2 * f; c.lineWidth = w * 3; c.stroke();
        c.globalAlpha = 0.6 * f; c.lineWidth = w; c.stroke();
        c.strokeStyle = '#ffffff'; c.globalAlpha = f; c.lineWidth = w * 0.35; c.stroke();
        this.dot(col, sx, sy, 10, f);
      }
    } else if (h.kind === 'blast') {
      const col = h.boss ? NEON.magenta : NEON.coral || NEON.orange;
      const u = clamp01(h.t / (h.fuse || 1));
      c.strokeStyle = col;
      c.beginPath(); c.arc(h.x, h.y, h.r, 0, TAU);
      c.globalAlpha = 0.05 + u * 0.12; c.fillStyle = col; c.fill();
      c.setLineDash([4, 3]); c.lineDashOffset = t * 20;
      c.globalAlpha = 0.5 + 0.5 * Math.sin(t * (10 + u * 30)); c.lineWidth = 0.9; c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 0.9; c.lineWidth = 1.2;
      c.beginPath(); c.arc(h.x, h.y, Math.max(0.5, h.r * (1 - u)), 0, TAU); c.stroke();
    } else if (h.kind === 'fire') {
      const f = clamp01(h.life / (h.max || 1));
      this.dot(NEON.orange, h.x, h.y, h.r * (1.4 + 0.2 * Math.sin(t * 20 + h.x)), 0.55 * f);
      this.world();
      c.strokeStyle = NEON.yellow; c.globalAlpha = 0.6 * f; c.lineWidth = 0.6;
      c.beginPath();
      for (let i = 0; i < 3; i++) { const ox = (i - 1) * h.r * 0.5; const hh = h.r * (0.6 + 0.4 * Math.sin(t * 15 + i * 2 + h.y)); c.moveTo(h.x + ox, h.y + h.r * 0.3); c.lineTo(h.x + ox * 0.6, h.y - hh); }
      c.stroke();
    } else if (h.kind === 'boomer') {
      const a = t * 22; const r = h.r || 6;
      this.dot(NEON.cyan, h.x, h.y, r * 1.8, 0.5);
      this.world();
      c.beginPath();
      for (let i = 0; i < 2; i++) { const aa = a + i * Math.PI / 2; c.moveTo(h.x - Math.cos(aa) * r, h.y - Math.sin(aa) * r); c.lineTo(h.x + Math.cos(aa) * r, h.y + Math.sin(aa) * r); }
      neon(c, NEON.cyan, 1, 0, 1);
    }
    this.world();
    c.globalAlpha = 1;
  }

  drawBolts(c) {
    if (!this.bolts.length) return;
    this.world();
    c.lineJoin = 'miter'; c.lineCap = 'round';
    for (const b of this.bolts) {
      const f = b.life / b.max;
      c.beginPath();
      b.pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.strokeStyle = b.color; c.globalAlpha = 0.3 * f; c.lineWidth = 3; c.stroke();
      c.strokeStyle = '#ffffff'; c.globalAlpha = f; c.lineWidth = 0.7; c.stroke();
    }
    c.globalAlpha = 1;
  }

  bolt(pts, color, life = 0.22) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]; const [bx, by] = pts[i + 1];
      const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay) / 7));
      for (let j = 0; j < n; j++) {
        const u = j / n; const jit = j ? 3.5 : 0;
        out.push([lerp(ax, bx, u) + (Math.random() - 0.5) * jit, lerp(ay, by, u) + (Math.random() - 0.5) * jit]);
      }
    }
    out.push(pts[pts.length - 1]);
    this.bolts.push({ pts: out, life, max: life, color });
    if (this.bolts.length > 30) this.bolts.shift();
  }

  drawBeams(c) {
    if (!this.beams.length) return;
    this.world();
    c.lineCap = 'round';
    for (const b of this.beams) {
      const f = b.life / b.max;
      const ex = b.x + Math.cos(b.a) * b.len; const ey = b.y + Math.sin(b.a) * b.len;
      c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(ex, ey);
      c.strokeStyle = b.color;
      if (b.phase === 'warn') {
        c.globalAlpha = 0.6 * f; c.lineWidth = 0.6; c.stroke();
      } else {
        const w = b.phase === 'pillar' ? 14 : 7;
        c.globalAlpha = 0.18 * f; c.lineWidth = w * 2.5; c.stroke();
        c.globalAlpha = 0.5 * f; c.lineWidth = w; c.stroke();
        c.strokeStyle = '#ffffff'; c.globalAlpha = 0.9 * f; c.lineWidth = w * 0.25; c.stroke();
      }
    }
    c.globalAlpha = 1;
  }

  drawFx(c) {
    this.world();
    c.lineCap = 'round';
    for (const r of this.rings) {
      const f = Math.max(0, r.life / r.max);
      c.strokeStyle = r.color;
      c.beginPath(); c.arc(r.x, r.y, r.r, 0, TAU);
      c.globalAlpha = 0.2 * f; c.lineWidth = r.w * 3.5; c.stroke();
      c.globalAlpha = f; c.lineWidth = r.w * (0.4 + f * 0.6); c.stroke();
    }
    // sparks and shards: one stroke per color and alpha step
    const buckets = new Map();
    const add = (col, q, w) => {
      const key = `${col}|${q}|${w}`;
      let b = buckets.get(key);
      if (!b) { b = { col, a: (q + 1) / 4, w, path: new Path2D() }; buckets.set(key, b); }
      return b.path;
    };
    for (const s of this.sparks) {
      const q = Math.min(3, Math.floor((s.life / s.max) * 4));
      const path = add(s.color, q, s.w > 1 ? 1.4 : 0.9);
      path.moveTo(s.x, s.y); path.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
    }
    for (const f of this.frags) {
      const q = Math.min(3, Math.floor((f.life / f.max) * 4));
      const path = add(f.color, q, 1.2);
      const dx = Math.cos(f.a) * f.len * 0.5; const dy = Math.sin(f.a) * f.len * 0.5;
      path.moveTo(f.x - dx, f.y - dy); path.lineTo(f.x + dx, f.y + dy);
    }
    for (const b of buckets.values()) {
      c.strokeStyle = b.col;
      if (b.a > 0.7) { c.globalAlpha = 0.3; c.lineWidth = b.w * 3; c.stroke(b.path); }
      c.globalAlpha = b.a; c.lineWidth = b.w; c.stroke(b.path);
    }
    // flares: a glow and, for big ones, a four-point star
    for (const f of this.flares) {
      const u = f.life / f.max;
      this.dot(f.color, f.x, f.y, f.size * (0.6 + 0.6 * (1 - u)), u * 0.8);
    }
    this.world();
    for (const f of this.flares) {
      if (!f.rays) continue;
      const u = f.life / f.max; const L = f.size * (0.8 + (1 - u) * 0.6);
      c.strokeStyle = '#ffffff'; c.globalAlpha = u; c.lineWidth = 0.8;
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (f.a || 0) + (i * TAU) / 4;
        c.moveTo(f.x, f.y); c.lineTo(f.x + Math.cos(a) * L, f.y + Math.sin(a) * L);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  }

  // Title backdrop (and the cover): a synthwave sun over a scrolling perspective grid.
  drawHorizon(c, w, h, t, opt = {}) {
    const hy = Math.round(h * (opt.horizon ?? 0.58));
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    const sky = c.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#04010b'); sky.addColorStop(0.45, '#180734'); sky.addColorStop(0.85, '#4a0f5c'); sky.addColorStop(1, '#8a1a6a');
    c.fillStyle = sky; c.fillRect(0, 0, w, hy);
    // stars
    const r = prng(3);
    for (let i = 0; i < 140; i++) {
      const x = r() * w; const y = r() * hy * 0.85; const s = (r() < 0.85 ? 1 : 2) * Math.max(1, w / 900);
      c.globalAlpha = (0.2 + 0.6 * Math.abs(Math.sin(t * (0.6 + r()) + i))) * (1 - y / hy);
      c.fillStyle = r() < 0.25 ? NEON.cyan : NEON.white;
      c.fillRect(x, y, s, s);
    }
    c.globalAlpha = 1;
    // sun with a halo and stripes that slide down
    const sr = h * (opt.sun ?? 0.27); const scx = w / 2; const scy = hy - sr * 0.12;
    c.globalCompositeOperation = 'lighter';
    const halo = c.createRadialGradient(scx, scy, sr * 0.6, scx, scy, sr * 2.4);
    halo.addColorStop(0, rgba(NEON.pink, 0.45)); halo.addColorStop(0.4, rgba(NEON.magenta, 0.14)); halo.addColorStop(1, rgba(NEON.violet, 0));
    c.fillStyle = halo; c.fillRect(scx - sr * 2.4, scy - sr * 2.4, sr * 4.8, sr * 4.8);
    c.globalCompositeOperation = 'source-over';
    const sg = c.createLinearGradient(0, scy - sr, 0, hy);
    sg.addColorStop(0, '#ffe76a'); sg.addColorStop(0.25, '#ffc23a'); sg.addColorStop(0.5, '#ff7a3c'); sg.addColorStop(0.72, NEON.sun1); sg.addColorStop(1, '#c21a9a');
    c.save();
    c.beginPath(); c.rect(0, 0, w, hy); c.clip();
    c.beginPath(); c.arc(scx, scy, sr, 0, TAU); c.clip();
    c.fillStyle = sg; c.fillRect(scx - sr, scy - sr, sr * 2, sr * 2);
    c.globalCompositeOperation = 'destination-out';
    const scroll = (t * 0.25) % 1;
    for (let i = -1; i < 9; i++) {
      const u = (i + scroll) / 8; if (u < 0) continue;
      const y = scy - sr * 0.45 + u * sr * 0.6; const th = sr * (0.01 + u * 0.06);
      c.fillRect(scx - sr, y, sr * 2, th);
    }
    c.restore();
    c.globalCompositeOperation = 'source-over';
    // mountains: a far violet range and a near dark one with a pink rim
    const range = (seed, base, amp, fill, rim, alpha) => {
      const rr = prng(seed);
      c.beginPath(); c.moveTo(0, hy);
      const n = 14; const ys = [];
      for (let i = 0; i <= n; i++) {
        const x = (i / n) * w; const mid = Math.abs(i / n - 0.5) < 0.17;
        const y = hy - (mid ? amp * 0.25 : base + rr() * amp) * h;
        ys.push([x, y]); c.lineTo(x, y);
      }
      c.lineTo(w, hy); c.closePath();
      c.fillStyle = fill; c.fill();
      c.strokeStyle = rim; c.globalAlpha = alpha; c.lineWidth = Math.max(1, w / 650); c.stroke();
      c.globalAlpha = alpha * 0.35;
      c.beginPath();
      for (const [x, y] of ys) { c.moveTo(x, y); c.lineTo(x + (scx - x) * 0.05, hy); }
      c.stroke();
      c.globalAlpha = 1;
    };
    range(11, 0.07, 0.16, '#1a0838', NEON.violet, 0.6);
    range(5, 0.02, 0.1, '#0b0320', NEON.pink, 0.9);
    // floor
    const fl = c.createLinearGradient(0, hy, 0, h);
    fl.addColorStop(0, '#2a0838'); fl.addColorStop(0.3, '#12041f'); fl.addColorStop(1, '#05010b');
    c.fillStyle = fl; c.fillRect(0, hy, w, h - hy);
    c.globalCompositeOperation = 'lighter';
    // sun reflection on the floor
    c.save();
    c.translate(scx, hy); c.scale(1, 0.35);
    const rf = c.createRadialGradient(0, 0, 0, 0, 0, sr * 1.3);
    rf.addColorStop(0, rgba(NEON.pink, 0.45)); rf.addColorStop(0.5, rgba(NEON.magenta, 0.12)); rf.addColorStop(1, rgba(NEON.magenta, 0));
    c.fillStyle = rf; c.fillRect(-sr * 1.3, 0, sr * 2.6, sr * 1.3);
    c.restore();
    const lw = Math.max(1, w / 650);
    const grid = new Path2D();
    for (let i = -18; i <= 18; i++) { grid.moveTo(w / 2 + i * w * 0.018, hy); grid.lineTo(w / 2 + i * w * 0.2, h); }
    c.strokeStyle = NEON.magenta;
    c.globalAlpha = 0.18; c.lineWidth = lw * 4; c.stroke(grid);
    c.globalAlpha = 0.85; c.lineWidth = lw; c.stroke(grid);
    const sc2 = (t * 0.5) % 1;
    for (let i = 0; i < 14; i++) {
      const z = (i + sc2) / 14; const y = hy + (h - hy) * z * z;
      c.globalAlpha = (0.15 + z * 0.85) * 0.2; c.lineWidth = lw * 4;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
      c.globalAlpha = 0.15 + z * 0.85; c.lineWidth = lw;
      c.stroke();
    }
    // horizon line
    const hl = c.createLinearGradient(0, 0, w, 0);
    hl.addColorStop(0, rgba(NEON.cyan, 0)); hl.addColorStop(0.5, NEON.cyan); hl.addColorStop(1, rgba(NEON.cyan, 0));
    c.strokeStyle = hl; c.globalAlpha = 0.35; c.lineWidth = lw * 6;
    c.beginPath(); c.moveTo(0, hy); c.lineTo(w, hy); c.stroke();
    c.globalAlpha = 1; c.lineWidth = lw * 1.5; c.stroke();
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }
}
