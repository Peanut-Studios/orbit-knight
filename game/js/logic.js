// The rules of one run. Pure logic: no DOM, runs in Node for the playtest.
// Orbit Knight: MOMENTUM FLAIL. Each blade hangs on a tether and is swung by the knight's
// movement (no attack button). Fast blades ("wide", blade.t near 1) hit up to 3x harder;
// slow blades ("tight", t near 0) still circle as a guard: big knockback, they block shots.
// orbit.t = mean blade speed 0..1, orbit.r = tether length. blades[i] = {x,y,a,vx,vy,t,h}
// (a = angle from the knight, h = heading of the blade's motion, t = its speed 0..1).
//
// ---------------------------------------------------------------------------
// CONTRACT FOR THE SCENE AND SOUND (read this before drawing or sounding things)
//
// Enemy kinds (ENEMIES in data.js; e.face is always set, toward the knight or the movement):
//   drone, dart, brute, ram, spitter, prism (boss)   drawn by scene.js
//   mote       tiny, comes in packs, wobbles
//   splitter   breaks into 3 splitlings when killed
//   splitling  small fast piece of a splitter
//   warden     front shield: blades that touch it within RULES.shieldArc of e.face are
//              deflected. It turns slowly (e.face lags), so hit it from the side (swing wide).
//   bomber     e.state 'walk' | 'fuse' (e.timer = fuse left, ENEMIES.bomber.fuse total).
//              Explodes when killed or when the fuse ends; the blast hurts the knight too.
//   sniper     e.state 'walk' | 'aim' | 'cool'. While aiming it owns a laser hazard.
// Enemy fields added: id, elite (bool: glowing tougher version, bigger r, drops a chest),
//   kx/ky knockback, hitCd, dead, phase (boss: 1..3), shield (boss: >0 = invulnerable s),
//   attack (boss: name of the current attack).
//
// Shots: game.shots [{x,y,vx,vy,r,life,color, kind?, friendly?, dmg?}]
//   kind undefined = round orb (scene.js). kind 'spike' = boss fan shard (fast, elongated).
//   kind 'mirror' (friendly: true) = a shot reflected by Mirror Guard, homes on enemies.
//
// Hazards: game.hazards [...] world objects drawn by shapes.drawHazard:
//   {kind:'laser', x,y,a,len,w, off, phase:'warn'|'fire', t, warn, dur, owner, boss, color}
//       a beam from (x,y)+off along angle a. 'warn' = telegraph, 'fire' = hurts. t = time in phase.
//   {kind:'blast', x,y,r,t,fuse, owner?, boss?}  a circle that explodes when t reaches fuse.
//   {kind:'fire', x,y,r,life,max, friendly}      Ember Trail burning patch (hurts enemies).
//   {kind:'boomer', x,y,vx,vy,a,r,t, back, friendly}  a detached boomerang blade (hurts enemies).
//
// Other public state: aegis {on, cd, max} (shield charge), streak (kills since last hit),
//   phoenixUsed, calm (s of breather left), nextFormation (seconds to the next authored event).
//
// Events (game.events, rebuilt every step):
//   hit {x,y,dmg,wide,kind,crit,elite}  kill {x,y,kind,boss,elite}  hurt {x,y}
//   block {x,y}  boss  ring {x,y}  enrage {x,y}  level {level}  win  over  aim {id}
//   shot {x,y,color,kind}  wave {n}  upgrade {id}  shard
//   formation {shape:'ring'|'line'|'pack', kind, n, side?}   breather {dur}
//   elite {x,y,kind}            an elite spawned
//   split {x,y,n}               a splitter broke apart
//   deflect {x,y,boss?}         a blade bounced off a warden shield or the shielded boss
//   fuse {x,y,r}                a blast started its countdown (bomber or boss shatter)
//   explode {x,y,r,boss?}       a blast went off
//   laser {x,y,a,len,phase:'warn'|'fire',boss}  a laser was telegraphed / fired
//   chest {x,y}                 a chest (from an elite) was picked up: a free upgrade
//   crit {x,y,dmg}  chain {pts:[[x,y],...]}  reflect {x,y}  boomer {x,y}  nova {x,y,r}
//   zap {x,y,r}  heal {x,y}  shield {x,y} (aegis ate a hit)  shieldup  revive {x,y}
//   evolve {id}  phase {n} (boss phase 2 or 3)  summon {x,y}
// Shards: game.shards [{x,y,v,pull,t, chest?}]  chest: true = elite chest (a free pick).
// ---------------------------------------------------------------------------
import { ARENA, RULES, ENEMIES, UPGRADES, RARITY, TIMELINE, BOSS, spawnRate } from './data.js';
import { makeRng } from './rng.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
// distance from point to a segment starting at (x,y) along angle a for len
function segDist(px, py, x, y, a, len) {
  const ux = Math.cos(a); const uy = Math.sin(a);
  const along = clamp((px - x) * ux + (py - y) * uy, 0, len);
  return Math.hypot(px - (x + ux * along), py - (y + uy * along));
}

export class Game {
  constructor(seed = 0) {
    this.rng = makeRng(seed);
    this.p = { x: ARENA.w / 2, y: ARENA.h / 2, vx: 0, vy: 0, face: 0, inv: 0 };
    this.hearts = RULES.hearts;
    this.maxHearts = RULES.hearts;
    this.stats = { blades: RULES.blades, dmgMul: 1, rWide: RULES.rWide, spinMul: 1, speedMul: 1, pickupMul: 1, guard: 0, xpMul: 1 };
    this.owned = {}; // upgrade id -> count
    this.orbit = { r: RULES.rTight, angle: 0, t: 0 };
    this.blades = []; // [{x, y, a, vx, vy, t, h}] this step, for hits and drawing
    this.spinSign = 1;
    this.bobs = []; // the flail: one bob per blade {x, y, vx, vy}
    this.enemies = [];
    this.shots = [];
    this.shards = [];
    this.hazards = [];
    this.xp = 0;
    this.need = RULES.xpFirst;
    this.level = 1;
    this.pending = 0; // level-ups not yet picked
    this.choices = null; // upgrade ids offered right now (game pauses)
    this.kills = 0;
    this.elapsed = 0;
    this.spawnAcc = 0;
    this.tl = 0; // next TIMELINE index
    this.calm = 0;
    this.boss = null;
    this.bossSpawned = false;
    this.over = false;
    this.won = false;
    this.nextId = 1;
    this.wasWide = false;
    this.swingPeak = 0;
    this.cds = { boomer: 0, nova: 0, chain: 0, ember: 0, deflect: 0 };
    this.emberI = 0;
    this.aegis = { on: false, cd: 0, max: 0 };
    this.streak = 0;
    this.phoenixUsed = false;
    this.events = []; // what happened this step, for the scene and sounds
    this.placeBlades();
  }

