// The in-game HUD: top bar (hearts, wave timeline, kills, level), and the overlays on the
// stage corners (orbit dial, build, streak meter, boss bar). Also tracks run stats
// the rules do not keep: kill streak and damage dealt.
import { ARENA, RULES, BOSS } from './data.js';
import { $, fmtTime, replay, heartSvg, slotHtml } from './ui.js';

const TAU = Math.PI * 2;
export const COMBO_WINDOW = 2.4; // seconds of game time a streak survives without a kill
const MILESTONES = [10, 25, 50, 100, 150, 200, 300];

export const run = { combo: 0, comboT: 0, maxCombo: 0, dmg: 0, hits: 0 };
const seen = { hearts: -1, max: -1, kills: -1, level: -1, combo: 0, killPop: 0, bossLag: 1, build: {}, blades: -1 };

export function resetRun() {
  Object.assign(run, { combo: 0, comboT: 0, maxCombo: 0, dmg: 0, hits: 0 });
  Object.assign(seen, { hearts: -1, max: -1, kills: -1, level: -1, combo: 0, bossLag: 1, build: {}, blades: -1 });
}

// Feed the step's events. Returns a streak milestone when one was just reached.
export function trackEvents(events) {
  let milestone = 0;
  for (const e of events) {
    if (e.type === 'hit' || e.type === 'crit') { run.dmg += Number(e.dmg) || 0; run.hits += 1; }
    else if (e.type === 'kill' && !e.boss) {
      run.combo += 1; run.comboT = COMBO_WINDOW;
      run.maxCombo = Math.max(run.maxCombo, run.combo);
      if (MILESTONES.includes(run.combo)) milestone = run.combo;
    } else if (e.type === 'hurt') { run.combo = 0; run.comboT = 0; }
  }
  return milestone;
}
export function tickRun(dt) {
  if (run.comboT > 0) { run.comboT -= dt; if (run.comboT <= 0) { run.comboT = 0; run.combo = 0; } }
}

// Wave ticks on the timeline, built once.
export function initHud() {
  const track = $('tlTrack');
  const waves = Math.floor(RULES.bossAt / RULES.waveLen);
  // Boss bar: a notch where each later phase starts.
  $('bossBarIn').insertAdjacentHTML('beforeend', BOSS.phases.slice(1).map((f) => `<span class="notch" style="left:${f * 100}%"></span>`).join(''));
  for (let i = 1; i < waves; i++) {
    const t = document.createElement('span');
    t.className = 'tl-tick'; t.style.left = `${((i * RULES.waveLen) / RULES.bossAt) * 100}%`;
    t.dataset.w = `${i + 1}`;
    track.appendChild(t);
  }
}

function renderHearts(g) {
  const box = $('hearts');
  if (g.maxHearts > 10) { // a huge pool (debug or future upgrades): one heart and a count
    if (seen.hearts !== g.hearts || seen.max !== g.maxHearts) {
      if (seen.max <= 10) box.innerHTML = `<span class="ht on">${heartSvg()}</span><b class="hn"></b>`;
      box.querySelector('.hn').textContent = `${g.hearts}/${g.maxHearts}`;
      if (seen.hearts > g.hearts) { replay(box.firstChild, 'lost'); replay($('vignette'), 'hit'); }
      seen.max = g.maxHearts; seen.hearts = g.hearts;
    }
    return;
  }
  if (seen.max !== g.maxHearts) {
    box.innerHTML = Array.from({ length: g.maxHearts }, () => `<span class="ht">${heartSvg()}</span>`).join('');
    seen.max = g.maxHearts; seen.hearts = -1;
  }
  if (seen.hearts === g.hearts) return;
  const els = box.children;
  for (let i = 0; i < els.length; i++) {
    const on = i < g.hearts;
    els[i].classList.toggle('on', on);
    if (seen.hearts >= 0 && !on && i < seen.hearts) replay(els[i], 'lost');
    if (seen.hearts >= 0 && on && i >= seen.hearts) replay(els[i], 'gain');
  }
  box.classList.toggle('low', g.hearts <= 1 && !g.over);
  $('vignette').classList.toggle('low', g.hearts <= 1 && !g.over);
  if (seen.hearts > g.hearts) replay($('vignette'), 'hit');
  seen.hearts = g.hearts;
}

function renderTimeline(g) {
  const t = g.elapsed; const B = RULES.bossAt;
  $('time').textContent = fmtTime(t);
  $('tlFill').style.width = `${Math.min(100, (t / B) * 100)}%`;
  $('tlKnob').style.left = `${Math.min(100, (t / B) * 100)}%`;
  const boss = g.bossSpawned;
  $('timeline').classList.toggle('boss', boss);
  $('timeline').classList.toggle('soon', !boss && B - t < 15);
  $('wave').textContent = boss ? 'BOSS' : `WAVE ${g.wave}`;
  $('waveNext').textContent = boss ? (g.boss ? 'BREAK THE PRISM' : 'PRISM BROKEN') : `PRISM IN ${fmtTime(Math.max(0, B - t))}`;
}

