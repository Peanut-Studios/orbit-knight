// The rules of one run. Pure logic: no DOM, runs in Node for the playtest.
// Orbit Knight: blades orbit the knight. Holding swings them wide (reach, damage),
// releasing pulls them tight (fast spin, knockback, blocks shots).
import { ARENA, RULES, ENEMIES, UPGRADES, spawnRate } from './data.js';
import { makeRng } from './rng.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;

export class Game {
  constructor(seed = 0) {
    this.rng = makeRng(seed);
    this.p = { x: ARENA.w / 2, y: ARENA.h / 2, vx: 0, vy: 0, face: 0, inv: 0 };
    this.hearts = RULES.hearts;
    this.maxHearts = RULES.hearts;
    this.stats = { blades: RULES.blades, dmgMul: 1, rWide: RULES.rWide, spinMul: 1, speedMul: 1, pickupMul: 1, guard: 0 };
    this.owned = {}; // upgrade id -> count
    this.orbit = { r: RULES.rTight, angle: 0, t: 0 };
    this.blades = []; // [{x, y, a}] this step, for hits and drawing
    this.enemies = [];
    this.shots = [];
    this.shards = [];
    this.xp = 0;
    this.need = RULES.xpFirst;
    this.level = 1;
    this.pending = 0; // level-ups not yet picked
    this.choices = null; // upgrade ids offered right now (game pauses)
    this.kills = 0;
    this.elapsed = 0;
    this.spawnAcc = 0;
    this.boss = null;
    this.bossSpawned = false;
    this.over = false;
    this.won = false;
    this.nextId = 1;
    this.events = []; // what happened this step, for the scene and sounds
    this.placeBlades();
  }

  get wave() { return Math.min(5, Math.floor(this.elapsed / RULES.waveLen) + 1); }
  get paused() { return this.over || !!this.choices; }

  // input: { tx, ty } point to walk to (or null), { kx, ky } key direction, wide: bool
  step(dt, input = {}) {
    this.events = [];
    if (this.paused) return;
    this.elapsed += dt;
    this.movePlayer(dt, input);
    this.moveOrbit(dt, !!input.wide);
    this.spawn(dt);
    this.moveEnemies(dt);
    this.moveShots(dt);
    this.bladeHits();
    this.contact();
    this.collect(dt);
  }

  movePlayer(dt, input) {
    const p = this.p;
    p.inv = Math.max(0, p.inv - dt);
    const sp = RULES.speed * this.stats.speedMul;
    let vx = 0; let vy = 0;
    const kx = input.kx || 0; const ky = input.ky || 0;
    if (kx || ky) {
      const l = Math.hypot(kx, ky);
      vx = (kx / l) * sp; vy = (ky / l) * sp;
    } else if (input.tx != null) {
      const dx = input.tx - p.x; const dy = input.ty - p.y;
      const l = Math.hypot(dx, dy);
      if (l > 2) { const k = sp * Math.min(1, l / 18); vx = (dx / l) * k; vy = (dy / l) * k; }
    }
    p.vx = vx; p.vy = vy;
    if (Math.hypot(vx, vy) > 8) p.face = Math.atan2(vy, vx);
    p.x = clamp(p.x + vx * dt, ARENA.pad, ARENA.w - ARENA.pad);
    p.y = clamp(p.y + vy * dt, ARENA.pad, ARENA.h - ARENA.pad);
  }

  moveOrbit(dt, wide) {
    const o = this.orbit; const s = this.stats;
    const target = wide ? s.rWide : RULES.rTight;
    const d = target - o.r;
    o.r += Math.sign(d) * Math.min(Math.abs(d), RULES.swing * dt);
    o.t = clamp((o.r - RULES.rTight) / (s.rWide - RULES.rTight), 0, 1);
    o.angle = (o.angle + lerp(RULES.spinTight, RULES.spinWide, o.t) * s.spinMul * dt) % TAU;
    this.placeBlades();
  }

  placeBlades() {
    const n = this.stats.blades; const o = this.orbit;
    this.blades = [];
    for (let i = 0; i < n; i++) {
      const a = o.angle + (i * TAU) / n;
      this.blades.push({ x: this.p.x + Math.cos(a) * o.r, y: this.p.y + Math.sin(a) * o.r, a });
    }
  }