  get wave() { return Math.min(5, Math.floor(this.elapsed / RULES.waveLen) + 1); }
  get paused() { return this.over || !!this.choices; }
  get nextFormation() { const n = TIMELINE[this.tl]; return n ? n.t - this.elapsed : Infinity; }
  lv(id) { return this.owned[id] || 0; }
  hpScale() { return 1 + this.elapsed / RULES.hpGrow; }

  // input: { tx, ty } point to walk to (or null), { kx, ky } key direction. No attack input.
  step(dt, input = {}) {
    this.events = [];
    if (this.paused) return;
    this.elapsed += dt;
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    this.movePlayer(dt, input);
    this.moveOrbit(dt);
    this.spawn(dt);
    this.moveEnemies(dt);
    this.moveShots(dt);
    this.moveHazards(dt);
    this.bladeHits();
    this.contact();
    this.tickAegis(dt);
    this.enemies = this.enemies.filter((e) => !e.dead);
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
      if (l > 2) { const k = sp * Math.min(1, l / 14); vx = (dx / l) * k; vy = (dy / l) * k; }
    }
    // momentum: the knight eases toward the wanted velocity (the flail feels the weight)
    const a = 1 - Math.exp(-dt * RULES.accel);
    vx = p.vx + (vx - p.vx) * a; vy = p.vy + (vy - p.vy) * a;
    if (Math.hypot(vx, vy) < 0.5) { vx = 0; vy = 0; }
    p.ax = (vx - p.vx) / dt; p.ay = (vy - p.vy) / dt;
    p.vx = vx; p.vy = vy;
    if (Math.hypot(vx, vy) > 4) p.face = Math.atan2(vy, vx);
    p.x = clamp(p.x + vx * dt, ARENA.pad, ARENA.w - ARENA.pad);
    p.y = clamp(p.y + vy * dt, ARENA.pad, ARENA.h - ARENA.pad);
  }

  // tether length for a blade swinging at speed t (0..1): slow blades reel in close as a
  // guard, fast blades fly out to full reach
  tether(t = 1) { return lerp(RULES.rTight, this.stats.rWide - RULES.tetherShort, t); }

  // The flail: blades are bobs on rigid tethers. Moving drags them; turning whips them.
  moveOrbit(dt) {
    const o = this.orbit; const s = this.stats; const p = this.p;
    const n = s.blades;
    // idle drive: blades keep circling the knight at a guard speed (Overclock, Sunwheel push harder)
    const idle = RULES.idleSpin * RULES.rTight * s.spinMul * (this.lv('sunwheel') ? 1.6 : 1);
    const drag = Math.exp(-dt * RULES.flailDrag);
    for (const bob of this.bobs) {
      const x0 = bob.x; const y0 = bob.y;
      let dx = bob.x - p.x; let dy = bob.y - p.y; let l = Math.hypot(dx, dy) || 1;
      const tx = (-dy / l) * this.spinSign; const ty = (dx / l) * this.spinSign;
      // relative velocity to the knight
      // (a bob keeps its momentum when the knight speeds up or turns: that is the whip)
      let rvx = bob.vx - p.vx - (p.ax || 0) * dt * RULES.whip; let rvy = bob.vy - p.vy - (p.ay || 0) * dt * RULES.whip;
      const vt = rvx * tx + rvy * ty;
      if (vt < idle) { const push = Math.min(idle - vt, RULES.drive * dt); rvx += tx * push; rvy += ty * push; }
      rvx *= drag; rvy *= drag;
      bob.x += (p.vx + rvx) * dt; bob.y += (p.vy + rvy) * dt;
      // the tether: reels out with speed, then holds the blade exactly at its length
      const sp = Math.hypot(bob.vx, bob.vy);
      const want = this.tether(clamp((sp - RULES.slowSpeed) / (RULES.fastSpeed - RULES.slowSpeed), 0, 1));
      bob.len += (want - bob.len) * (1 - Math.exp(-dt * (want > bob.len ? RULES.reelOut : RULES.reelIn)));
      const len = bob.len;
      dx = bob.x - p.x; dy = bob.y - p.y; l = Math.hypot(dx, dy) || 1;
      bob.x = p.x + (dx / l) * len; bob.y = p.y + (dy / l) * len;
      bob.vx = (bob.x - x0) / dt; bob.vy = (bob.y - y0) / dt;
    }
    // blades push apart so they fan out around the knight
    const minA = Math.min(1.2, (TAU / n) * 0.8);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const A = this.bobs[i]; const B = this.bobs[j];
        const ai = Math.atan2(A.y - p.y, A.x - p.x); const aj = Math.atan2(B.y - p.y, B.x - p.x);
        const d = angDiff(ai, aj);
        if (Math.abs(d) >= minA) continue;
        const push = (minA - Math.abs(d)) * 0.5 * Math.sign(d || 1);
        const na = ai + push; const nb = aj - push;
        A.x = p.x + Math.cos(na) * A.len; A.y = p.y + Math.sin(na) * A.len;
        B.x = p.x + Math.cos(nb) * B.len; B.y = p.y + Math.sin(nb) * B.len;
      }
    }
    this.placeBlades();
    const tPrev = o.t;
    o.r = this.bobs.reduce((m, b) => m + b.len, 0) / Math.max(1, this.bobs.length);
    o.t = this.blades.length ? this.blades.reduce((m, b) => m + b.t, 0) / this.blades.length : 0;
    o.angle = this.blades.length ? this.blades[0].a : 0;
    // the end of a big swing fires the release effects (boomerangs, the nova)
    if (o.t > this.swingPeak) this.swingPeak = o.t;
    if (this.swingPeak > 0.75 && o.t < 0.4) { this.swingPeak = 0; this.release(); }
    if (o.t < 0.2) this.swingPeak = Math.min(this.swingPeak, 0.3);
    void tPrev;
    // Ember Trail: wide blades drop burning patches
    const ember = this.lv('ember');
    if (ember && this.cds.ember <= 0 && this.blades.length) {
      const b = this.blades[this.emberI++ % this.blades.length];
      if (b.t > 0.6) { this.cds.ember = 0.07; this.addFire(b.x, b.y, 1.1 + 0.4 * ember); }
    }
  }

  placeBlades() {
    const p = this.p; const n = this.stats.blades; const len = RULES.rTight;
    // add bobs for new blades, spread around the knight
    while (this.bobs.length < n) {
      const a = this.orbit.angle + (this.bobs.length * TAU) / n;
      this.bobs.push({ x: p.x + Math.cos(a) * len, y: p.y + Math.sin(a) * len, vx: 0, vy: 0, len });
    }
    this.blades = this.bobs.slice(0, this.stats.blades).map((b) => {
      const sp = Math.hypot(b.vx, b.vy);
      const t = clamp((sp - RULES.slowSpeed) / (RULES.fastSpeed - RULES.slowSpeed), 0, 1);
      return { x: b.x, y: b.y, a: Math.atan2(b.y - p.y, b.x - p.x), vx: b.vx, vy: b.vy, t, h: sp > 1 ? Math.atan2(b.vy, b.vx) : 0 };
    });
  }

  // letting go after a full swing: boomerangs and the nova
  release() {
    const p = this.p;
    const bl = this.lv('boomer');
    if (bl && this.cds.boomer <= 0) {
      const twin = this.lv('twinmoon');
      this.cds.boomer = twin ? 0.7 : 2.2 / bl;
      const target = this.nearestEnemy(p.x, p.y, 240);
      const n = twin ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const b = this.blades[i % this.blades.length];
        // thrown from the blade straight at the nearest enemy (or where the knight faces)
        const base = target ? Math.atan2(target.y - b.y, target.x - b.x) : p.face;
        const a = base + (n > 1 ? (i - 0.5) * 0.5 : 0);
        this.hazards.push({ kind: 'boomer', friendly: true, x: b.x, y: b.y, vx: Math.cos(a) * 340, vy: Math.sin(a) * 340, a: 0, r: twin ? 10 : 6, t: 0, back: false, hits: new Map() });
      }
      this.events.push({ type: 'boomer', x: p.x, y: p.y });
    }
    const nl = this.lv('nova');
    if (nl && this.cds.nova <= 0) {
      this.cds.nova = (4.5 - nl) * (this.lv('supernova') ? 0.5 : 1);
      const r = this.stats.rWide + 12;
      const dmg = 22 * nl * this.stats.dmgMul * this.hpScale() * 0.7;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = e.x - p.x; const dy = e.y - p.y; const l = Math.hypot(dx, dy) || 1;
        if (l > r + e.r) continue;
        const heavy = this.heavy(e);
        e.kx += (dx / l) * 260 * heavy; e.ky += (dy / l) * 260 * heavy;
        this.damage(e, dmg, {});
      }
      for (const s of this.shots) if (!s.friendly && dist2(s.x, s.y, p.x, p.y) < r * r) { s.life = 0; }
      if (this.lv('supernova')) {
        for (let i = 0; i < 12; i++) { const a = (i * TAU) / 12; this.addFire(p.x + Math.cos(a) * r * 0.8, p.y + Math.sin(a) * r * 0.8, 2.2); }
      }
      this.events.push({ type: 'nova', x: p.x, y: p.y, r });
    }
  }

  addFire(x, y, life) {
    if (this.hazards.length > 160) return;
    this.hazards.push({ kind: 'fire', friendly: true, x, y, r: 7, life, max: life, tick: 0 });
  }

  // ---------- spawning: the wave director ----------
  spawn(dt) {
    const t = this.elapsed;
    if (!this.bossSpawned && t >= RULES.bossAt) {
      this.bossSpawned = true;
      this.boss = this.addEnemy('prism', ARENA.w / 2, -24);
      this.boss.phase = 1; this.boss.step = 0; this.boss.shield = 0; this.boss.timer = 2.5;
      this.events.push({ type: 'boss' });
    }
    if (Math.floor((t - dt) / RULES.waveLen) !== Math.floor(t / RULES.waveLen) && !this.bossSpawned) {
      this.events.push({ type: 'wave', n: this.wave });
    }
    // authored pattern events
    while (!this.bossSpawned && this.tl < TIMELINE.length && TIMELINE[this.tl].t <= t) this.formation(TIMELINE[this.tl++]);
    this.calm = Math.max(0, this.calm - dt);
    // the trickle
    const rate = this.bossSpawned ? BOSS.trickle[this.boss ? this.boss.phase - 1 : 0] : this.calm > 0 ? 0 : spawnRate(t);
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length >= RULES.maxEnemies) continue;
      const kind = this.bossSpawned ? this.rng.pick(BOSS.trickleKinds) : this.pickKind(t);
      const [x, y] = this.edgePoint();
      const n = ENEMIES[kind].pack || 1;
      for (let i = 0; i < n; i++) {
        const e = this.addEnemy(kind, x + (this.rng.next() - 0.5) * 16, y + (this.rng.next() - 0.5) * 16);
        if (n === 1 && !this.bossSpawned && t >= RULES.elite.from && this.rng.next() < RULES.elite.chance) this.makeElite(e);
      }
    }
  }

  formation(f) {
    const p = this.p;
    if (f.do === 'breather') { this.calm = f.dur; this.events.push({ type: 'breather', dur: f.dur }); return; }
    if (f.do === 'elite') {
      const [x, y] = this.edgePoint();
      this.makeElite(this.addEnemy(f.kind, x, y));
      return;
    }
    if (f.do === 'ring') {
      const off = this.rng.next() * TAU;
      for (let i = 0; i < f.n; i++) {
        const a = off + (i * TAU) / f.n;
        this.addEnemy(f.kind, p.x + Math.cos(a) * f.r, p.y + Math.sin(a) * f.r);
      }
    } else if (f.do === 'line') {
      const side = f.side; const m = 16;
      for (let i = 0; i < f.n; i++) {
        const u = (i + 0.5) / f.n;
        let x; let y; let dx = 0; let dy = 0;
        if (side === 'left') { x = -m; y = u * ARENA.h; dx = 1; } else if (side === 'right') { x = ARENA.w + m; y = u * ARENA.h; dx = -1; } else if (side === 'top') { x = u * ARENA.w; y = -m; dy = 1; } else { x = u * ARENA.w; y = ARENA.h + m; dy = -1; }
        const e = this.addEnemy(f.kind, x, y);
        e.state = 'march'; e.dx = dx; e.dy = dy; e.timer = 3.2; e.face = Math.atan2(dy, dx);
      }
    } else if (f.do === 'pack') {
      const [x, y] = this.edgePoint();
      for (let i = 0; i < f.n; i++) this.addEnemy(f.kind, x + (this.rng.next() - 0.5) * 24, y + (this.rng.next() - 0.5) * 24);
    }
    this.events.push({ type: 'formation', shape: f.do, kind: f.kind, n: f.n, side: f.side });
  }

  pickKind(t) {
    const open = Object.keys(ENEMIES).filter((k) => ENEMIES[k].w && t >= ENEMIES[k].from);
    let total = 0;
    for (const k of open) total += ENEMIES[k].w;
    let r = this.rng.next() * total;
    for (const k of open) { r -= ENEMIES[k].w; if (r <= 0) return k; }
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
    const scale = d.boss ? 1 : this.hpScale();
    const p = this.p;
    const e = {
      id: this.nextId++, kind, x, y, r: d.r, hp: d.hp * scale, maxHp: d.hp * scale, face: Math.atan2(p.y - y, p.x - x),
      kx: 0, ky: 0, hitCd: 0, t: this.rng.next() * 10, state: 'walk', timer: 1 + this.rng.next() * 2, dx: 0, dy: 0, flash: 0,
      elite: false, dead: false, angry: false, spd: d.speed,
    };
    this.enemies.push(e);
    return e;
  }

  makeElite(e) {
    const E = RULES.elite;
    e.elite = true; e.hp *= E.hp; e.maxHp *= E.hp; e.r *= E.r; e.spd *= E.speed;
    this.events.push({ type: 'elite', x: e.x, y: e.y, kind: e.kind });
    return e;
  }

  heavy(e) { return e.kind === 'prism' ? 0.04 : (ENEMIES[e.kind].heavy || 1) * (e.elite ? 0.55 : 1); }

  nearestEnemy(x, y, maxD, skip) {
    let best = null; let bd = maxD * maxD;
    for (const e of this.enemies) {
      if (e.dead || (skip && skip.has(e))) continue;
      const d = dist2(e.x, e.y, x, y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  moveEnemies(dt) {
    const p = this.p;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = ENEMIES[e.kind];
      const sp = e.spd;
      e.t += dt; e.hitCd = Math.max(0, e.hitCd - dt); e.flash = Math.max(0, e.flash - dt);
      const dx = p.x - e.x; const dy = p.y - e.y; const l = Math.hypot(dx, dy) || 1;
      const ux = dx / l; const uy = dy / l;
      let vx = ux * sp; let vy = uy * sp;
      e.face = Math.atan2(uy, ux);
      if (e.state === 'march') {
        // formation line: sweep straight across, then hunt
        vx = e.dx * sp * 1.3; vy = e.dy * sp * 1.3; e.face = Math.atan2(e.dy, e.dx);
        e.timer -= dt;
        if (e.timer <= 0) { e.state = 'walk'; e.timer = 1; }
      } else if (e.kind === 'dart' || e.kind === 'mote' || e.kind === 'splitling') {
        const w = Math.sin(e.t * (e.kind === 'dart' ? 5 : 7)) * (e.kind === 'dart' ? 0.9 : 0.6);
        vx = (ux - uy * w) * sp; vy = (uy + ux * w) * sp;
        e.face = Math.atan2(vy, vx);
      } else if (e.kind === 'warden') {
        // turns slowly toward the knight: its shield lags behind fast movement
        const want = Math.atan2(uy, ux);
        e.aim = e.aim ?? want;
        const da = angDiff(want, e.aim); const turn = d.turn * dt;
        e.aim += clamp(da, -turn, turn);
        e.face = e.aim;
        vx = Math.cos(e.aim) * sp; vy = Math.sin(e.aim) * sp;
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
        vx = (ux * away + sx) * sp; vy = (uy * away + sy) * sp;
        e.timer -= dt;
        if (e.timer <= 0 && l < 200 && this.inside(e)) {
          e.timer = d.fire * (e.elite ? 0.6 : 1);
          this.fire(e.x + ux * 8, e.y + uy * 8, ux * 115, uy * 115, 'green');
          if (e.elite) for (const s of [-0.3, 0.3]) this.fire(e.x + ux * 8, e.y + uy * 8, Math.cos(e.face + s) * 115, Math.sin(e.face + s) * 115, 'green');
        }
      } else if (e.kind === 'bomber') {
        if (e.state === 'walk') {
          vx = ux * sp * 1.0; vy = uy * sp * 1.0;
          if (l < d.near + e.r && this.inside(e)) {
            e.state = 'fuse'; e.timer = d.fuse;
            const r = d.blast * (e.elite ? 1.4 : 1);
            this.hazards.push({ kind: 'blast', x: e.x, y: e.y, r, t: 0, fuse: d.fuse, owner: e.id });
            this.events.push({ type: 'fuse', x: e.x, y: e.y, r });
          }
        } else {
          vx = ux * sp * 0.15; vy = uy * sp * 0.15;
          e.timer -= dt;
          if (e.timer <= 0) this.damage(e, Infinity, { raw: true });
        }
      } else if (e.kind === 'sniper') {
        e.timer -= dt;
        if (e.state === 'walk') {
          const away = l < d.keep - 20 ? -1 : l > d.keep + 20 ? 1 : 0;
          vx = (ux * away - uy * 0.5) * sp; vy = (uy * away + ux * 0.5) * sp;
          if (e.timer <= 0 && this.inside(e, 8) && l < 300) {
            e.state = 'aim'; e.timer = d.aim;
            const h = { kind: 'laser', x: e.x, y: e.y, a: e.face, len: 560, w: e.elite ? 6 : 4, off: e.r, phase: 'warn', t: 0, warn: d.aim, dur: 0.18, owner: e.id, track: d.track, boss: false, color: 'azure' };
            this.hazards.push(h);
            this.events.push({ type: 'laser', x: h.x, y: h.y, a: h.a, len: h.len, phase: 'warn', boss: false });
          }
        } else if (e.state === 'aim') {
          vx = 0; vy = 0;
          const h = this.hazards.find((z) => z.kind === 'laser' && z.owner === e.id);
          if (h) e.face = h.a;
          if (e.timer <= 0) { e.state = 'cool'; e.timer = 0.5; }
        } else {
          vx = 0; vy = 0;
          if (e.timer <= 0) { e.state = 'walk'; e.timer = d.cool * (e.elite ? 0.6 : 1); }
        }
      } else if (e.kind === 'prism') {
        vx *= e.attack === 'spokes' ? 0 : 1; vy *= e.attack === 'spokes' ? 0 : 1;
        this.bossAct(e, dt, l);
        if (e.y < 40) { vx = 0; vy = 30; }
      }
      // knockback decays fast
      e.x += (vx + e.kx) * dt; e.y += (vy + e.ky) * dt;
      const k = Math.exp(-dt * 9);
      e.kx *= k; e.ky *= k;
      if (e.state !== 'march' && this.inside(e, -4)) { e.x = clamp(e.x, 0, ARENA.w); e.y = clamp(e.y, 0, ARENA.h); }
      if (e.state === 'march' && !this.inside(e, -60)) e.dead = true; // marched off the far side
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

  // ---------- the Prism ----------
  bossAct(e, dt, l) {
    const frac = e.hp / e.maxHp;
    const phase = frac > BOSS.phases[1] ? 1 : frac > BOSS.phases[2] ? 2 : 3;
    if (phase > e.phase) {
      e.phase = phase; e.shield = BOSS.shield; e.timer = 1.8; e.attack = null;
      this.hazards = this.hazards.filter((h) => !h.boss);
      for (const s of this.shots) if (!s.friendly) s.life = 0;
      this.events.push({ type: 'phase', n: phase, x: e.x, y: e.y });
      if (phase === 3) { e.angry = true; this.events.push({ type: 'enrage', x: e.x, y: e.y }); }
    }
    e.shield = Math.max(0, (e.shield || 0) - dt);
    e.timer -= dt;
    if (e.timer > 0 || e.y < 30) return;
    const i = e.phase - 1;
    const cycle = BOSS.cycle[i];
    const atk = cycle[e.step++ % cycle.length];
    e.attack = atk;
    e.timer = BOSS.gap[i];
    if (atk === 'ring') {
      const n = BOSS.ringN[i]; const off = e.t * 0.7;
      const layers = BOSS.ringLayers[i];
      for (let k = 0; k < layers; k++) {
        for (let j = 0; j < n; j++) {
          const a = off + (j * TAU) / n + k * (Math.PI / n);
          const sp = BOSS.ringSpeed + k * 24;
          this.fire(e.x + Math.cos(a) * 22, e.y + Math.sin(a) * 22, Math.cos(a) * sp, Math.sin(a) * sp, 'violet');
        }
      }
      this.events.push({ type: 'ring', x: e.x, y: e.y });
    } else if (atk === 'spokes') {
      const s = BOSS.spokes[i];
      const dir = this.rng.next() < 0.5 ? -1 : 1;
      // start with the knight between two spokes so the telegraph is fair
      const toP = Math.atan2(this.p.y - e.y, this.p.x - e.x);
      for (let j = 0; j < s.n; j++) {
        const a = toP + Math.PI / s.n + (j * TAU) / s.n;
        const h = { kind: 'laser', x: e.x, y: e.y, a, len: 560, w: 6, off: e.r + 2, phase: 'warn', t: 0, warn: BOSS.laserWarn, dur: BOSS.laserFire, owner: e.id, spin: s.spin * dir, boss: true, color: 'magenta' };
        this.hazards.push(h);
        this.events.push({ type: 'laser', x: h.x, y: h.y, a, len: h.len, phase: 'warn', boss: true });
      }
      e.timer = BOSS.laserWarn + BOSS.laserFire + 0.5;
    } else if (atk === 'fan') {
      const n = 5 + i * 2; const spread = 0.16; const a0 = Math.atan2(this.p.y - e.y, this.p.x - e.x);
      for (let j = 0; j < n; j++) {
        const a = a0 + (j - (n - 1) / 2) * spread;
        this.fire(e.x + Math.cos(a) * 22, e.y + Math.sin(a) * 22, Math.cos(a) * BOSS.fanSpeed, Math.sin(a) * BOSS.fanSpeed, 'magenta', 'spike');
      }
    } else if (atk === 'summon') {
      const kinds = BOSS.summon[i];
      for (const k of kinds) {
        const a = this.rng.next() * TAU;
        this.addEnemy(k, e.x + Math.cos(a) * 30, e.y + Math.sin(a) * 30);
      }
      this.events.push({ type: 'summon', x: e.x, y: e.y });
    } else if (atk === 'shatter') {
      const p = this.p; const n = e.phase === 3 ? 5 : 3;
      for (let j = 0; j < n; j++) {
        const a = this.rng.next() * TAU; const d = j === 0 ? 0 : 26 + this.rng.next() * 50;
        const x = clamp(p.x + Math.cos(a) * d, 10, ARENA.w - 10); const y = clamp(p.y + Math.sin(a) * d, 10, ARENA.h - 10);
        this.hazards.push({ kind: 'blast', x, y, r: 24, t: 0, fuse: 1.25, boss: true });
        this.events.push({ type: 'fuse', x, y, r: 24 });
      }
    }
    void l;
  }

  fire(x, y, vx, vy, color, kind) {
    const s = { x, y, vx, vy, r: kind === 'spike' ? 2.5 : 3, life: 6, color };
    if (kind) s.kind = kind;
    this.shots.push(s);
    this.events.push({ type: 'shot', x, y, color, kind });
  }

  moveShots(dt) {
    const p = this.p;
    for (const s of this.shots) {
      if (s.friendly) {
        // reflected bolts home in on the nearest enemy
        const t = this.nearestEnemy(s.x, s.y, 160);
        if (t) {
          const sp = Math.hypot(s.vx, s.vy); const want = Math.atan2(t.y - s.y, t.x - s.x); const cur = Math.atan2(s.vy, s.vx);
          const na = cur + clamp(angDiff(want, cur), -6 * dt, 6 * dt);
          s.vx = Math.cos(na) * sp; s.vy = Math.sin(na) * sp;
        }
      }
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      if (s.life <= 0) continue;
      if (s.friendly) {
        for (const e of this.enemies) {
          if (e.dead || dist2(s.x, s.y, e.x, e.y) >= (e.r + s.r) ** 2) continue;
          if (this.shielded(e, s.x - s.vx, s.y - s.vy)) this.deflect(e); else this.damage(e, s.dmg, {});
          s.life = 0; break;
        }
      } else if (p.inv <= 0 && dist2(s.x, s.y, p.x, p.y) < (RULES.bodyR + s.r) ** 2) {
        s.life = 0;
        this.hurt(s.x, s.y);
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0 && s.x > -20 && s.x < ARENA.w + 20 && s.y > -40 && s.y < ARENA.h + 20);
  }

  // ---------- hazards: lasers, blasts, fire, boomerangs ----------
  moveHazards(dt) {
    const p = this.p;
    const byId = new Map();
    for (const e of this.enemies) if (!e.dead) byId.set(e.id, e);
    for (const h of this.hazards) {
      h.t += dt;
      if (h.kind === 'laser') {
        const o = byId.get(h.owner);
        if (!o) { h.done = true; continue; }
        h.x = o.x; h.y = o.y;
        if (h.spin) h.a += h.spin * dt * (h.phase === 'warn' ? 0.5 : 1);
        if (h.track && h.t < h.track && h.phase === 'warn') {
          const want = Math.atan2(p.y - h.y, p.x - h.x);
          h.a += clamp(angDiff(want, h.a), -2.6 * dt, 2.6 * dt);
        }
        if (h.phase === 'warn' && h.t >= h.warn) {
          h.phase = 'fire'; h.t = 0;
          this.events.push({ type: 'laser', x: h.x, y: h.y, a: h.a, len: h.len, phase: 'fire', boss: !!h.boss });
        } else if (h.phase === 'fire') {
          if (h.t >= h.dur) { h.done = true; continue; }
          const sx = h.x + Math.cos(h.a) * h.off; const sy = h.y + Math.sin(h.a) * h.off;
          if (p.inv <= 0 && segDist(p.x, p.y, sx, sy, h.a, h.len) < h.w / 2 + RULES.bodyR - 1.5) {
            // Prismatic Mirror: a tight orbit between you and the beam cuts it
            if (this.lv('prismatic') && this.orbit.t < 0.3) { if (this.cds.deflect <= 0) { this.cds.deflect = 0.2; this.events.push({ type: 'block', x: p.x, y: p.y }); } } else this.hurt(p.x, p.y);
          }
        }
      } else if (h.kind === 'blast') {
        const o = h.owner ? byId.get(h.owner) : null;
        if (h.owner && !o) { h.done = true; continue; }
        if (o) { h.x = o.x; h.y = o.y; continue; } // the bomber sets it off itself
        if (h.t >= h.fuse) { h.done = true; this.explode(h.x, h.y, h.r, { boss: true }); }
      } else if (h.kind === 'fire') {
        h.life -= dt; h.tick -= dt;
        if (h.life <= 0) { h.done = true; continue; }
        if (h.tick <= 0) {
          h.tick = 0.25;
          const dmg = 3.2 * this.lv('ember') * this.stats.dmgMul * Math.sqrt(this.hpScale());
          for (const e of this.enemies) if (!e.dead && dist2(e.x, e.y, h.x, h.y) < (h.r + e.r) ** 2) this.damage(e, dmg, {});
        }
      } else if (h.kind === 'boomer') {
        h.a += dt * 22;
        if (!h.back && h.t > 0.55) h.back = true;
        if (h.back) {
          const dx = p.x - h.x; const dy = p.y - h.y; const l = Math.hypot(dx, dy) || 1;
          const sp = 200 + h.t * 160;
          h.vx = lerp(h.vx, (dx / l) * sp, Math.min(1, dt * 8)); h.vy = lerp(h.vy, (dy / l) * sp, Math.min(1, dt * 8));
          if (l < 10 || h.t > 3) { h.done = true; continue; }
        } else { h.vx *= Math.exp(-dt * 2.2); h.vy *= Math.exp(-dt * 2.2); }
        h.x += h.vx * dt; h.y += h.vy * dt;
        const dmg = RULES.dmg * this.stats.dmgMul * (1 + RULES.wideDmg) * (this.lv('twinmoon') ? 1.4 : 1) * (0.8 + 0.2 * this.lv('boomer'));
        for (const [id, cd] of h.hits) { if (cd - dt <= 0) h.hits.delete(id); else h.hits.set(id, cd - dt); }
        for (const e of this.enemies) {
          if (e.dead || h.hits.has(e.id) || dist2(e.x, e.y, h.x, h.y) >= (e.r + h.r) ** 2) continue;
          h.hits.set(e.id, 0.3);
          if (this.shielded(e, h.x - h.vx * 0.05, h.y - h.vy * 0.05)) { this.deflect(e); continue; }
          this.damage(e, dmg, { wide: true });
        }
      }
    }
    this.hazards = this.hazards.filter((h) => !h.done);
  }

  explode(x, y, r, { boss = false, src = null } = {}) {
    const p = this.p;
    this.events.push({ type: 'explode', x, y, r, boss });
    if (p.inv <= 0 && dist2(x, y, p.x, p.y) < (r + RULES.bodyR * 0.4) ** 2) this.hurt(x, y);
    const dmg = 40 * this.hpScale();
    for (const e of this.enemies) {
      if (e.dead || e === src) continue;
      if (dist2(e.x, e.y, x, y) >= (r + e.r) ** 2) continue;
      if (e.kind === 'prism' && boss) continue;
      const dx = e.x - x; const dy = e.y - y; const l = Math.hypot(dx, dy) || 1; const hv = this.heavy(e);
      e.kx += (dx / l) * 180 * hv; e.ky += (dy / l) * 180 * hv;
      this.damage(e, e.kind === 'prism' ? dmg * 0.4 : dmg, {});
    }
  }

  // ---------- the blades ----------
  bladeR(t = this.orbit.t) { return RULES.bladeR * (1 + 0.5 * this.stats.guard * (1 - t)); }

  // a warden's front shield (or the Prism between phases) stops a hit coming from (fx, fy)
  shielded(e, fx, fy) {
    if (e.kind === 'prism') return e.shield > 0;
    if (e.kind !== 'warden') return false;
    const a = Math.atan2(fy - e.y, fx - e.x);
    return Math.abs(angDiff(a, e.face)) < RULES.shieldArc;
  }

  deflect(e) {
    e.hitCd = 0.15; e.flash = 0.05;
    if (this.cds.deflect <= 0) { this.cds.deflect = 0.08; this.events.push({ type: 'deflect', x: e.x, y: e.y, boss: e.kind === 'prism' }); }
  }

  // all damage goes through here. opts: wide (bool), crit (bool), raw (skip effects)
  damage(e, dmg, opts) {
    if (e.dead) return;
    if (!opts.raw && e.kind === 'prism' && e.shield > 0) { this.deflect(e); return; }
    e.hp -= dmg; e.flash = 0.12;
    if (e.hp <= 0) this.kill(e);
  }

  bladeHits() {
    const s = this.stats;
    const crit = this.lv('crit'); const arc = this.lv('arc');
    for (const b of this.blades) {
      const t = b.t; const br = this.bladeR(t);
      b.dmg = RULES.dmg * s.dmgMul * (1 + RULES.wideDmg * t) * (t < 0.35 ? 1 + 0.35 * this.lv('weave') : 1);
      b.kb = lerp(RULES.kbTight * (1 + 0.4 * s.guard), RULES.kbWide, t);
      b.br = br;
      const mirror = this.lv('mirror') && t < 0.3;
      for (const sh of this.shots) {
        if (sh.friendly || sh.life <= 0) continue;
        if (dist2(sh.x, sh.y, b.x, b.y) >= (br + sh.r + 1) ** 2) continue;
        sh.life = 0;
        this.events.push({ type: 'block', x: sh.x, y: sh.y });
        if (mirror) this.reflect(sh);
      }
    }
    for (const e of this.enemies) {
      if (e.hitCd > 0 || e.dead) continue;
      for (const b of this.blades) {
        if (dist2(e.x, e.y, b.x, b.y) >= (e.r + b.br) ** 2) continue;
        const t = b.t; const kb = b.kb;
        // knockback: away from the knight, bent along the blade's swing when it is fast
        let dx = e.x - this.p.x; let dy = e.y - this.p.y; const l = Math.hypot(dx, dy) || 1;
        dx /= l; dy /= l;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        dx = lerp(dx, b.vx / sp, t * 0.6); dy = lerp(dy, b.vy / sp, t * 0.6);
        const heavy = this.heavy(e);
        if (this.shielded(e, b.x, b.y)) {
          e.kx += dx * kb * heavy * 0.6; e.ky += dy * kb * heavy * 0.6;
          this.deflect(e);
          break;
        }
        let d = b.dmg; let isCrit = false;
        if (crit && t > 0.92 && this.rng.next() < 0.2 * crit) { d *= 2.5; isCrit = true; }
        e.hitCd = RULES.hitCd;
        e.kx += dx * kb * heavy; e.ky += dy * kb * heavy;
        this.events.push({ type: 'hit', x: e.x, y: e.y, dmg: Math.round(d), wide: t > 0.5, kind: e.kind, crit: isCrit, elite: e.elite });
        if (isCrit) this.events.push({ type: 'crit', x: e.x, y: e.y, dmg: Math.round(d) });
        this.damage(e, d, { wide: t > 0.5, crit: isCrit });
        if (arc && t > 0.6 && (this.cds.chain <= 0 || (isCrit && this.lv('tempest')))) this.chainFrom(e, d);
        break;
      }
    }
  }

  reflect(sh) {
    const lvl = this.lv('mirror');
    const p = this.p;
    const base = Math.atan2(sh.y - p.y, sh.x - p.x);
    const angles = this.lv('prismatic') ? [base - 0.35, base, base + 0.35] : [base];
    for (const a of angles) {
      this.shots.push({ x: sh.x, y: sh.y, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, r: 2.5, life: 2, color: 'cyan', kind: 'mirror', friendly: true, dmg: 14 * lvl * this.stats.dmgMul * Math.sqrt(this.hpScale()) });
    }
    this.events.push({ type: 'reflect', x: sh.x, y: sh.y });
  }

  chainFrom(e, d) {
    this.cds.chain = 0.15;
    const tempest = this.lv('tempest');
    const jumps = this.lv('arc') + 1 + (tempest ? 3 : 0);
    const frac = tempest ? 1 : 0.4 + 0.1 * this.lv('arc');
    const seen = new Set([e]);
    const pts = [[e.x, e.y]];
    let cur = e;
    for (let i = 0; i < jumps; i++) {
      const n = this.nearestEnemy(cur.x, cur.y, 75, seen);
      if (!n) break;
      seen.add(n); pts.push([n.x, n.y]);
      this.damage(n, d * frac, {});
      cur = n;
    }
    if (pts.length > 1) this.events.push({ type: 'chain', pts });
  }

  kill(e) {
    if (e.dead) return;
    e.dead = true; e.hp = Math.min(e.hp, 0);
    this.kills += 1;
    const d = ENEMIES[e.kind];
    this.events.push({ type: 'kill', x: e.x, y: e.y, kind: e.kind, boss: !!d.boss, elite: e.elite });
    if (e.elite) this.shards.push({ x: e.x, y: e.y, v: d.xp * RULES.elite.xp, pull: false, t: 0, chest: true });
    else if (d.xp && (d.drop == null || this.rng.next() < d.drop)) this.shards.push({ x: e.x, y: e.y, v: d.xp, pull: false, t: 0 });
    if (d.splits) {
      const n = d.splits * (e.elite ? 2 : 1);
      for (let i = 0; i < n; i++) {
        const a = e.face + Math.PI + (i - (n - 1) / 2) * (e.elite ? 0.5 : 0.9);
        const s = this.addEnemy('splitling', e.x + Math.cos(a) * 5, e.y + Math.sin(a) * 5);
        s.kx = Math.cos(a) * 120; s.ky = Math.sin(a) * 120; s.hitCd = 0.25;
      }
      this.events.push({ type: 'split', x: e.x, y: e.y, n });
    }
    if (e.kind === 'bomber') this.explode(e.x, e.y, d.blast * (e.elite ? 1.4 : 1), { src: e });
    if (!d.boss) {
      this.streak += 1;
      const sl = this.lv('streak');
      if (sl && this.streak % (sl >= 2 ? 16 : 24) === 0 && this.hearts < this.maxHearts) {
        this.hearts += 1;
        this.events.push({ type: 'heal', x: this.p.x, y: this.p.y });
      }
    }
    if (d.boss) {
      this.won = true; this.over = true; this.boss = null;
      this.hazards = this.hazards.filter((h) => h.friendly);
      this.events.push({ type: 'win' });
    }
  }

  contact() {
    const p = this.p;
    if (p.inv > 0) return;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist2(e.x, e.y, p.x, p.y) < (e.r + RULES.bodyR - 1) ** 2) { this.hurt(e.x, e.y); return; }
    }
  }

  tickAegis(dt) {
    const a = this.aegis;
    if (!a.max || a.on) return;
    a.cd = Math.max(0, a.cd - dt);
    if (a.cd <= 0) { a.on = true; this.events.push({ type: 'shieldup' }); }
  }

  hurt(x, y) {
    const p = this.p;
    if (this.over || p.inv > 0) return;
    const sl = this.lv('static');
    p.inv = RULES.invuln + 0.3 * sl;
    for (const e of this.enemies) {
      const dx = e.x - p.x; const dy = e.y - p.y; const l = Math.hypot(dx, dy) || 1;
      if (l < 50 && e.kind !== 'prism') { e.kx += (dx / l) * 220; e.ky += (dy / l) * 220; }
      if (e.kind === 'ram' && e.state === 'dash') { e.state = 'walk'; e.timer = 2; }
    }
    if (sl) {
      const r = 70; const dmg = 30 * sl * this.stats.dmgMul * this.hpScale();
      for (const e of this.enemies) if (!e.dead && dist2(e.x, e.y, p.x, p.y) < (r + e.r) ** 2) this.damage(e, e.kind === 'prism' ? dmg * 0.3 : dmg, {});
      this.events.push({ type: 'zap', x: p.x, y: p.y, r });
    }
    if (this.aegis.on) {
      this.aegis.on = false; this.aegis.cd = this.aegis.max;
      this.events.push({ type: 'shield', x, y });
      return;
    }
    this.hearts -= 1;
    this.streak = 0;
    this.events.push({ type: 'hurt', x, y });
    if (this.hearts <= 0 && this.lv('phoenix') && !this.phoenixUsed) {
      this.phoenixUsed = true; this.hearts = 3; p.inv = 2.5;
      for (const e of this.enemies) {
        const dx = e.x - p.x; const dy = e.y - p.y; const l = Math.hypot(dx, dy) || 1;
        if (l < 120 && e.kind !== 'prism') { e.kx += (dx / l) * 400; e.ky += (dy / l) * 400; }
      }
      for (const s of this.shots) if (!s.friendly) s.life = 0;
      this.events.push({ type: 'revive', x: p.x, y: p.y });
      return;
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
      if (d2 < (RULES.bodyR + 4) ** 2 && s.v > 0) {
        const v = s.v; s.v = 0;
        if (s.chest) { this.pending += 1; this.events.push({ type: 'chest', x: s.x, y: s.y }); }
        this.gain(v);
      }
    }
    this.shards = this.shards.filter((s) => s.v > 0);
  }

  gain(v) {
    this.xp += v * this.stats.xpMul;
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

  available() { return Object.keys(UPGRADES).filter((id) => !UPGRADES[id].evo && this.lv(id) < UPGRADES[id].max); }

  // evolutions whose two parts are both maxed and not yet taken
  evolutions() {
    return Object.keys(UPGRADES).filter((id) => {
      const u = UPGRADES[id];
      return u.evo && !this.lv(id) && u.evo.every((x) => this.lv(x) >= UPGRADES[x].max);
    });
  }

  offer() {
    const evos = this.evolutions();
    const open = this.available();
    const out = evos.length ? [this.rng.pick(evos)] : [];
    const pool = open.slice();
    while (out.length < 3 && pool.length) {
      let total = 0;
      for (const id of pool) total += RARITY[UPGRADES[id].rarity].w;
      let r = this.rng.next() * total; let k = 0;
      for (; k < pool.length - 1; k++) { r -= RARITY[UPGRADES[pool[k]].rarity].w; if (r <= 0) break; }
      out.push(pool.splice(k, 1)[0]);
    }
    if (!out.length) { this.pending = 0; this.hearts = Math.min(this.maxHearts, this.hearts + 1); return; }
    this.choices = out;
  }

  // The level-up pick. Returns true if it was one of the choices.
  choose(id) {
    if (!this.choices || !this.choices.includes(id)) return false;
    this.events = []; // only what the pick itself caused (the step's events were already read)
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
    else if (id === 'lens') s.xpMul += 0.25;
    else if (id === 'aegis') { this.aegis.max = this.owned.aegis >= 2 ? 14 : 22; if (this.owned.aegis === 1) { this.aegis.on = true; this.events.push({ type: 'shieldup' }); } }
    else if (id === 'sunwheel') s.blades += 2;
    if (UPGRADES[id].evo) this.events.push({ type: 'evolve', id });
    this.pending -= 1;
    this.choices = null;
    this.placeBlades();
    this.events.push({ type: 'upgrade', id });
    if (this.pending > 0) this.offer();
    return true;
  }
}
