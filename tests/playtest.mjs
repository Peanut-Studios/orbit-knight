// Automated playtest. Run: node tests/playtest.mjs
// Rule checks on the pure logic, then the bot plays whole runs.
// Exit code 0 = pass, 1 = fail. Update the bot when the mechanic changes;
// never delete checks to make it pass.
import { RULES, ENEMIES, UPGRADES, BOSS, TIMELINE } from '../game/js/data.js';
import { EXTRA_ICONS } from '../game/js/shapes.js';
import { Game } from '../game/js/logic.js';
import { Bot } from '../game/js/bot.js';

const STEP = 1 / 60;
const failures = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}
// { wide: true } = the run ends with the flail at full swing (blades flung fast around the
// knight, as a big swing would leave them). { wide: false } or {} = stand still.
// The real whipping (zig-zag movement) is checked on its own in checkRules.
const fling = (g) => {
  for (const b of g.bobs) {
    const dx = b.x - g.p.x; const dy = b.y - g.p.y; const l = Math.hypot(dx, dy) || 1;
    b.vx = g.p.vx + (-dy / l) * RULES.fastSpeed * 1.25; b.vy = g.p.vy + (dx / l) * RULES.fastSpeed * 1.25;
  }
  g.placeBlades();
  g.orbit.t = g.blades.reduce((m, b) => m + b.t, 0) / g.blades.length;
  g.swingPeak = g.orbit.t;
};
const run = (g, secs, input = {}) => {
  const inp = input.wide !== undefined ? {} : input;
  for (let i = 0; i < secs * 60 && !g.paused; i++) g.step(STEP, inp);
  if (input.wide === true) fling(g);
};
const zig = (g, secs) => { let best = 0; let far = 0; for (let i = 0; i < secs * 60; i++) { g.step(STEP, { kx: Math.floor(i / 24) % 2 ? 1 : -1, ky: 0 }); best = Math.max(best, g.orbit.t); far = Math.max(far, g.orbit.r); } g.peakR = far; return best; };
const quiet = (seed = 1) => { const g = new Game(seed); g.spawn = () => {}; return g; };

