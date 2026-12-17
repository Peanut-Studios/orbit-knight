// Playtest bot. Decides one input at a time, the way a player would move the mouse
// and hold the button. Used by tests/playtest.mjs (rules in Node) and tests/smoke.mjs
// (real mouse in a browser). It reacts every ~0.1 s, not every frame.
//
// How it plays: it tries 16 directions (and standing still), looks a short moment ahead
// (where enemies, shots, lasers and blasts will be) and walks the safest way, with a
// pull toward shards, chests and good fighting spots. It holds wide when targets sit in
// the wide ring and nothing is about to touch it, and pulls tight when things get close
// or shots fly in (the tight orbit eats them).
import { ARENA, RULES, ENEMIES, UPGRADES } from './data.js';
import { makeRng } from './rng.js';

const TAU = Math.PI * 2;
const DIRS = 16;
const HORIZON = [0.12, 0.3, 0.55];

// Upgrade wish list (first offered wins). Evolutions and an emergency heart come first.
const PRIORITY = [
  'blade', 'edge', 'aegis', 'spin', 'blade', 'nova', 'edge', 'arc', 'crit', 'heart', 'chain', 'boomer',
  'guard', 'mirror', 'weave', 'ember', 'static', 'streak', 'boots', 'magnet', 'lens',
];

const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
function segDist(px, py, x, y, a, len) {
  const ux = Math.cos(a); const uy = Math.sin(a);
  const along = Math.max(0, Math.min(len, (px - x) * ux + (py - y) * uy));
  return Math.hypot(px - (x + ux * along), py - (y + uy * along));
}

export class Bot {
  constructor({ playing = true, seed = 1 } = {}) {
    this.playing = playing; // false = the idle player, who never moves or holds
    this.rng = makeRng(seed);
    this.wait = 0;
    this.last = null;
  }

  // Where an enemy will be in tau seconds (rough, the way a player reads motion).
  predict(e, p, tau) {
    const decay = (1 - Math.exp(-9 * tau)) / 9;
    let x = e.x + e.kx * decay; let y = e.y + e.ky * decay;
    const d = ENEMIES[e.kind];
    if (e.state === 'march') { x += e.dx * e.spd * 1.3 * tau; y += e.dy * e.spd * 1.3 * tau; return [x, y]; }
    if (e.kind === 'ram' && e.state === 'dash') { x += e.dx * d.dash * tau; y += e.dy * d.dash * tau; return [x, y]; }
    if ((e.kind === 'ram' && e.state === 'aim') || e.kind === 'spitter' || e.kind === 'sniper' || (e.kind === 'bomber' && e.state === 'fuse')) return [x, y];
    const dx = p.x - x; const dy = p.y - y; const l = Math.hypot(dx, dy) || 1;
    const step = Math.min(l, e.spd * tau);
    return [x + (dx / l) * step, y + (dy / l) * step];
  }