  // ---------- enemies ----------
  spawn(dt) {
    const t = this.elapsed;
    if (!this.bossSpawned && t >= RULES.bossAt) {
      this.bossSpawned = true;
      this.boss = this.addEnemy('prism', ARENA.w / 2, -24);
      this.events.push({ type: 'boss' });
    }
    if (Math.floor((t - dt) / RULES.waveLen) !== Math.floor(t / RULES.waveLen) && !this.bossSpawned) {
      this.events.push({ type: 'wave', n: this.wave });
    }
    const rate = this.bossSpawned ? 0.7 : spawnRate(t);
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length >= 90) continue;
      const kind = this.bossSpawned ? this.rng.pick(['drone', 'dart']) : this.pickKind(t);
      const [x, y] = this.edgePoint();
      this.addEnemy(kind, x, y);
    }
  }

  pickKind(t) {
    const weights = { drone: 5, dart: 3, brute: 1.4, ram: 1.4, spitter: 1.3 };
    const open = Object.keys(weights).filter((k) => t >= ENEMIES[k].from);
    let total = 0;
    for (const k of open) total += weights[k];
    let r = this.rng.next() * total;
    for (const k of open) { r -= weights[k]; if (r <= 0) return k; }
    return open[0];
  }

  edgePoint() {
    const side = this.rng.int(0, 3); const m = 14;
    if (side === 0) return [this.rng.next() * ARENA.w, -m];
    if (side === 1) return [ARENA.w + m, this.rng.next() * ARENA.h];
    if (side === 2) return [this.rng.next() * ARENA.w, ARENA.h + m];
    return [-m, this.rng.next() * ARENA.h];
  }

  addEnemy(kind, x, y) {
    const d = ENEMIES[kind];
    const scale = d.boss ? 1 : 1 + this.elapsed / 160;
    const e = {
      id: this.nextId++, kind, x, y, r: d.r, hp: d.hp * scale, maxHp: d.hp * scale, face: 0,
      kx: 0, ky: 0, hitCd: 0, t: this.rng.next() * 10, state: 'walk', timer: 1 + this.rng.next() * 2, dx: 0, dy: 0, flash: 0,
    };
    this.enemies.push(e);
    return e;
  }

  moveEnemies(dt) {
    const p = this.p;
    for (const e of this.enemies) {
      const d = ENEMIES[e.kind];
      e.t += dt; e.hitCd = Math.max(0, e.hitCd - dt); e.flash = Math.max(0, e.flash - dt);
      const dx = p.x - e.x; const dy = p.y - e.y; const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l; const uy = dy / l;
      let vx = ux * d.speed; let vy = uy * d.speed;
      e.face = Math.atan2(uy, ux);
      if (e.kind === 'dart') {
        const w = Math.sin(e.t * 5) * 0.9;
        vx = (ux - uy * w) * d.speed; vy = (uy + ux * w) * d.speed;
        e.face = Math.atan2(vy, vx);
      } else if (e.kind === 'ram') {
        e.timer -= dt;
        if (e.state === 'walk' && e.timer <= 0 && l < 150) {
          e.state = 'aim'; e.timer = 0.75; e.dx = ux; e.dy = uy;
          this.events.push({ type: 'aim', id: e.id });
        } else if (e.state === 'aim') {
          vx = 0; vy = 0; e.face = Math.atan2(e.dy, e.dx);
          if (e.timer <= 0) { e.state = 'dash'; e.timer = 0.6; }
        } else if (e.state === 'dash') {
          vx = e.dx * d.dash; vy = e.dy * d.dash; e.face = Math.atan2(e.dy, e.dx);
          if (e.timer <= 0) { e.state = 'walk'; e.timer = 2.4; }
        }
      } else if (e.kind === 'spitter') {
        const away = l < d.keep - 15 ? -1 : l > d.keep + 15 ? 1 : 0;
        const sx = -uy * 0.7; const sy = ux * 0.7; // strafe
        vx = (ux * away + sx) * d.speed; vy = (uy * away + sy) * d.speed;
        e.timer -= dt;
        if (e.timer <= 0 && l < 200 && this.inside(e)) {
          e.timer = d.fire;
          this.fire(e.x + ux * 8, e.y + uy * 8, ux * 115, uy * 115, 'green');
        }
      } else if (e.kind === 'prism') {
        this.bossAct(e, dt, ux, uy);
        if (e.y < 40) { vx = 0; vy = 30; }
      }
      // knockback decays fast
      e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt;
      const k = Math.exp(-dt * 9);
      e.kx *= k; e.ky *= k;
      if (this.inside(e, -4)) { e.x = clamp(e.x, 0, ARENA.w); e.y = clamp(e.y, 0, ARENA.h); }
    }
    // light separation so swarms spread out
    const es = this.enemies;
    for (let i = 0; i < es.length; i++) {
      for (let j = i + 1; j < es.length; j++) {
        const a = es[i]; const b = es[j];
        const min = a.r + b.r;
        const d2 = dist2(a.x, a.y, b.x, b.y);
        if (d2 > 0 && d2 < min * min) {
          const l = Math.sqrt(d2); const push = (min - l) * 0.5;
          const nx = (a.x - b.x) / l; const ny = (a.y - b.y) / l;
          const wa = a.kind === 'prism' ? 0 : 1; const wb = b.kind === 'prism' ? 0 : 1;
          a.x += nx * push * wa; a.y += ny * push * wa; b.x -= nx * push * wb; b.y -= ny * push * wb;
        }
      }
    }
  }

  inside(e, m = 0) { return e.x > m && e.x < ARENA.w - m && e.y > m && e.y < ARENA.h - m; }

  bossAct(e, dt, ux, uy) {
    const angry = e.hp < e.maxHp / 2;
    e.timer -= dt;
    e.summon = (e.summon ?? 6) - dt;
    if (e.timer <= 0 && e.y > 30) {
      e.timer = angry ? 2.2 : 3.2;
      const n = angry ? 16 : 12;
      const off = e.t * 0.7;
      for (let i = 0; i < n; i++) {
        const a = off + (i * TAU) / n;
        this.fire(e.x + Math.cos(a) * 22, e.y + Math.sin(a) * 22, Math.cos(a) * 70, Math.sin(a) * 70, 'violet');
      }
      this.events.push({ type: 'ring', x: e.x, y: e.y });
    }
    if (e.summon <= 0) {
      e.summon = angry ? 5 : 7;
      for (let i = 0; i < 3; i++) {
        const a = this.rng.next() * TAU;
        this.addEnemy('drone', e.x + Math.cos(a) * 30, e.y + Math.sin(a) * 30);
      }
    }
    if (angry && !e.angry) { e.angry = true; this.events.push({ type: 'enrage', x: e.x, y: e.y }); }
    void ux; void uy;
  }

  fire(x, y, vx, vy, color) {
    this.shots.push({ x, y, vx, vy, r: 3, life: 6, color });
    this.events.push({ type: 'shot', x, y, color });
  }

  moveShots(dt) {
    const p = this.p;
    for (const s of this.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.life > 0 && p.inv <= 0 && dist2(s.x, s.y, p.x, p.y) < (RULES.bodyR + s.r) ** 2) {
        s.life = 0;
        this.hurt(s.x, s.y);
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0 && s.x > -20 && s.x < ARENA.w + 20 && s.y > -40 && s.y < ARENA.h + 20);
  }

  // ---------- the blades ----------
  bladeR() { return RULES.bladeR * (1 + 0.5 * this.stats.guard * (1 - this.orbit.t)); }

  bladeHits() {
    const t = this.orbit.t; const br = this.bladeR();
    const dmg = RULES.dmg * this.stats.dmgMul * (1 + RULES.wideDmg * t);
    const kb = lerp(RULES.kbTight * (1 + 0.4 * this.stats.guard), RULES.kbWide, t);
    for (const s of this.shots) {
      for (const b of this.blades) {
        if (s.life > 0 && dist2(s.x, s.y, b.x, b.y) < (br + s.r + 1) ** 2) {
          s.life = 0;
          this.events.push({ type: 'block', x: s.x, y: s.y });
        }
      }
    }
    for (const e of this.enemies) {
      if (e.hitCd > 0 || e.hp <= 0) continue;
      for (const b of this.blades) {
        if (dist2(e.x, e.y, b.x, b.y) >= (e.r + br) ** 2) continue;
        e.hp -= dmg; e.hitCd = RULES.hitCd; e.flash = 0.12;
        const dx = e.x - this.p.x; const dy = e.y - this.p.y; const l = Math.hypot(dx, dy) || 1;
        const heavy = e.kind === 'prism' ? 0.04 : e.kind === 'brute' ? 0.6 : 1;
        e.kx += (dx / l) * kb * heavy; e.ky += (dy / l) * kb * heavy;
        this.events.push({ type: 'hit', x: e.x, y: e.y, dmg: Math.round(dmg), wide: t > 0.5, kind: e.kind });
        if (e.hp <= 0) this.kill(e);
        break;
      }
    }
    this.enemies = this.enemies.filter((e) => e.hp > 0);
  }

  kill(e) {
    this.kills += 1;
    const d = ENEMIES[e.kind];
    this.events.push({ type: 'kill', x: e.x, y: e.y, kind: e.kind, boss: !!d.boss });
    if (d.xp) this.shards.push({ x: e.x, y: e.y, v: d.xp, pull: false, t: 0 });
    if (d.boss) {
      this.won = true; this.over = true; this.boss = null;
      this.events.push({ type: 'win' });
    }
  }

  contact() {
    const p = this.p;
    if (p.inv > 0) return;
    for (const e of this.enemies) {
      if (dist2(e.x, e.y, p.x, p.y) < (e.r + RULES.bodyR - 1) ** 2) { this.hurt(e.x, e.y); return; }
    }
  }

  hurt(x, y) {
    const p = this.p;
    this.hearts -= 1;
    p.inv = RULES.invuln;
    this.events.push({ type: 'hurt', x, y });
    for (const e of this.enemies) {
      const dx = e.x - p.x; const dy = e.y - p.y; const l = Math.hypot(dx, dy) || 1;
      if (l < 50 && e.kind !== 'prism') { e.kx += (dx / l) * 220; e.ky += (dy / l) * 220; }
      if (e.kind === 'ram' && e.state === 'dash') { e.state = 'walk'; e.timer = 2; }
    }
    if (this.hearts <= 0) { this.hearts = 0; this.over = true; this.events.push({ type: 'over' }); }
  }

  // ---------- shards and levels ----------
  collect(dt) {
    const p = this.p; const reach = RULES.pickup * this.stats.pickupMul;
    for (const s of this.shards) {
      s.t += dt;
      const d2 = dist2(s.x, s.y, p.x, p.y);
      if (d2 < reach * reach) s.pull = true;
      if (s.pull) {
        const l = Math.sqrt(d2) || 1; const sp = 140 + s.t * 60;
        s.x += ((p.x - s.x) / l) * sp * dt; s.y += ((p.y - s.y) / l) * sp * dt;
      }
      if (d2 < (RULES.bodyR + 4) ** 2) { s.v = -s.v; this.gain(-s.v); }
    }
    this.shards = this.shards.filter((s) => s.v > 0);
  }

  gain(v) {
    this.xp += v;
    this.events.push({ type: 'shard' });
    while (this.xp >= this.need) {
      this.xp -= this.need;
      this.level += 1;
      this.need += RULES.xpGrow;
      this.pending += 1;
      this.events.push({ type: 'level', level: this.level });
    }
    if (this.pending && !this.choices) this.offer();
  }

  available() { return Object.keys(UPGRADES).filter((id) => (this.owned[id] || 0) < UPGRADES[id].max); }

  offer() {
    const open = this.available();
    if (!open.length) { this.pending = 0; this.hearts = Math.min(this.maxHearts, this.hearts + 1); return; }
    this.choices = this.rng.pickDistinct(open, 3);
  }

  // The level-up pick. Returns true if it was one of the choices.
  choose(id) {
    if (!this.choices || !this.choices.includes(id)) return false;
    this.owned[id] = (this.owned[id] || 0) + 1;
    const s = this.stats;
    if (id === 'blade') s.blades += 1;
    else if (id === 'edge') s.dmgMul += 0.3;
    else if (id === 'chain') s.rWide += 9;
    else if (id === 'spin') s.spinMul += 0.18;
    else if (id === 'boots') s.speedMul += 0.14;
    else if (id === 'magnet') s.pickupMul += 0.6;
    else if (id === 'heart') { this.maxHearts += 1; this.hearts = Math.min(this.maxHearts, this.hearts + 2); }
    else if (id === 'guard') s.guard += 1;
    this.pending -= 1;
    this.choices = null;
    this.placeBlades();
    this.events.push({ type: 'upgrade', id });
    if (this.pending > 0) this.offer();
    return true;
  }
}