function checkRules() {
  // (flail rework 2026-12-17: these three checks were rewritten for momentum, not dropped)
  // zig-zagging whips the blades fast; standing still lets them settle into a slow guard
  const g = quiet();
  const peak = zig(g, 2);
  check(peak > 0.7 && g.blades.every((b, i) => Math.abs(Math.hypot(b.x - g.p.x, b.y - g.p.y) - g.bobs[i].len) < 0.01) && g.peakR > RULES.rTight + 15, `whipping the knight around swings the blades fast and flings them out (peak t=${peak.toFixed(2)}, reach ${g.peakR.toFixed(0)})`);
  run(g, 3, {});
  check(g.orbit.t < 0.1 && g.orbit.r < RULES.rTight + 3, `standing still, the blades reel in to a slow, tight guard (t=${g.orbit.t.toFixed(2)})`);
  const a1 = g.blades[0].a; run(g, 0.25, {}); const da = Math.abs(g.blades[0].a - a1);
  check(da > 0.4, 'standing still, the blades keep circling the knight');
  const ln = quiet(9); run(ln, 1, { kx: 1, ky: 0 });
  check(ln.p.vx > 60 && ln.p.vx < RULES.speed * 1.01, 'the knight builds up speed with momentum');
  check(g.blades.length === RULES.blades, `the knight starts with ${RULES.blades} blades`);

  // wide hits harder, tight knocks back harder
  const hit = (wide) => {
    const h = quiet(2);
    run(h, 0.5, { wide });
    const b = h.blades[0];
    const e = h.addEnemy('brute', b.x, b.y);
    const hp = e.hp;
    h.bladeHits();
    return { dmg: hp - e.hp, kb: Math.hypot(e.kx, e.ky) };
  };
  const w = hit(true); const t = hit(false);
  check(w.dmg > 0 && t.dmg > 0, 'blades damage an enemy they touch');
  check(w.dmg > t.dmg * 1.5, `a wide blade hits harder (${w.dmg.toFixed(0)} vs ${t.dmg.toFixed(0)})`);
  check(t.kb > w.kb * 2, 'a tight blade knocks back harder');

  // blades eat shots
  const s = quiet(3);
  const b = s.blades[0];
  s.fire(b.x, b.y, 0, 0, 'green');
  s.bladeHits();
  check(s.shots.every((x) => x.life <= 0), 'a blade destroys an enemy shot');

  // touching an enemy costs a heart, then a short invulnerability
  const c = quiet(4);
  c.addEnemy('drone', c.p.x + 3, c.p.y);
  c.contact();
  check(c.hearts === RULES.hearts - 1 && c.p.inv > 0, 'touching an enemy costs a heart');
  c.addEnemy('drone', c.p.x - 3, c.p.y);
  c.contact();
  check(c.hearts === RULES.hearts - 1, 'no second hit while invulnerable');

  // kills drop shards, shards level you up, a level-up pauses for a pick
  const k = quiet(5);
  k.addEnemy('drone', k.p.x + 30, k.p.y).hp = 0.1;
  k.kill(k.enemies[0]); k.enemies = [];
  check(k.shards.length === 1 && k.kills === 1, 'a kill drops a shard');
  k.gain(RULES.xpFirst);
  check(k.level === 2 && k.choices && k.choices.length === 3 && k.paused, 'enough shards offer 3 upgrades and pause');
  const blades = k.stats.blades;
  check(k.choose('blade') || k.choose(k.choices[0]), 'picking an offered upgrade works');
  check(!k.paused, 'the run resumes after the pick');
  k.choices = ['blade', 'edge', 'spin']; k.pending = 1; k.choose('blade');
  check(k.stats.blades === blades + 1 || k.stats.blades === blades + 2, 'Extra Blade adds a blade');
  check(!k.choose('edge'), 'cannot pick when nothing is offered');

  // the boss arrives on time, and breaking it wins
  const bossRun = new Game(6);
  bossRun.spawn(0); bossRun.elapsed = RULES.bossAt; bossRun.spawn(STEP);
  check(bossRun.boss && bossRun.boss.kind === 'prism', `the Prism arrives at ${RULES.bossAt} s`);
  bossRun.boss.hp = 0.1; bossRun.kill(bossRun.boss);
  check(bossRun.won && bossRun.over, 'breaking the Prism wins the run');

  // enemies face the knight
  const f = quiet(7);
  const e = f.addEnemy('brute', f.p.x + 60, f.p.y);
  f.moveEnemies(STEP);
  check(Math.abs(Math.abs(e.face) - Math.PI) < 0.05, 'enemies face the knight');
  f.movePlayer(STEP, { tx: f.p.x, ty: f.p.y + 50 });
  check(Math.abs(f.p.face - Math.PI / 2) < 0.05, 'the knight faces where it walks');

  const sA = new Game(11); const sB = new Game(12);
  run(sA, 5); run(sB, 5);
  check(sA.enemies.map((x) => x.kind + x.x.toFixed(0)).join() !== sB.enemies.map((x) => x.kind + x.x.toFixed(0)).join(), 'two seeds give different runs');
  check(Object.keys(ENEMIES).length >= 6, 'five enemy kinds and a boss');
}


// ---------- the new content: enemies, hazards, upgrades, evolutions, the boss ----------
const has = (g, type) => g.events.some((e) => e.type === type);
// put an enemy right on blade 0 (wide or tight), facing `face` (radians, from the enemy)
function onBlade(g, kind, wide) {
  run(g, 0.5, { wide });
  const b = g.blades[0];
  const e = g.addEnemy(kind, b.x, b.y);
  e.spd = 0;
  return { e, b };
}
const own = (g, id, n = 1) => { g.owned[id] = n; };