  // Danger of standing at (x, y) after tau seconds. Lower is better.
  danger(game, x, y, tau) {
    const p = game.p; const body = RULES.bodyR;
    const tight = RULES.rTight;
    let s = 0;
    for (const e of this.near) {
      const [ex, ey] = this.predict(e, p, tau);
      const d = Math.hypot(ex - x, ey - y);
      if (e.kind === 'prism') {
        const hard = e.r + body + 10;
        if (d < hard) s += 60 * ((hard - d) / hard) ** 2 * 10 + 20;
        continue;
      }
      const touch = e.r + body;
      // the tight orbit shoves small things away, so leave a cushion that fits it
      const cushion = touch + (e.kind === 'brute' || e.kind === 'warden' || e.elite ? 10 : 6);
      if (d < cushion) s += 40 + 160 * (cushion - d) / cushion;
      else if (d < 55) s += 120 / (d * d) * (e.kind === 'dart' || e.kind === 'splitling' ? 14 : 8);
      // bombers: never let one start its fuse next to you; hit them from the wide tip
      if (e.kind === 'bomber' && e.state === 'walk') {
        const safe = ENEMIES.bomber.near + e.r + 6;
        if (d < safe) s += 25 * (safe - d) / safe;
      }
      // a ram lining up a charge: stay off its line
      if (e.kind === 'ram' && e.state === 'aim') {
        const ld = segDist(x, y, e.x, e.y, Math.atan2(e.dy, e.dx), ENEMIES.ram.dash * 0.7);
        if (ld < e.r + body + 6) s += 60;
      }
      // wardens: come at them from the side, not into the shield
      if (e.kind === 'warden' && d < RULES.rWide + 20) {
        const off = Math.abs(angDiff(Math.atan2(y - e.y, x - e.x), e.face));
        if (off < RULES.shieldArc) s += 1.5 * (1 - off / RULES.shieldArc);
      }
      void tight;
    }
    for (const sh of game.shots) {
      if (sh.friendly) continue;
      const sx = sh.x + sh.vx * tau; const sy = sh.y + sh.vy * tau;
      const d = Math.hypot(sx - x, sy - y);
      const r = sh.r + body + 4;
      if (d < r) s += 70 + 100 * (r - d) / r;
      else if (d < r + 10) s += 4;
    }
    for (const h of game.hazards) {
      if (h.friendly) continue;
      if (h.kind === 'laser') {
        const firing = h.phase === 'fire';
        const until = firing ? 0 : h.warn - h.t; // seconds until it burns
        const left = firing ? h.dur - h.t : h.warn - h.t + h.dur;
        if (tau + 0.1 < until || tau > left + 0.05) { continue; }
        let a = h.a;
        if (h.spin) a += h.spin * (firing ? tau : Math.min(tau, until) * 0.5 + Math.max(0, tau - until));
        if (h.track && !firing && h.t < h.track) a = Math.atan2(p.y - h.y, p.x - h.x); // it will lock on where we are now
        const sx = h.x + Math.cos(a) * h.off; const sy = h.y + Math.sin(a) * h.off;
        const d = segDist(x, y, sx, sy, a, h.len);
        const r = h.w / 2 + body + 5;
        if (d < r) s += 120 + 80 * (r - d) / r;
      } else if (h.kind === 'blast') {
        const d = Math.hypot(h.x - x, h.y - y); const r = h.r + body + 5;
        if (d < r) s += 50 + 100 * (r - d) / r;
      }
    }
    // walls and corners trap you
    const m = 40;
    const wx = Math.max(0, m - x, x - (ARENA.w - m)); const wy = Math.max(0, m - y, y - (ARENA.h - m));
    s += (wx + wy) * 0.5 + wx * wy * 0.05;
    return s;
  }

  // Returns { tx, ty, wide } or null (no input).
  decide(game, dt) {
    if (!this.playing) return null;
    this.wait -= dt;
    if (this.wait > 0 && this.last) return this.last;
    this.wait = 0.16 + this.rng.next() * 0.08; // human reaction time
    this.whipPull = this.whipPull ?? 1.2;
    const p = game.p;
    const rW = game.stats.rWide;
    const reach = game.stats.rWide;
    const sp = RULES.speed * game.stats.speedMul;
    this.near = game.enemies.filter((e) => !e.dead && Math.abs(e.x - p.x) < 170 && Math.abs(e.y - p.y) < 170);

    // goals: the nearest shard or chest, the boss at the wide tip, prey in the wide ring
    let shard = null; let bd = 170;
    for (const s of game.shards) {
      const d = Math.hypot(s.x - p.x, s.y - p.y) - (s.chest ? 80 : 0);
      if (d < bd) { bd = d; shard = s; }
    }
    const boss = game.boss && !game.boss.dead ? game.boss : null;
    let prey = null; let pd = 200;
    for (const e of this.near) {
      if (e.kind === 'prism') continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < pd) { pd = d; prey = e; }
    }