function renderOrbit(g) {
  const o = g.orbit; const t = o.t;
  const r = 14 + 18 * t;
  $('dialRing').setAttribute('r', r.toFixed(2));
  const n = g.stats.blades; const grp = $('dialBlades');
  if (seen.blades !== n) {
    grp.innerHTML = Array.from({ length: n }, () => '<path class="d-blade" d="M4.5 0L0-2.6-4.5 0 0 2.6z"/>').join('');
    seen.blades = n;
  }
  const kids = grp.children;
  // the dial mirrors the real flail: each blade at its own angle and tether length
  const span = Math.max(1, g.stats.rWide - RULES.rTight);
  for (let i = 0; i < kids.length; i++) {
    const b = g.blades[i]; if (!b) continue;
    const d = Math.hypot(b.x - g.p.x, b.y - g.p.y);
    const br = 14 + 18 * Math.max(0, Math.min(1, (d - RULES.rTight) / span));
    const a = (b.a * 180) / Math.PI;
    kids[i].setAttribute('transform', `rotate(${a.toFixed(1)}) translate(${br.toFixed(2)} 0) rotate(90)`);
  }
  void TAU;
  const ov = $('ovOrbit');
  ov.classList.toggle('wide', t > 0.5);
  ov.style.setProperty('--t', t.toFixed(3));
  $('orbitState').textContent = t > 0.75 ? 'WHIP' : t < 0.12 ? 'GUARD' : 'SWING';
  $('holdhint').textContent = t > 0.5 ? 'STOP TO REEL IN A GUARD' : 'TURN HARD TO WHIP';
  $('holdhint').classList.toggle('dim', g.elapsed > 40);
  const s = g.stats;
  $('stDmg').textContent = `${Math.round(RULES.dmg * (s.dmgMul || 1) * (1 + RULES.wideDmg * t))}`;
  $('stBlades').textContent = `${n}`;
  $('stReach').textContent = `${Math.round(s.rWide)}`;
}

const ROMAN = ['I', 'II', 'III', 'IV'];
function renderBoss(g) {
  const b = g.boss;
  const bar = $('bossbar');
  bar.classList.toggle('on', !!b);
  if (!b) return;
  const f = Math.max(0, b.hp / b.maxHp);
  seen.bossLag = Math.min(1, Math.max(f, seen.bossLag - 0.004));
  $('bossHp').style.width = `${f * 100}%`;
  $('bossLag').style.width = `${seen.bossLag * 100}%`;
  const ph = b.phase || (f > BOSS.phases[1] ? 1 : f > BOSS.phases[2] ? 2 : 3);
  const angry = !!b.angry || ph >= 3;
  const shielded = (b.shield || 0) > 0;
  bar.classList.toggle('angry', angry);
  bar.classList.toggle('shielded', shielded);
  const el = $('bossPhase');
  el.textContent = shielded ? 'SHIELDED' : `PHASE ${ROMAN[ph - 1] || ph}${angry ? ' · ENRAGED' : ''}`;
  el.classList.toggle('sh', shielded);
  bar.querySelectorAll('.notch').forEach((n, i) => n.classList.toggle('past', ph >= i + 2));
}

function renderCombo() {
  const el = $('combo');
  const on = run.combo >= 3;
  el.classList.toggle('on', on);
  if (!on) { seen.combo = run.combo; return; }
  if (run.combo !== seen.combo) {
    $('comboN').textContent = `${run.combo}`;
    if (run.combo > seen.combo) replay($('comboN'), 'pop');
    el.dataset.tier = run.combo >= 50 ? '4' : run.combo >= 25 ? '3' : run.combo >= 10 ? '2' : '1';
    $('comboL').textContent = run.combo >= 50 ? 'UNSTOPPABLE' : run.combo >= 25 ? 'RAMPAGE' : run.combo >= 10 ? 'FRENZY' : 'STREAK';
    seen.combo = run.combo;
  }
  $('comboBar').style.transform = `scaleX(${(run.comboT / COMBO_WINDOW).toFixed(3)})`;
}

// Overlays fade when the knight walks under them, so they never hide the fight.
function fadeNear(g) {
  const wrap = $('stageWrap');
  const W = wrap.clientWidth; const H = wrap.clientHeight;
  const px = (g.p.x / ARENA.w) * W; const py = (g.p.y / ARENA.h) * H; const m = 46;
  for (const id of ['ovOrbit', 'build', 'combo', 'bossbar']) {
    const el = $(id);
    const near = px > el.offsetLeft - m && px < el.offsetLeft + el.offsetWidth + m && py > el.offsetTop - m && py < el.offsetTop + el.offsetHeight + m;
    el.classList.toggle('near', near);
  }
}

export function renderHud(g) {
  renderHearts(g);
  renderTimeline(g);
  if (seen.kills !== g.kills) {
    $('kills').textContent = `${g.kills}`;
    const now = performance.now();
    if (seen.kills >= 0 && g.kills > seen.kills && now - seen.killPop > 90) { replay($('kills').parentElement, 'pop'); seen.killPop = now; }
    seen.kills = g.kills;
  }
  if (seen.level !== g.level) {
    $('level').textContent = `${g.level}`;
    if (seen.level > 0 && g.level > seen.level) replay($('lvlBox'), 'lvlup');
    seen.level = g.level;
  }
  $('xp').style.width = `${Math.min(100, (g.xp / g.need) * 100)}%`;
  $('xpTxt').textContent = `${Math.floor(g.xp)} / ${g.need}`;
  renderOrbit(g);
  renderBoss(g);
  renderCombo();
  fadeNear(g);
}

export function renderBuild(g) {
  const ids = Object.keys(g.owned);
  const el = $('build');
  el.classList.toggle('empty', !ids.length);
  el.innerHTML = ids.length ? `<div class="ob-title">BUILD</div><div class="slots">${ids.map((id) => slotHtml(id, g.owned[id])).join('')}</div>` : '';
  ids.forEach((id, i) => {
    if ((seen.build[id] || 0) < g.owned[id]) el.querySelectorAll('.slot')[i]?.classList.add('fresh');
  });
  seen.build = { ...g.owned };
}
