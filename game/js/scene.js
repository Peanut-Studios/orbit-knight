// The play area: neon vector shapes drawn in code at the device's full resolution.
// It only draws. The game hands it its state (draw) and events (handle).
// Layers: dark field, a rippling grid, glowing shapes (additive), sparks, then bloom.
import { ARENA, NEON, ENEMIES } from './data.js';

const TAU = Math.PI * 2;
const GRID = 20;

export class Scene {
  constructor(canvas, floatersEl) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.floatersEl = floatersEl;
    this.bloom = document.createElement('canvas');
    this.bctx = this.bloom.getContext('2d');
    this.canFilter = 'filter' in this.bctx;
    this.k = 1; // canvas pixels per arena unit
    this.css = 1; // css pixels per arena unit
    this.t = 0;
    this.sparks = [];
    this.rings = [];
    this.trails = []; // per blade: recent tip points
    this.ghosts = []; // ram afterimages
    this.shake = 0;
    this.flash = 0;
    this.mode = 'title';
    this.lastP = { x: ARENA.w / 2, y: ARENA.h / 2 };
    // grid points that ripple: rest position + offset + velocity
    this.gw = Math.floor(ARENA.w / GRID) + 1;
    this.gh = Math.floor(ARENA.h / GRID) + 1;
    this.gpts = [];
    for (let j = 0; j < this.gh; j++) for (let i = 0; i < this.gw; i++) this.gpts.push({ ox: 0, oy: 0, vx: 0, vy: 0 });
  }

  resize(cssW, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    this.k = this.cv.width / ARENA.w;
    this.css = cssW / ARENA.w;
    this.bloom.width = Math.max(1, Math.round(this.cv.width / 4));
    this.bloom.height = Math.max(1, Math.round(this.cv.height / 4));
  }

  // ---------- effects from game events ----------
  handle(events, game) {
    for (const e of events) {
      if (e.type === 'hit') {
        const col = NEON[ENEMIES[e.kind].color];
        this.burst(e.x, e.y, e.wide ? 7 : 4, e.wide ? NEON.magenta : NEON.cyan, e.wide ? 120 : 80);
        this.float(e.x, e.y - 8, `${e.dmg}`, e.wide ? 'big' : '');
        this.push(e.x, e.y, e.wide ? 6 : 3, 40);
        void col;
      } else if (e.type === 'kill') {
        const col = NEON[ENEMIES[e.kind].color];
        this.burst(e.x, e.y, e.boss ? 120 : 16, col, e.boss ? 260 : 150);
        this.burst(e.x, e.y, e.boss ? 40 : 6, NEON.white, 90);
        this.rings.push({ x: e.x, y: e.y, r: 2, v: e.boss ? 260 : 120, life: e.boss ? 1.2 : 0.35, max: e.boss ? 1.2 : 0.35, color: col });
        this.push(e.x, e.y, e.boss ? 60 : 12, e.boss ? 240 : 60);
        this.shake = Math.max(this.shake, e.boss ? 10 : 1.5);
        if (e.boss) this.flash = 1;
      } else if (e.type === 'hurt') {
        this.burst(game.p.x, game.p.y, 26, NEON.red, 160);
        this.rings.push({ x: game.p.x, y: game.p.y, r: 4, v: 200, life: 0.45, max: 0.45, color: NEON.red });
        this.push(game.p.x, game.p.y, 26, 90);
        this.shake = 6;
        this.float(game.p.x, game.p.y - 14, '-1', 'hurt');
      } else if (e.type === 'block') {
        this.burst(e.x, e.y, 6, NEON.cyan, 90);
        this.rings.push({ x: e.x, y: e.y, r: 1, v: 60, life: 0.2, max: 0.2, color: NEON.cyan });
      } else if (e.type === 'boss') {
        this.shake = 8;
        this.push(ARENA.w / 2, 0, 40, 300);
      } else if (e.type === 'ring' || e.type === 'enrage') {
        this.rings.push({ x: e.x, y: e.y, r: 18, v: 140, life: 0.5, max: 0.5, color: NEON.violet });
        this.push(e.x, e.y, 18, 120);
        if (e.type === 'enrage') { this.shake = 8; this.flash = 0.6; }
      } else if (e.type === 'level') {
        this.rings.push({ x: game.p.x, y: game.p.y, r: 6, v: 240, life: 0.6, max: 0.6, color: NEON.yellow });
        this.push(game.p.x, game.p.y, 20, 160);
      } else if (e.type === 'win') {
        this.flash = 1;
      }
    }
  }

  burst(x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU; const s = speed * (0.3 + Math.random() * 0.7);
      this.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.25 + Math.random() * 0.35, color });
    }
    if (this.sparks.length > 700) this.sparks.splice(0, this.sparks.length - 700);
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
        g.vx += (dx / d) * f; g.vy += (dy / d) * f;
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
    this.shake = Math.max(0, this.shake - dt * 30);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    for (const s of this.sparks) { s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.92; s.vy *= 0.92; }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const r of this.rings) { r.life -= dt; r.r += r.v * dt; }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const g of this.ghosts) g.life -= dt;
    this.ghosts = this.ghosts.filter((g) => g.life > 0);
    for (const g of this.gpts) {
      g.vx += -g.ox * 60 * dt; g.vy += -g.oy * 60 * dt;
      const damp = Math.exp(-dt * 5); g.vx *= damp; g.vy *= damp;
      g.ox += g.vx * dt; g.oy += g.vy * dt;
    }
    if (game && this.mode === 'play') {
      // blade trails
      game.blades.forEach((b, i) => {
        const tr = this.trails[i] || (this.trails[i] = []);
        tr.push({ x: b.x, y: b.y, a: b.a });
        if (tr.length > 9) tr.shift();
      });
      this.trails.length = game.blades.length;
      for (const e of game.enemies) {
        if (e.kind === 'ram' && e.state === 'dash' && Math.random() < 0.6) this.ghosts.push({ x: e.x, y: e.y, face: e.face, life: 0.25 });
      }
      // the knight drags the grid a little
      const p = game.p;
      if (Math.hypot(p.x - this.lastP.x, p.y - this.lastP.y) > 0.5) this.push(p.x, p.y, 0.25, 26);
      this.lastP = { x: p.x, y: p.y };
    }
  }

  // ---------- drawing ----------
  draw(game) {
    const c = this.ctx; const k = this.k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    if (this.mode === 'title' || !game) { this.drawHorizon(c, this.cv.width, this.cv.height, this.t); this.applyBloom(0.9); return; }
    const sx = this.shake ? (Math.random() - 0.5) * this.shake * k : 0;
    const sy = this.shake ? (Math.random() - 0.5) * this.shake * k : 0;
    // field
    const grd = c.createRadialGradient(this.cv.width / 2, this.cv.height / 2, 0, this.cv.width / 2, this.cv.height / 2, this.cv.width * 0.65);
    grd.addColorStop(0, NEON.bg1); grd.addColorStop(1, NEON.bg0);
    c.fillStyle = grd; c.fillRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(k, 0, 0, k, sx, sy);
    this.drawGrid(c, game);
    c.globalCompositeOperation = 'lighter';
    this.drawBorder(c);
    for (const s of game.shards) this.drawShard(c, s);
    for (const g of this.ghosts) this.drawEnemyShape(c, { kind: 'ram', x: g.x, y: g.y, face: g.face, r: 7, flash: 0 }, g.life * 2);
    for (const e of game.enemies) this.drawEnemy(c, e, game);
    this.drawOrbit(c, game);
    this.drawKnight(c, game);
    for (const s of game.shots) this.drawShot(c, s);
    for (const r of this.rings) {
      c.globalAlpha = Math.max(0, r.life / r.max);
      c.strokeStyle = r.color; c.lineWidth = 1.5;
      c.beginPath(); c.arc(r.x, r.y, r.r, 0, TAU); c.stroke();
    }
    c.lineCap = 'round';
    for (const s of this.sparks) {
      c.globalAlpha = Math.min(1, s.life * 3);
      c.strokeStyle = s.color; c.lineWidth = 0.9;
      c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); c.stroke();
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.applyBloom(1);
    if (this.flash) { c.fillStyle = `rgba(255,240,255,${this.flash * 0.35})`; c.fillRect(0, 0, this.cv.width, this.cv.height); }
    // vignette
    const v = c.createRadialGradient(this.cv.width / 2, this.cv.height / 2, this.cv.height * 0.45, this.cv.width / 2, this.cv.height / 2, this.cv.width * 0.62);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = v; c.fillRect(0, 0, this.cv.width, this.cv.height);
  }

  applyBloom(strength) {
    const b = this.bctx; const c = this.ctx;
    b.globalCompositeOperation = 'copy';
    if (this.canFilter) b.filter = 'blur(3px) brightness(1.3)';
    b.drawImage(this.cv, 0, 0, this.bloom.width, this.bloom.height);
    if (this.canFilter) b.filter = 'none';
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.75 * strength;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.bloom, 0, 0, this.cv.width, this.cv.height);
    c.restore();
  }

  drawGrid(c, game) {
    const pt = (i, j) => { const g = this.gpts[j * this.gw + i]; return [i * GRID + g.ox, j * GRID + g.oy]; };
    const p = game.p;
    for (let pass = 0; pass < 2; pass++) {
      c.strokeStyle = pass ? NEON.grid2 : NEON.grid;
      c.lineWidth = pass ? 0.7 : 0.45;
      c.globalAlpha = pass ? 0.55 : 0.8;
      c.beginPath();
      for (let j = 0; j < this.gh; j++) {
        if ((j % 4 === 0) !== !!pass) continue;
        for (let i = 0; i < this.gw; i++) { const [x, y] = pt(i, j); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      }
      for (let i = 0; i < this.gw; i++) {
        if ((i % 4 === 0) !== !!pass) continue;
        for (let j = 0; j < this.gh; j++) { const [x, y] = pt(i, j); if (j) c.lineTo(x, y); else c.moveTo(x, y); }
      }
      c.stroke();
    }
    // a soft light pool under the knight
    const lg = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, 70);
    lg.addColorStop(0, 'rgba(56,246,255,0.10)'); lg.addColorStop(1, 'rgba(56,246,255,0)');
    c.globalAlpha = 1; c.fillStyle = lg; c.fillRect(p.x - 70, p.y - 70, 140, 140);
  }

  drawBorder(c) {
    const pulse = 0.55 + Math.sin(this.t * 2) * 0.15;
    c.globalAlpha = pulse;
    c.lineWidth = 1.2;
    const g = c.createLinearGradient(0, 0, ARENA.w, ARENA.h);
    g.addColorStop(0, NEON.cyan); g.addColorStop(0.5, NEON.violet); g.addColorStop(1, NEON.pink);
    c.strokeStyle = g;
    c.strokeRect(2, 2, ARENA.w - 4, ARENA.h - 4);
    c.globalAlpha = 1;
  }

  glowPath(c, color, fillAlpha = 0.18, width = 1.2) {
    c.globalAlpha = fillAlpha; c.fillStyle = color; c.fill();
    c.globalAlpha = 1; c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }

  poly(c, pts) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); }

  drawKnight(c, game) {
    const p = game.p;
    if (p.inv > 0 && Math.floor(this.t * 20) % 2) return;
    c.save();
    c.translate(p.x, p.y); c.rotate(p.face);
    // thruster flicker behind, when moving
    const moving = Math.hypot(p.vx, p.vy) > 8;
    if (moving) {
      c.globalAlpha = 0.7; c.strokeStyle = NEON.pink; c.lineWidth = 1;
      const fl = 4 + Math.random() * 4;
      c.beginPath(); c.moveTo(-6, -2); c.lineTo(-6 - fl, 0); c.lineTo(-6, 2); c.stroke();
    }
    // kite shield hull pointing forward, with a visor slit
    this.poly(c, [[9, 0], [2, -6], [-6, -5], [-4, 0], [-6, 5], [2, 6]]);
    this.glowPath(c, NEON.cyan, 0.25, 1.4);
    c.strokeStyle = NEON.white; c.lineWidth = 0.9; c.globalAlpha = 0.95;
    c.beginPath(); c.moveTo(1, -2.5); c.lineTo(5, 0); c.lineTo(1, 2.5); c.stroke();
    c.beginPath(); c.arc(-1, 0, 1.4, 0, TAU); c.fillStyle = NEON.white; c.fill();
    c.restore();
  }

  drawOrbit(c, game) {
    const p = game.p; const o = game.orbit;
    // ring guide, and the wide reach as a faint dashed circle
    c.globalAlpha = 0.18 + o.t * 0.15; c.strokeStyle = o.t > 0.5 ? NEON.magenta : NEON.cyan; c.lineWidth = 0.6;
    c.beginPath(); c.arc(p.x, p.y, o.r, 0, TAU); c.stroke();
    c.setLineDash([2, 4]); c.globalAlpha = 0.12; c.strokeStyle = NEON.magenta;
    c.beginPath(); c.arc(p.x, p.y, game.stats.rWide, this.t * 0.5, this.t * 0.5 + TAU); c.stroke();
    c.setLineDash([]);
    // trails
    const col = o.t > 0.5 ? NEON.magenta : NEON.cyan;
    c.lineCap = 'round';
    for (const tr of this.trails) {
      for (let i = 1; i < tr.length; i++) {
        c.globalAlpha = (i / tr.length) * 0.55;
        c.strokeStyle = col; c.lineWidth = 1 + (i / tr.length) * 2.4;
        c.beginPath(); c.moveTo(tr[i - 1].x, tr[i - 1].y); c.lineTo(tr[i].x, tr[i].y); c.stroke();
      }
    }
    // blades: long diamonds pointing outward, leaning into the spin
    const size = game.bladeR() / 6;
    for (const b of game.blades) {
      c.save();
      c.translate(b.x, b.y); c.rotate(b.a + 0.35); c.scale(size, size);
      this.poly(c, [[9, 0], [0, -2.6], [-5, 0], [0, 2.6]]);
      this.glowPath(c, col, 0.35, 1.2);
      c.strokeStyle = NEON.white; c.lineWidth = 0.7; c.globalAlpha = 0.9;
      c.beginPath(); c.moveTo(-3, 0); c.lineTo(7, 0); c.stroke();
      c.restore();
    }
    c.globalAlpha = 1;
  }

  drawEnemy(c, e, game) {
    if (e.kind === 'ram' && e.state === 'aim') {
      // telegraph: a flashing line where it will charge
      c.globalAlpha = 0.35 + 0.35 * Math.sin(this.t * 40);
      c.strokeStyle = NEON.red; c.lineWidth = 1; c.setLineDash([4, 3]);
      c.beginPath(); c.moveTo(e.x, e.y); c.lineTo(e.x + e.dx * 160, e.y + e.dy * 160); c.stroke();
      c.setLineDash([]);
    }
    this.drawEnemyShape(c, e, 1);
    if (e.kind !== 'prism' && e.hp < e.maxHp) {
      c.globalAlpha = 0.8; c.fillStyle = NEON.white;
      c.fillRect(e.x - e.r, e.y - e.r - 4, (2 * e.r) * Math.max(0, e.hp / e.maxHp), 0.8);
    }
    void game;
  }

  drawEnemyShape(c, e, alpha) {
    const d = ENEMIES[e.kind];
    const col = e.flash > 0 ? NEON.white : NEON[d.color];
    c.save();
    c.globalAlpha = alpha;
    c.translate(e.x, e.y); c.rotate(e.face);
    const r = e.r;
    if (e.kind === 'drone') {
      this.poly(c, [[r, 0], [0, -r], [-r, 0], [0, r]]);
      this.glowPath(c, col);
      c.beginPath(); c.arc(r * 0.35, 0, 1.3, 0, TAU); c.fillStyle = NEON.white; c.globalAlpha = alpha; c.fill();
      c.rotate(this.t * 3 + e.t);
      c.strokeStyle = col; c.globalAlpha = alpha * 0.5; c.lineWidth = 0.6;
      c.strokeRect(-r * 0.45, -r * 0.45, r * 0.9, r * 0.9);
    } else if (e.kind === 'dart') {
      this.poly(c, [[r * 1.8, 0], [-r, -r], [-r * 0.4, 0], [-r, r]]);
      this.glowPath(c, col, 0.3);
    } else if (e.kind === 'brute') {
      const pts = [];
      for (let i = 0; i < 6; i++) pts.push([Math.cos((i * TAU) / 6) * r, Math.sin((i * TAU) / 6) * r]);
      this.poly(c, pts);
      this.glowPath(c, col, 0.2, 1.6);
      c.strokeStyle = col; c.lineWidth = 1.2; c.globalAlpha = alpha;
      c.beginPath(); c.moveTo(r * 0.8, -r * 0.5); c.lineTo(r * 1.5, -r * 0.35); c.moveTo(r * 0.8, r * 0.5); c.lineTo(r * 1.5, r * 0.35); c.stroke();
      c.beginPath(); c.arc(r * 0.3, 0, 2, 0, TAU); c.fillStyle = NEON.white; c.fill();
    } else if (e.kind === 'ram') {
      this.poly(c, [[r * 1.6, 0], [-r, -r * 0.9], [-r * 0.6, 0], [-r, r * 0.9]]);
      this.glowPath(c, col, e.state === 'aim' ? 0.5 : 0.2, 1.4);
      c.strokeStyle = NEON.white; c.lineWidth = 0.7; c.globalAlpha = alpha;
      c.beginPath(); c.moveTo(r * 1.6, 0); c.lineTo(r * 0.2, 0); c.stroke();
    } else if (e.kind === 'spitter') {
      this.poly(c, [[r * 1.3, 0], [-r, -r], [-r, r]]);
      this.glowPath(c, col);
      c.beginPath(); c.arc(-r * 0.15, 0, r * 0.45, 0, TAU); c.strokeStyle = col; c.globalAlpha = alpha; c.lineWidth = 0.9; c.stroke();
      const charge = (ENEMIES.spitter.fire - e.timer) / ENEMIES.spitter.fire;
      c.beginPath(); c.arc(r * 1.3, 0, 0.6 + Math.max(0, charge) * 1.8, 0, TAU); c.fillStyle = NEON.white; c.fill();
    } else if (e.kind === 'prism') {
      c.rotate(-e.face); // layers spin on their own; the eye faces the knight
      const layers = [[8, r * 1.15, NEON.violet, 0.5], [6, r * 0.85, NEON.pink, -0.9], [3, r * 0.55, NEON.cyan, 1.4]];
      for (const [n, rr, lc, spin] of layers) {
        const off = this.t * spin;
        const pts = [];
        for (let i = 0; i < n; i++) pts.push([Math.cos(off + (i * TAU) / n) * rr, Math.sin(off + (i * TAU) / n) * rr]);
        this.poly(c, pts);
        this.glowPath(c, e.flash > 0 ? NEON.white : lc, e.angry ? 0.22 : 0.12, 1.5);
      }
      c.rotate(e.face);
      c.beginPath(); c.arc(r * 0.25, 0, 3.2, 0, TAU); c.fillStyle = NEON.white; c.globalAlpha = alpha; c.fill();
      c.beginPath(); c.arc(r * 0.25 + 1, 0, 1.4, 0, TAU); c.fillStyle = e.angry ? NEON.red : NEON.violet; c.fill();
    }
    c.restore();
  }

  drawShot(c, s) {
    const col = NEON[s.color] || NEON.green;
    c.globalAlpha = 0.35; c.fillStyle = col;
    c.beginPath(); c.arc(s.x, s.y, s.r + 1.5, 0, TAU); c.fill();
    c.globalAlpha = 1; c.fillStyle = NEON.white;
    c.beginPath(); c.arc(s.x, s.y, s.r * 0.55, 0, TAU); c.fill();
    c.strokeStyle = col; c.lineWidth = 0.8;
    c.beginPath(); c.arc(s.x, s.y, s.r, 0, TAU); c.stroke();
  }

  drawShard(c, s) {
    const a = this.t * 4 + s.x;
    c.save(); c.translate(s.x, s.y); c.rotate(a);
    const z = 1.6 + s.v * 0.5;
    this.poly(c, [[0, -z * 1.4], [z, 0], [0, z * 1.4], [-z, 0]]);
    this.glowPath(c, NEON.yellow, 0.5, 0.8);
    c.restore();
  }

  // Title backdrop (and the cover): a synthwave sun over a scrolling perspective grid.
  drawHorizon(c, w, h, t) {
    const hy = Math.round(h * 0.58);
    const sky = c.createLinearGradient(0, 0, 0, hy);
    sky.addColorStop(0, '#05010d'); sky.addColorStop(0.6, '#1d0838'); sky.addColorStop(1, '#4a0f5c');
    c.fillStyle = sky; c.fillRect(0, 0, w, hy);
    // stars
    c.fillStyle = NEON.white;
    for (let i = 0; i < 90; i++) {
      const x = ((i * 9301 + 49297) % 233280) / 233280 * w; const y = ((i * 4597 + 1213) % 9973) / 9973 * hy * 0.8;
      c.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(t * 1.3 + i));
      c.fillRect(x, y, Math.max(1, w / 900), Math.max(1, w / 900));
    }
    c.globalAlpha = 1;
    // sun with stripes cut out
    const sr = h * 0.26; const scx = w / 2; const scy = hy - sr * 0.15;
    const sg = c.createLinearGradient(0, scy - sr, 0, scy + sr);
    sg.addColorStop(0, NEON.sun0); sg.addColorStop(0.65, NEON.sun1);
    c.save();
    c.beginPath(); c.arc(scx, scy, sr, 0, TAU); c.clip();
    c.fillStyle = sg; c.fillRect(scx - sr, scy - sr, sr * 2, sr * 2);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 7; i++) {
      const y = scy + sr * (0.05 + i * 0.14); const th = sr * (0.02 + i * 0.012);
      c.fillRect(scx - sr, y, sr * 2, th);
    }
    c.restore();
    c.globalCompositeOperation = 'source-over';
    // mountains
    c.fillStyle = '#0d0420';
    c.beginPath(); c.moveTo(0, hy);
    const peaks = [0, 0.08, 0.16, 0.22, 0.3, 0.36, 0.62, 0.7, 0.76, 0.84, 0.92, 1];
    const hs = [0.05, 0.16, 0.08, 0.2, 0.06, 0.1, 0.09, 0.22, 0.1, 0.17, 0.07, 0.12];
    peaks.forEach((px, i) => c.lineTo(px * w, hy - hs[i] * h));
    c.lineTo(w, hy); c.closePath(); c.fill();
    c.strokeStyle = NEON.pink; c.lineWidth = Math.max(1, w / 600); c.globalAlpha = 0.7; c.stroke();
    c.globalAlpha = 1;
    // floor
    const fl = c.createLinearGradient(0, hy, 0, h);
    fl.addColorStop(0, '#16052a'); fl.addColorStop(1, '#07020f');
    c.fillStyle = fl; c.fillRect(0, hy, w, h - hy);
    c.strokeStyle = NEON.magenta; c.lineWidth = Math.max(1, w / 700);
    c.globalAlpha = 0.85;
    for (let i = -14; i <= 14; i++) {
      c.beginPath(); c.moveTo(w / 2 + i * w * 0.02, hy); c.lineTo(w / 2 + i * w * 0.16, h); c.stroke();
    }
    const scroll = (t * 0.6) % 1;
    for (let i = 0; i < 12; i++) {
      const z = (i + scroll) / 12; const y = hy + (h - hy) * z * z;
      c.globalAlpha = 0.25 + z * 0.75;
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
    }
    c.globalAlpha = 1;
    c.strokeStyle = NEON.cyan; c.lineWidth = Math.max(1, w / 500);
    c.beginPath(); c.moveTo(0, hy); c.lineTo(w, hy); c.stroke();
  }
}