    let best = null; let bestS = Infinity;
    for (let i = -1; i < DIRS; i++) {
      const a = (i * TAU) / DIRS;
      const vx = i < 0 ? 0 : Math.cos(a) * sp; const vy = i < 0 ? 0 : Math.sin(a) * sp;
      let s = 0;
      let fx = p.x; let fy = p.y;
      for (const tau of HORIZON) {
        // momentum: the knight eases from its current velocity into the new one
        const m = (1 - Math.exp(-RULES.accel * tau)) / RULES.accel;
        fx = Math.max(ARENA.pad, Math.min(ARENA.w - ARENA.pad, p.x + vx * tau + (p.vx - vx) * m));
        fy = Math.max(ARENA.pad, Math.min(ARENA.h - ARENA.pad, p.y + vy * tau + (p.vy - vy) * m));
        s += this.danger(game, fx, fy, tau) * (tau < 0.2 ? 1.4 : 1);
      }
      // pulls (measured at the end of the look-ahead)
      if (shard) s += Math.hypot(shard.x - fx, shard.y - fy) * (shard.chest ? 0.2 : 0.12);
      if (boss) {
        const want = rW + boss.r - 6; const d = Math.hypot(boss.x - fx, boss.y - fy);
        s += Math.abs(d - want) * 0.08;
      } else if (prey) {
        // stay at swinging distance from the nearest enemy
        const want = rW * 0.85 + prey.r; const d = Math.hypot(prey.x - fx, prey.y - fy);
        s += Math.abs(d - want) * 0.025;
      }
      s += Math.hypot(ARENA.w / 2 - fx, ARENA.h / 2 - fy) * 0.012;
      // the flail: with prey in reach, sharp turns whip the blades, so reward changing direction
      if (prey && pd < reach + 30 && i >= 0) {
        const cur = Math.hypot(p.vx, p.vy);
        const turn = cur > 10 ? (1 - (vx * p.vx + vy * p.vy) / (sp * cur)) / 2 : 0.5; // 0 same way .. 1 reverse
        s -= turn * this.whipPull;
      }
      s += this.rng.next() * 0.05; // a little human wobble
      if (s < bestS) { bestS = s; best = [vx, vy]; }
    }
    const l = Math.hypot(best[0], best[1]);
    const tx = l > 0 ? p.x + (best[0] / l) * 40 : p.x;
    const ty = l > 0 ? p.y + (best[1] / l) * 40 : p.y;

    // the one verb
    let inRing = 0; let close = 0;
    for (const e of this.near) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      const reach = d - e.r;
      if (e.kind === 'prism') { if (reach < rW + 6) inRing += 3; continue; }
      const sp2 = e.kind === 'dart' || e.kind === 'splitling' || (e.kind === 'ram' && e.state === 'dash') ? 1.6 : 1;
      if (reach < RULES.rTight + 4 * sp2) close += 1;
      else if (reach < rW + 6) inRing += 1;
    }
    let shotNear = false;
    for (const sh of game.shots) {
      if (sh.friendly) continue;
      const dx = p.x - sh.x; const dy = p.y - sh.y; const d = Math.hypot(dx, dy);
      if (d < 42 && dx * sh.vx + dy * sh.vy > 0) { shotNear = true; break; }
    }
    // with a nova or boomerang, a full swing then a release is an attack on its own
    const burst = (game.lv('nova') && game.cds.nova <= 0) || (game.lv('boomer') && game.cds.boomer <= 0);
    let wide = inRing > 0 && close === 0 && !shotNear;
    if (burst && game.orbit.t > 0.95 && close + inRing >= 3) wide = false; // let go: fire it
    this.last = { tx: Math.max(0, Math.min(ARENA.w, tx)), ty: Math.max(0, Math.min(ARENA.h, ty)), wide };
    return this.last;
  }

  // Level-up pick from game.choices.
  pick(game) {
    const c = game.choices || [];
    const evo = c.find((id) => UPGRADES[id].evo);
    if (evo) return evo;
    if (game.hearts <= 2 && c.includes('heart')) return 'heart';
    // finish an evolution pair when one half is already maxed
    for (const id of c) {
      for (const k in UPGRADES) {
        const u = UPGRADES[k];
        if (!u.evo || game.lv(k) || !u.evo.includes(id)) continue;
        const other = u.evo.find((x) => x !== id);
        if (game.lv(other) >= UPGRADES[other].max) return id;
      }
    }
    for (const id of PRIORITY) if (c.includes(id)) return id;
    return c[0];
  }
}
