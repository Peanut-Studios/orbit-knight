// Automated playtest. Run: node tests/playtest.mjs
// Rule checks on the pure logic, then the bot plays whole runs.
// Exit code 0 = pass, 1 = fail. Update the bot when the mechanic changes;
// never delete checks to make it pass.
import { RULES, ENEMIES } from '../game/js/data.js';
import { Game } from '../game/js/logic.js';
import { Bot } from '../game/js/bot.js';

const STEP = 1 / 60;
const failures = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}
const run = (g, secs, input = {}) => { for (let i = 0; i < secs * 60 && !g.paused; i++) g.step(STEP, input); };
const quiet = (seed = 1) => { const g = new Game(seed); g.spawn = () => {}; return g; };

function checkRules() {
  // the orbit swings wide while held and comes back when released
  const g = quiet();
  run(g, 0.5, { wide: true });
  check(Math.abs(g.orbit.r - RULES.rWide) < 0.01 && g.orbit.t === 1, 'holding swings the orbit wide');
  const a0 = g.orbit.angle; g.step(STEP, { wide: true }); const wideSpin = g.orbit.angle - a0;
  run(g, 0.5, {});
  check(Math.abs(g.orbit.r - RULES.rTight) < 0.01, 'releasing pulls the orbit tight');
  const a1 = g.orbit.angle; g.step(STEP, {}); const tightSpin = g.orbit.angle - a1;
  check(tightSpin > wideSpin * 1.5, 'a tight orbit spins faster');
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
