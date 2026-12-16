// Browser smoke test: serves the game, lets the playtest bot play a whole run with the
// real mouse (move to steer, hold the button to swing wide, click upgrade cards),
// fails on any script error, and saves screenshots.
// Run: node tests/smoke.mjs [dir]   (dir defaults to game/; verify.sh passes build/web)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = process.argv[2] || 'game';
const OUT = 'build/screens';
fs.mkdirSync(OUT, { recursive: true });

const server = await serve(dir);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
const failures = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };

try {
  await page.goto(`http://127.0.0.1:${server.address().port}/?seed=4242&speed=3`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/1-title.png` });
  // big screen title, then back to the itch.io-sized viewport
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/1-title-1080.png` });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(300);
  await page.evaluate(async () => { const m = await import('./js/bot.js'); window.__bot = new m.Bot({ seed: 3 }); });
  await page.click('[data-act="start"]');
  const box = await page.locator('#stageWrap').boundingBox();
  check(box.width >= 900 && Math.abs(box.width / box.height - 16 / 9) < 0.02, `the stage is large and 16:9 at 1280x720 (${Math.round(box.width)}x${Math.round(box.height)})`);
  let paused = false;
  let held = false; let picks = 0; let wideFrames = 0; let frames = 0;
  const shots = { play: false, pick: false, boss: false, late: false };
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const s = await page.evaluate(() => {
      const st = window.__pw.state; const g = st.game;
      const act = st.phase === 'play' ? window.__bot.decide(g, 0.1) : null;
      const pick = st.phase === 'pick' ? window.__bot.pick(g) : null;
      return { phase: st.phase, t: g.elapsed, boss: !!g.boss, enemies: g.enemies.length, act, pick, wideNow: g.orbit.t > 0.5 };
    });
    if (s.phase === 'over' || s.phase === 'title') break;
    if (s.phase === 'pick') {
      if (held) { await page.mouse.up(); held = false; }
      if (!shots.pick) { await page.waitForTimeout(350); await page.screenshot({ path: `${OUT}/3-pick.png` }); shots.pick = true; }
      await page.click(`[data-pick="${s.pick}"].armed`); // waits out the click guard
      picks += 1;
      continue;
    }
    if (s.act) {
      await page.mouse.move(box.x + (s.act.tx / 480) * box.width, box.y + (s.act.ty / 270) * box.height);
      if (s.act.wide && !held) { await page.mouse.down(); held = true; }
      if (!s.act.wide && held) { await page.mouse.up(); held = false; }
    }
    if (!paused && s.t > 6) {
      // Escape opens the pause menu, the run stands still, resume continues it
      paused = true;
      if (held) { await page.mouse.up(); held = false; }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      const p0 = await page.evaluate(() => ({ phase: window.__pw.state.phase, t: window.__pw.state.game.elapsed }));
      check(p0.phase === 'pause' && await page.isVisible('#modal.on [data-act="resume"]'), 'Escape opens the pause menu');
      await page.screenshot({ path: `${OUT}/2-pause.png` });
      await page.waitForTimeout(300);
      const p1 = await page.evaluate(() => window.__pw.state.game.elapsed);
      check(p1 === p0.t, 'the run stands still while paused');
      await page.click('#modal.on [data-act="resume"]');
      await page.waitForTimeout(400);
      const p2 = await page.evaluate(() => ({ phase: window.__pw.state.phase, t: window.__pw.state.game.elapsed }));
      check((p2.phase === 'play' || p2.phase === 'pick' || p2.phase === 'over') && p2.t > p1, 'resume continues the run');
      continue;
    }
    frames += 1; if (s.wideNow) wideFrames += 1;
    if (!shots.play && s.t > 25 && s.enemies > 8) { await page.screenshot({ path: `${OUT}/2-play.png` }); shots.play = true; }
    if (!shots.late && s.t > 110) { await page.screenshot({ path: `${OUT}/4-swarm.png` }); shots.late = true; }
    if (!shots.boss && s.boss && s.t > 158) { await page.screenshot({ path: `${OUT}/5-boss.png` }); shots.boss = true; }
    await page.waitForTimeout(25);
  }
  if (held) await page.mouse.up();
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${OUT}/6-over.png` });
  const end = await page.evaluate(() => { const g = window.__pw.state.game; return { phase: window.__pw.state.phase, kills: g.kills, won: g.won, t: g.elapsed, level: g.level }; });
  console.log(`smoke: ${end.won ? 'WON' : 'lost'} kills ${end.kills}, level ${end.level}, ${end.t.toFixed(0)} s, ${picks} picks, wide ${((wideFrames / Math.max(1, frames)) * 100).toFixed(0)}% of samples`);
  check(end.phase === 'over', 'the bot plays a whole run with the real mouse');
  check(end.kills >= 20, 'the bot kills enemies in the browser');
  check(picks >= 2, 'the bot clicks upgrade cards');
  check(wideFrames > 0 && wideFrames < frames, 'holding the mouse button swings the orbit wide');
  check(await page.isVisible('#modal.on [data-act="start"]'), 'the end screen offers a new run');
  // narrow screen still lays out
  await page.setViewportSize({ width: 820, height: 900 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/7-narrow.png` });
} catch (e) {
  failures.push(String(e));
  console.log(`FAIL ${e}`);
}
check(errors.length === 0, `no script errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
server.close();
if (failures.length) { console.log('SMOKE FAIL'); process.exit(1); }
console.log(`SMOKE PASS (screenshots in ${OUT}/)`);
