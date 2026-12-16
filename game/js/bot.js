// Playtest bot. Decides one input at a time, the way a player would move the mouse
// and hold the button. Used by tests/playtest.mjs (rules in Node) and tests/smoke.mjs
// (real mouse in a browser). It reacts every 0.1 s, not every frame.
import { ARENA, RULES } from './data.js';
import { makeRng } from './rng.js';

const PRIORITY = ['blade', 'edge', 'guard', 'spin', 'blade', 'heart', 'chain', 'boots', 'magnet'];

export class Bot {
  constructor({ playing = true, seed = 1 } = {}) {
    this.playing = playing; // false = the idle player, who never moves or holds
    this.rng = makeRng(seed);
    this.wait = 0;
    this.last = null;
  }

  // Returns { tx, ty, wide } or null (no input).
  decide(game, dt) {
    if (!this.playing) return null;
    this.wait -= dt;
    if (this.wait > 0 && this.last) return this.last;
    this.wait = 0.08 + this.rng.next() * 0.06;
    const p = game.p;
    let fx = 0; let fy = 0;
    let nearShot = Infinity; let inRing = 0; let close = 0;
    const rW = game.stats.rWide;
    for (const e of game.enemies) {
      const dx = p.x - e.x; const dy = p.y - e.y; const d = Math.hypot(dx, dy) || 1;
      const reach = d - e.r;
      if (reach < RULES.rTight + 2) close += 1;
      else if (reach < rW + 4) inRing += e.kind === 'prism' ? 3 : 1;
      const danger = e.kind === 'prism' ? 3 : e.kind === 'ram' && e.state !== 'walk' ? 2.5 : 1;
      if (e.kind === 'prism') {
        // keep the boss right at the tip of a wide swing
        const want = rW + e.r - 2; const k = (want - d) * 0.03;
        fx += (dx / d) * k; fy += (dy / d) * k;
        continue;
      }
      if (d < 110) { const w = (danger * 900) / (d * d); fx += (dx / d) * w; fy += (dy / d) * w; }
    }
    for (const s of game.shots) {
      const dx = p.x - s.x; const dy = p.y - s.y; const d = Math.hypot(dx, dy) || 1;
      nearShot = Math.min(nearShot, d);
      const closing = dx * s.vx + dy * s.vy > 0; // moving toward us
      if (d < 70 && closing) {
        // step sideways to the shot's path
        const sl = Math.hypot(s.vx, s.vy) || 1; const ux = s.vx / sl; const uy = s.vy / sl;
        const along = dx * ux + dy * uy;
        let px = dx - ux * along; let py = dy - uy * along; const pl = Math.hypot(px, py);
        if (pl < 0.5) { px = -uy; py = ux; } else { px /= pl; py /= pl; }
        const w = 1500 / (d * d);
        fx += px * w; fy += py * w;
      }
    }
    // walls and a gentle pull to the middle
    const m = 40;
    if (p.x < m) fx += (m - p.x) / m; if (p.x > ARENA.w - m) fx -= (p.x - (ARENA.w - m)) / m;
    if (p.y < m) fy += (m - p.y) / m; if (p.y > ARENA.h - m) fy -= (p.y - (ARENA.h - m)) / m;
    fx += (ARENA.w / 2 - p.x) * 0.0015; fy += (ARENA.h / 2 - p.y) * 0.0015;
    // shards: go get the nearest one when it is safe-ish
    let best = null; let bd = 130;
    for (const s of game.shards) { const d = Math.hypot(s.x - p.x, s.y - p.y); if (d < bd) { bd = d; best = s; } }
    if (best && Math.hypot(fx, fy) < 0.9) { fx += ((best.x - p.x) / bd) * 0.6; fy += ((best.y - p.y) / bd) * 0.6; }
    const l = Math.hypot(fx, fy);
    const tx = l > 0.05 ? p.x + (fx / l) * 40 : p.x;
    const ty = l > 0.05 ? p.y + (fy / l) * 40 : p.y;
    // the one verb: wide when targets sit in the ring and nothing threatens up close
    const wide = inRing > 0 && close === 0 && nearShot > 34;
    this.last = { tx: Math.max(0, Math.min(ARENA.w, tx)), ty: Math.max(0, Math.min(ARENA.h, ty)), wide };
    return this.last;
  }

  // Level-up pick from game.choices.
  pick(game) {
    const c = game.choices || [];
    if (game.hearts <= 2 && c.includes('heart')) return 'heart';
    for (const id of PRIORITY) if (c.includes(id)) return id;
    return c[0];
  }
}