function checkContent() {
  // splitter breaks into splitlings
  const sp = quiet(21);
  const s0 = sp.addEnemy('splitter', sp.p.x + 60, sp.p.y);
  sp.events = []; sp.kill(s0);
  const lings = sp.enemies.filter((e) => e.kind === 'splitling');
  check(lings.length === ENEMIES.splitter.splits && has(sp, 'split'), `a splitter breaks into ${ENEMIES.splitter.splits} splitlings`);

  // warden: the front shield deflects blades, the side does not
  const wFront = quiet(22);
  const f = onBlade(wFront, 'warden', true);
  f.e.face = Math.atan2(f.b.y - f.e.y, f.b.x - f.e.x) + 0.0001; // looking straight at the blade
  const hp0 = f.e.hp; wFront.events = []; wFront.bladeHits();
  check(f.e.hp === hp0 && has(wFront, 'deflect'), 'a warden shield deflects a frontal hit');
  const wSide = quiet(22);
  const sd = onBlade(wSide, 'warden', true);
  sd.e.face = Math.atan2(sd.b.y - sd.e.y, sd.b.x - sd.e.x) + Math.PI / 2; // blade comes from its flank
  const hp1 = sd.e.hp; wSide.bladeHits();
  check(sd.e.hp < hp1, 'a warden takes a hit from the side');

  // bomber: walks up, lights a fuse (telegraphed blast circle), then the blast hurts
  const bm = quiet(23);
  const bomb = bm.addEnemy('bomber', bm.p.x + 26, bm.p.y);
  let fused = false; let blastSeen = false;
  for (let i = 0; i < 180 && !bm.over; i++) {
    bm.events = [];
    bm.moveEnemies(STEP); bm.moveHazards(STEP);
    if (bomb.state === 'fuse') fused = true;
    if (bm.hazards.some((h) => h.kind === 'blast' && h.owner === bomb.id)) blastSeen = true;
    if (has(bm, 'explode')) break;
  }
  check(fused && blastSeen, 'a bomber near the knight lights a fuse and shows its blast');
  check(bomb.dead && bm.hearts === RULES.hearts - 1, 'the bomber blast costs a heart');
  const bm2 = quiet(23);
  const far = bm2.addEnemy('bomber', bm2.p.x + 120, bm2.p.y);
  bm2.kill(far);
  check(bm2.hearts === RULES.hearts, 'a bomber killed far away does not hurt you');

  // sniper: the laser warns (and does not hurt) before it fires
  const sn = quiet(24);
  const sniper = sn.addEnemy('sniper', sn.p.x + 120, sn.p.y);
  sniper.timer = 0;
  sn.moveEnemies(STEP);
  const laser = sn.hazards.find((h) => h.kind === 'laser' && h.owner === sniper.id);
  check(sniper.state === 'aim' && laser && laser.phase === 'warn', 'a sniper aims first: its laser starts as a warning');
  let hurtInWarn = false;
  for (let i = 0; i < 200 && laser.phase === 'warn'; i++) { sn.moveEnemies(STEP); sn.moveHazards(STEP); if (sn.hearts < RULES.hearts) hurtInWarn = true; }
  check(!hurtInWarn && laser.phase === 'fire', `the warning lasts ${ENEMIES.sniper.aim} s and does not hurt`);
  for (let i = 0; i < 5; i++) { sn.moveEnemies(STEP); sn.moveHazards(STEP); }
  check(sn.hearts === RULES.hearts - 1, 'standing in the fired laser costs a heart');
  const sn2 = quiet(24);
  const sniper2 = sn2.addEnemy('sniper', sn2.p.x + 120, sn2.p.y);
  sniper2.timer = 0;
  for (let i = 0; i < 90; i++) {
    const h = sn2.hazards.find((z) => z.kind === 'laser');
    const dodge = h && h.t > h.track;
    sn2.movePlayer(STEP, dodge ? { kx: 0, ky: 1 } : {});
    sn2.moveEnemies(STEP); sn2.moveHazards(STEP);
  }
  check(sn2.hearts === RULES.hearts, 'stepping off the line after it locks dodges the laser');

  // elites: tougher, bigger, and they drop a chest (a free pick)
  const el = quiet(25);
  const plain = el.addEnemy('drone', el.p.x + 60, el.p.y);
  const elite = el.makeElite(el.addEnemy('drone', el.p.x + 60, el.p.y + 30));
  check(elite.elite && elite.maxHp > plain.maxHp * 2 && elite.r > plain.r, 'an elite is tougher and bigger');
  el.kill(elite);
  const chest = el.shards.find((x) => x.chest);
  check(!!chest, 'an elite drops a chest');
  chest.x = el.p.x; chest.y = el.p.y;
  el.events = []; el.collect(STEP);
  check(has(el, 'chest') && el.choices && el.choices.length === 3, 'picking up a chest offers a free upgrade');

  // formations and breathers from the wave director
  const fm = new Game(26);
  const seen = new Set(); let calmSeen = false; let trickleInCalm = 0;
  const add = fm.addEnemy.bind(fm);
  let inFormation = false;
  const form = fm.formation.bind(fm);
  fm.formation = (x) => { inFormation = true; form(x); inFormation = false; };
  fm.addEnemy = (...a) => { if (fm.calm > 0.05 && !inFormation) trickleInCalm += 1; return add(...a); };
  for (let i = 0; i < 60 * 40; i++) {
    fm.p.inv = 9; // an untouchable watcher
    if (fm.choices) fm.choose(fm.choices[0]);
    fm.step(STEP, {});
    for (const e of fm.events) if (e.type === 'formation') seen.add(e.shape);
    if (fm.calm > 0) calmSeen = true;
    if (fm.over) break;
  }
  check(seen.has('ring') && seen.has('line') && seen.has('pack'), `the wave director sends rings, lines and packs (${[...seen].join(', ')})`);
  check(calmSeen && trickleInCalm === 0, 'a breather pauses the trickle');
  check(TIMELINE.every((x, i) => i === 0 || x.t >= TIMELINE[i - 1].t), 'the timeline is in order');

  // the Prism: phases advance by hp, a new phase shields it, phase 3 enrages
  const bs = quiet(27);
  const boss = bs.addEnemy('prism', bs.p.x, bs.p.y - 90);
  Object.assign(boss, { phase: 1, step: 0, shield: 0, timer: 99 });
  bs.boss = boss; bs.bossSpawned = true;
  boss.hp = boss.maxHp * (BOSS.phases[1] - 0.01);
  bs.events = []; bs.moveEnemies(STEP);
  check(boss.phase === 2 && boss.shield > 0 && has(bs, 'phase'), 'the Prism moves to phase 2 below 2/3 hp, shielded');
  const bhp = boss.hp; bs.damage(boss, 50, {});
  check(boss.hp === bhp && has(bs, 'deflect'), 'the shielded Prism shrugs off hits');
  boss.hp = boss.maxHp * (BOSS.phases[2] - 0.01);
  bs.events = []; bs.moveEnemies(STEP);
  check(boss.phase === 3 && boss.angry && has(bs, 'enrage'), 'phase 3 below 1/3 hp, and it enrages');
  const attacks = new Set();
  for (let ph = 0; ph < 3; ph++) {
    const b2 = quiet(28 + ph);
    const pr = b2.addEnemy('prism', b2.p.x, b2.p.y - 90);
    Object.assign(pr, { phase: ph + 1, step: 0, shield: 0, timer: 0 });
    b2.boss = pr; b2.bossSpawned = true;
    for (let i = 0; i < 60 * 25; i++) { b2.moveEnemies(STEP); b2.moveHazards(STEP); b2.p.inv = 9; if (pr.attack) attacks.add(pr.attack); }
  }
  check(['ring', 'spokes', 'fan', 'summon', 'shatter'].every((a) => attacks.has(a)), `the Prism uses all its attacks (${[...attacks].join(', ')})`);
  const lz = quiet(31);
  const pz = lz.addEnemy('prism', lz.p.x, lz.p.y - 90);
  Object.assign(pz, { phase: 1, step: BOSS.cycle[0].indexOf('spokes'), shield: 0, timer: 0 });
  lz.boss = pz; lz.bossSpawned = true;
  lz.moveEnemies(STEP);
  const spokes = lz.hazards.filter((h) => h.kind === 'laser' && h.boss);
  const toP = Math.atan2(lz.p.y - pz.y, lz.p.x - pz.x);
  check(spokes.length === BOSS.spokes[0].n && spokes.every((h) => h.phase === 'warn' && Math.cos(h.a - toP) < 0.99), 'boss spokes start as warnings, not aimed at the knight');

  // upgrades do what they say
  const rf = quiet(32); own(rf, 'mirror');
  rf.fire(rf.blades[0].x, rf.blades[0].y, 0, 0, 'green');
  rf.events = []; rf.bladeHits();
  const bolt = rf.shots.find((x) => x.friendly && x.kind === 'mirror');
  check(!!bolt && has(rf, 'reflect'), 'Mirror Guard: the tight orbit reflects a shot');
  const tgt = rf.addEnemy('brute', bolt.x + 2, bolt.y); const thp = tgt.hp;
  rf.moveShots(STEP);
  check(tgt.hp < thp, 'a reflected bolt hurts enemies');
  const rw = quiet(32); own(rw, 'mirror');
  run(rw, 0.5, { wide: true });
  rw.fire(rw.blades[0].x, rw.blades[0].y, 0, 0, 'green'); rw.bladeHits();
  check(!rw.shots.some((x) => x.friendly), 'Mirror Guard only reflects with a tight orbit');

  const bo = quiet(33); own(bo, 'boomer');
  const bt = bo.addEnemy('brute', bo.p.x + 80, bo.p.y); bt.spd = 0; bt.hp = bt.maxHp = 9999;
  run(bo, 0.5, { wide: true });
  let thrown = false; // a big swing dies down: the boomerang flies
  for (let i = 0; i < 240 && !thrown; i++) { bo.step(STEP, {}); thrown = has(bo, 'boomer'); }
  check(thrown && bo.hazards.some((h) => h.kind === 'boomer'), 'Boomerang: the end of a big swing throws a blade');
  run(bo, 1.6, {});
  check(bt.hp < 9999, 'the boomerang hits a far enemy');
  check(!bo.hazards.some((h) => h.kind === 'boomer'), 'the boomerang comes back');
  const bq = quiet(33); own(bq, 'boomer');
  run(bq, 0.2, {}); bq.step(STEP, {});
  check(!bq.hazards.some((h) => h.kind === 'boomer'), 'no boomerang without a full swing');

  const nv = quiet(34); own(nv, 'nova');
  const ne = nv.addEnemy('brute', nv.p.x + 30, nv.p.y); ne.spd = 0; const nhp = ne.hp;
  nv.events = []; nv.release();
  check(has(nv, 'nova') && ne.hp < nhp && ne.kx > 100, 'Pulse Nova hurts and hurls enemies in reach');
  nv.events = []; nv.release();
  check(!has(nv, 'nova'), 'Pulse Nova needs to recharge');

  const ag = quiet(35);
  ag.choices = ['aegis', 'edge', 'spin']; ag.pending = 1; ag.choose('aegis');
  check(ag.aegis.on, 'Aegis starts charged');
  ag.events = []; ag.hurt(ag.p.x, ag.p.y);
  check(ag.hearts === RULES.hearts && !ag.aegis.on && has(ag, 'shield'), 'Aegis eats one hit');
  ag.p.inv = 0; ag.hurt(ag.p.x, ag.p.y);
  check(ag.hearts === RULES.hearts - 1, 'the next hit lands while Aegis recharges');
  ag.tickAegis(23);
  check(ag.aegis.on, 'Aegis recharges');

  const ar = quiet(36); own(ar, 'arc');
  const a1 = onBlade(ar, 'brute', true);
  const ang = Math.atan2(a1.e.y - ar.p.y, a1.e.x - ar.p.x);
  const a2 = ar.addEnemy('brute', a1.e.x + Math.cos(ang) * 40, a1.e.y + Math.sin(ang) * 40); a2.spd = 0; const a2hp = a2.hp;
  ar.events = []; ar.bladeHits();
  check(has(ar, 'chain') && a2.hp < a2hp, 'Arc Lash: a wide hit chains to a nearby enemy');

  const cr = quiet(37); own(cr, 'crit', 2);
  const c1 = onBlade(cr, 'brute', true); const chp = c1.e.hp;
  cr.rng.next = () => 0;
  cr.events = []; cr.bladeHits();
  const normal = RULES.dmg * (1 + RULES.wideDmg);
  check(has(cr, 'crit') && Math.abs(chp - c1.e.hp - normal * 2.5) < 0.01, 'Apex Strike: a full swing can crit for 2.5x');

  const em = quiet(38); own(em, 'ember');
  run(em, 0.6, { wide: true }); run(em, 0.2, {});
  const fire = em.hazards.find((h) => h.kind === 'fire');
  check(!!fire, 'Ember Trail: wide blades leave fire');
  const fe = em.addEnemy('brute', fire.x, fire.y); fe.spd = 0; const fhp = fe.hp;
  em.moveHazards(0.3);
  check(fe.hp < fhp, 'the fire burns enemies');

  const st = quiet(39); own(st, 'streak');
  st.hearts = 2;
  for (let i = 0; i < 24; i++) st.kill(st.addEnemy('mote', st.p.x + 80, st.p.y));
  check(st.hearts === 3, 'Bloodline: a streak of 24 kills heals 1');

  const sz = quiet(40); own(sz, 'static');
  const ze = sz.addEnemy('brute', sz.p.x + 40, sz.p.y); const zhp = ze.hp;
  sz.events = []; sz.hurt(sz.p.x, sz.p.y);
  check(has(sz, 'zap') && ze.hp < zhp && sz.p.inv > RULES.invuln, 'Static Hull: getting hit zaps enemies near you');

  const gd = quiet(41); const r0 = gd.bladeR(); gd.stats.guard = 1;
  check(Math.abs(gd.bladeR() - r0 * 1.5) < 0.01, 'Bulwark: tight blades are 50% bigger');
  const wv = (lvl) => { const g = quiet(42); own(g, 'weave', lvl); const { e } = onBlade(g, 'brute', false); const h = e.hp; g.bladeHits(); return h - e.hp; };
  check(Math.abs(wv(1) / wv(0) - 1.35) < 0.01, 'Tight Weave: tight hits deal +35%');
  const ln = quiet(43); ln.choices = ['lens', 'edge', 'spin']; ln.pending = 1; ln.choose('lens'); ln.gain(1);
  check(Math.abs(ln.xp - 1.25) < 0.01, 'Prism Lens: shards are worth 25% more');
  const simple = { edge: (g) => g.stats.dmgMul, chain: (g) => g.stats.rWide, spin: (g) => g.stats.spinMul, boots: (g) => g.stats.speedMul, magnet: (g) => g.stats.pickupMul, heart: (g) => g.maxHearts };
  for (const id in simple) {
    const g = quiet(44); const before = simple[id](g);
    g.choices = [id, 'blade', 'guard']; g.pending = 1; g.choose(id);
    check(simple[id](g) > before, `${UPGRADES[id].name} raises its stat`);
  }

  // evolutions: offered once both parts are maxed, never before
  const ev = quiet(45);
  own(ev, 'nova', UPGRADES.nova.max); own(ev, 'ember', UPGRADES.ember.max - 1);
  let early = false;
  for (let i = 0; i < 40; i++) { ev.offer(); if (ev.choices.includes('supernova')) early = true; ev.choices = null; }
  check(!early, 'an evolution is not offered before both parts are maxed');
  own(ev, 'ember', UPGRADES.ember.max);
  ev.offer();
  check(ev.choices.includes('supernova'), 'Supernova is offered once Pulse Nova and Ember Trail are maxed');
  ev.pending = 1; ev.choose('supernova');
  check(has(ev, 'evolve') && ev.lv('supernova') === 1, 'picking it evolves');
  ev.release();
  check(Math.abs(ev.cds.nova - (4.5 - UPGRADES.nova.max) * 0.5) < 0.01 && ev.hazards.filter((h) => h.kind === 'fire').length >= 12, 'Supernova: nova recharges twice as fast and leaves a ring of fire');
  const evoIds = Object.keys(UPGRADES).filter((id) => UPGRADES[id].evo);
  for (const id of evoIds) {
    const g = quiet(46);
    for (const part of UPGRADES[id].evo) own(g, part, UPGRADES[part].max);
    g.offer();
    check(g.choices[0] === id && UPGRADES[id].evo.every((x) => UPGRADES[x] && !UPGRADES[x].evo), `${UPGRADES[id].name} evolves from ${UPGRADES[id].evo.join(' + ')}`);
  }
  const sw = quiet(47); own(sw, 'blade', 5); own(sw, 'spin', 4); sw.stats.blades = 7;
  sw.choices = ['sunwheel']; sw.pending = 1; sw.choose('sunwheel');
  // (flail rework: Sunwheel now makes the idle circling faster instead of keeping the wide spin)
  const plainSw = quiet(47); run(plainSw, 2, {}); run(sw, 2, {});
  const idleSpeed = (g) => g.blades.reduce((m, b) => m + Math.hypot(b.vx, b.vy), 0) / g.blades.length;
  check(sw.stats.blades === 9 && sw.blades.length === 9 && idleSpeed(sw) > idleSpeed(plainSw) * 1.4, 'Sunwheel: +2 blades and they circle much faster');
  const tm = quiet(48); own(tm, 'boomer', 2); own(tm, 'chain', 3); own(tm, 'twinmoon');
  tm.addEnemy('brute', tm.p.x + 100, tm.p.y); tm.release();
  check(tm.hazards.filter((h) => h.kind === 'boomer').length === 2, 'Twin Moons: two boomerangs at once');
  const px = quiet(49); own(px, 'phoenix');
  px.hearts = 1; px.events = []; px.hurt(px.p.x, px.p.y);
  check(px.hearts === 3 && !px.over && has(px, 'revive'), 'Phoenix Core: rise again with 3 hearts');
  px.p.inv = 0; px.hearts = 1; px.hurt(px.p.x, px.p.y);
  check(px.over, 'Phoenix Core works once per run');
  const pm = quiet(50); own(pm, 'mirror', 2); own(pm, 'guard', 2); own(pm, 'prismatic');
  pm.fire(pm.blades[0].x, pm.blades[0].y, 0, 0, 'green'); pm.bladeHits();
  check(pm.shots.filter((x) => x.friendly).length === 3, 'Prismatic Mirror: reflected shots split in three');
  const owner = pm.addEnemy('sniper', pm.p.x + 100, pm.p.y); owner.spd = 0;
  pm.hazards.push({ kind: 'laser', x: owner.x, y: owner.y, a: Math.PI, len: 560, w: 4, off: 6, phase: 'fire', t: 0, warn: 1, dur: 0.5, owner: owner.id, boss: false });
  pm.moveHazards(STEP);
  check(pm.hearts === RULES.hearts, 'Prismatic Mirror: a tight orbit cuts through lasers');
  const tp = quiet(51); own(tp, 'arc', 2); own(tp, 'crit', 2); own(tp, 'tempest');
  const t1 = onBlade(tp, 'brute', true);
  const ta = Math.atan2(t1.e.y - tp.p.y, t1.e.x - tp.p.x);
  for (let i = 1; i <= 7; i++) { const x = tp.addEnemy('brute', t1.e.x + Math.cos(ta) * 30 * i, t1.e.y + Math.sin(ta) * 30 * i); x.spd = 0; }
  tp.rng.next = () => 0; tp.cds.chain = 1; // the plain chain is on cooldown: only the crit chains
  tp.events = []; tp.bladeHits();
  const chain = tp.events.find((x) => x.type === 'chain');
  check(chain && chain.pts.length === 1 + UPGRADES.arc.max + 1 + 3, 'Tempest Halo: crits always chain, 3 more jumps');

  // every upgrade has an icon (the base set in ui.js, the rest in shapes.js)
  const base = ['blade', 'edge', 'chain', 'spin', 'boots', 'magnet', 'heart', 'guard'];
  const missing = Object.values(UPGRADES).map((u) => u.icon).filter((i) => !base.includes(i) && !EXTRA_ICONS[i]);
  check(!missing.length, `every upgrade has an icon${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
}

export function play(seed, bot, maxSeconds = 400) {
  const g = new Game(seed);
  let picks = 0; let wideTime = 0;
  while (!g.over && g.elapsed < maxSeconds) {
    if (g.choices) { g.choose(bot.pick(g)); picks += 1; continue; }
    const input = bot.decide(g, STEP) || {};
    if (input.wide) wideTime += STEP;
    g.step(STEP, input);
  }
  return { g, picks, wideShare: wideTime / Math.max(1, g.elapsed) };
}

checkRules();
checkContent();
const one = play(12345, new Bot());
console.log(`bot: ${one.g.won ? 'WON' : 'lost'} kills=${one.g.kills} level=${one.g.level} hearts=${one.g.hearts} time=${one.g.elapsed.toFixed(1)}s wide=${(one.wideShare * 100).toFixed(0)}%`);
check(one.g.over, 'the run ends');
check(one.picks >= 3, `the bot levels up and picks upgrades (${one.picks})`);
check(one.wideShare > 0.1 && one.wideShare < 0.9, 'the bot uses both tight and wide');
const idle = play(12345, new Bot({ playing: false }));
check(idle.g.over && !idle.g.won && idle.g.elapsed < 60, `idle player loses fast (${idle.g.elapsed.toFixed(0)} s)`);

const N = 60;
let wins = 0; let boss = 0; let kills = 0; let time = 0;
for (let s = 1; s <= N; s++) {
  const r = play(s * 7919, new Bot({ seed: s }));
  if (r.g.won) wins += 1;
  if (r.g.bossSpawned) boss += 1;
  kills += r.g.kills; time += r.g.elapsed;
}
console.log(`balance: ${N} bot runs, won ${wins}, reached the boss ${boss}, avg kills ${(kills / N).toFixed(0)}, avg time ${(time / N).toFixed(0)} s`);
check(wins >= N * 0.15 && wins <= N * 0.85, `the bot wins some runs but not all (${wins}/${N})`);
check(boss >= N * 0.4, `the bot reaches the boss in most runs (${boss}/${N})`);
check(time / N > 60 && time / N < 240, 'an average run lasts 1 to 4 minutes');

if (failures.length) { console.log(`PLAYTEST FAIL (${failures.length})`); process.exit(1); }
console.log('PLAYTEST PASS');
