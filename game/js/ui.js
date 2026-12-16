// The page around the canvas: HUD, build panel, modals, toasts, tooltips, icons.
import { RULES, UPGRADES } from './data.js';

export const $ = (id) => document.getElementById(id);

// Neon line icons (inline SVG, drawn in this repo).
const C = { c: '#38f6ff', p: '#ff3ea5', m: '#ff4bf0', v: '#a35bff', y: '#ffe14a', r: '#ff3d5a', g: '#5bff9a', w: '#f4f0ff' };
const ICONS = {
  blade: `<circle cx="32" cy="32" r="20" stroke="${C.v}" stroke-dasharray="3 5"/><path d="M32 6l5 14-5 4-5-4z" stroke="${C.m}" fill="${C.m}33"/><path d="M32 58l-5-14 5-4 5 4z" stroke="${C.m}" fill="${C.m}33"/><path d="M58 32l-14 5-4-5 4-5z" stroke="${C.c}" fill="${C.c}33"/><circle cx="32" cy="32" r="4" fill="${C.w}"/>`,
  edge: `<path d="M14 50L46 18l4 4-32 32z" stroke="${C.p}" fill="${C.p}33"/><path d="M46 18l6-8 2 2-8 6" stroke="${C.w}"/><path d="M20 30c-4-6 2-10 0-16 6 4 8 10 4 14M40 50c6 2 10-2 14 2-4 4-10 4-12 0" stroke="${C.y}"/>`,
  chain: `<circle cx="32" cy="32" r="6" fill="${C.w}"/><circle cx="32" cy="32" r="24" stroke="${C.m}" stroke-dasharray="6 4"/><path d="M38 32h10M50 28l6 4-6 4" stroke="${C.c}"/>`,
  spin: `<path d="M50 24a20 20 0 1 0 2 14" stroke="${C.c}"/><path d="M52 12v12H40" stroke="${C.c}"/><path d="M28 20l-6 14h10l-6 14" stroke="${C.y}"/>`,
  boots: `<path d="M12 40l20-16 20 16-20-6z" stroke="${C.c}" fill="${C.c}22"/><path d="M24 46h-12M30 52h-14M36 46h-6" stroke="${C.p}"/>`,
  magnet: `<path d="M18 14v18a14 14 0 0 0 28 0V14h-8v18a6 6 0 0 1-12 0V14z" stroke="${C.r}" fill="${C.r}22"/><path d="M18 20h8M38 20h8" stroke="${C.w}"/><path d="M32 54l3 4-3 4-3-4z" stroke="${C.y}"/>`,
  heart: `<path d="M32 52S10 38 10 24a11 11 0 0 1 22-3 11 11 0 0 1 22 3c0 14-22 28-22 28z" stroke="${C.r}" fill="${C.r}33"/><path d="M32 26v14M25 33h14" stroke="${C.w}"/>`,
  guard: `<path d="M32 8l20 8v14c0 12-8 22-20 26-12-4-20-14-20-26V16z" stroke="${C.c}" fill="${C.c}22"/><path d="M32 18v28M22 30h20" stroke="${C.m}"/>`,
};
export const icon = (id) => `<svg viewBox="0 0 64 64" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] || ''}</svg>`;
export const heartSvg = (on) => `<svg viewBox="0 0 24 24" class="${on ? '' : 'gone'}"><path d="M12 21S2 14.5 2 8.5A5 5 0 0 1 12 6a5 5 0 0 1 10 2.5C22 14.5 12 21 12 21z" fill="currentColor"/></svg>`;
export const LOGO = `<svg viewBox="0 0 64 64" fill="none" stroke-width="3" stroke-linecap="round"><circle cx="32" cy="32" r="24" stroke="#ff4bf0" stroke-dasharray="8 6"/><path d="M46 32L26 20l4 12-4 12z" stroke="#38f6ff" fill="#38f6ff33"/><path d="M32 4l4 6-4 4-4-4z" fill="#ff4bf0" stroke="#ff4bf0"/></svg>`;
export const SOUND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14"/></svg>';
export const SOUND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';

export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function renderHud(g, best) {
  let h = '';
  for (let i = 0; i < g.maxHearts; i++) h += heartSvg(i < g.hearts);
  if ($('hearts').dataset.n !== `${g.hearts}/${g.maxHearts}`) { $('hearts').innerHTML = h; $('hearts').dataset.n = `${g.hearts}/${g.maxHearts}`; }
  $('time').textContent = fmtTime(g.elapsed);
  $('kills').textContent = `${g.kills}`;
  $('level').textContent = `${g.level}`;
  $('xp').style.width = `${Math.min(100, (g.xp / g.need) * 100)}%`;
  $('best').textContent = `${best}`;
  const o = g.orbit;
  $('gaugeKnob').style.left = `${4 + o.t * 92}%`;
  $('gauge').classList.toggle('wide', o.t > 0.5);
  $('orbitState').textContent = o.t > 0.95 ? 'WIDE' : o.t < 0.05 ? 'TIGHT' : 'SWINGING';
  $('stDmg').textContent = `${Math.round(RULES.dmg * g.stats.dmgMul * (1 + RULES.wideDmg * o.t))}`;
  $('stBlades').textContent = `${g.stats.blades}`;
  $('stReach').textContent = `${Math.round(g.stats.rWide)}`;
  $('wave').textContent = g.bossSpawned ? 'BOSS' : `WAVE ${g.wave}`;
  $('holdhint').classList.toggle('wide', o.t > 0.5);
  const b = g.boss;
  $('bossbar').classList.toggle('on', !!b);
  if (b) $('bossHp').style.width = `${Math.max(0, (b.hp / b.maxHp) * 100)}%`;
}

export function renderBuild(g) {
  const ids = Object.keys(g.owned);
  $('build').innerHTML = ids.length
    ? ids.map((id) => `<div class="slot" data-tip="<h4>${UPGRADES[id].name}</h4>${UPGRADES[id].desc}<br><em>x${g.owned[id]}</em> of ${UPGRADES[id].max}">${icon(UPGRADES[id].icon)}<b>${g.owned[id]}</b></div>`).join('')
    : '<div class="empty">Level up to add upgrades.</div>';
}

export function modal(html, clear = false) { $('modalCard').innerHTML = html; $('modal').classList.add('on'); $('modal').classList.toggle('clear', clear); }
export function closeModal() { $('modal').classList.remove('on'); }

export function banner(text, kind = '', sub = '') {
  const el = $('banner');
  el.className = `banner ${kind}`;
  el.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
  void el.offsetWidth;
  el.classList.add('show');
}

export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function pickModal(g) {
  const cards = g.choices.map((id, i) => {
    const u = UPGRADES[id]; const have = g.owned[id] || 0;
    const pips = Array.from({ length: u.max }, (_, k) => `<i class="${k < have ? 'on' : ''}"></i>`).join('');
    return `<button class="pick" data-pick="${id}"><kbd>${i + 1}</kbd>${icon(u.icon)}<div class="nm">${u.name.toUpperCase()}</div><div class="ds">${u.desc}</div><div class="pips">${pips}</div></button>`;
  }).join('');
  modal(`<div class="tag">LEVEL ${g.level}</div><h2>CHOOSE AN UPGRADE</h2><div class="row">${cards}</div>`, true);
}

export function titleModal(best) {
  modal(`<svg class="hero" viewBox="0 0 120 120" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="60" cy="60" r="44" stroke="#a35bff" stroke-dasharray="4 8" opacity=".6"/>
      <g class="orb"><path d="M60 8l6 12-6 6-6-6z" stroke="#ff4bf0" fill="#ff4bf044"/><path d="M60 112l-6-12 6-6 6 6z" stroke="#ff4bf0" fill="#ff4bf044"/><path d="M112 60l-12 6-6-6 6-6z" stroke="#38f6ff" fill="#38f6ff44"/></g>
      <path d="M78 60L54 44l6 16-6 16z" stroke="#38f6ff" fill="#38f6ff33"/><circle cx="60" cy="60" r="3" fill="#fff"/></svg>
    <div class="tag">A NEON ORBIT ROGUELITE</div><h1>ORBIT<br>KNIGHT</h1>
    <ul class="how"><li>The knight follows your <em>mouse</em> (or WASD).</li>
    <li><strong>Hold</strong> the button or Space: blades swing <strong>wide</strong>. More reach, triple damage.</li>
    <li><em>Let go</em>: blades pull <em>tight</em>. Fast spin, big knockback, and they eat enemy shots.</li>
    <li>Collect shards, pick upgrades, and break <strong>the Prism</strong> at 2:30.</li></ul>
    <button class="btn hot fight" data-act="start">PLAY</button>
    <div class="best">BEST: ${best} KILLS</div>`);
}

export function endModal(g, best, newBest) {
  const title = g.won ? '<h1 class="win">PRISM<br>BROKEN</h1>' : '<h1 class="lose">KNIGHT<br>DOWN</h1>';
  const line = g.won ? 'The swarm scatters. You win.' : g.bossSpawned ? 'The Prism held. So close.' : 'The swarm got through.';
  modal(`<div class="tag">${g.won ? 'VICTORY' : 'RUN OVER'}</div>${title}<p>${line}${newBest ? ' <b style="color:var(--yellow)">New best!</b>' : ''}</p>
    <div class="stats-grid"><div>TIME<b>${fmtTime(g.elapsed)}</b></div><div>KILLS<b>${g.kills}</b></div><div>LEVEL<b>${g.level}</b></div><div>BEST<b>${best}</b></div></div>
    <div class="build" style="max-width:420px;margin:0 auto 18px;grid-template-columns:repeat(8,1fr)">${Object.keys(g.owned).map((id) => `<div class="slot" data-tip="<h4>${UPGRADES[id].name}</h4>x${g.owned[id]}">${icon(UPGRADES[id].icon)}<b>${g.owned[id]}</b></div>`).join('')}</div>
    <button class="btn hot fight" data-act="start">PLAY AGAIN</button>`);
}

// Tooltips: any element with data-tip (HTML allowed).
export function initTips() {
  const tip = $('tip');
  document.addEventListener('mousemove', (ev) => {
    const el = ev.target.closest('[data-tip]');
    if (!el) { tip.classList.remove('on'); return; }
    tip.innerHTML = el.dataset.tip;
    tip.classList.add('on');
    tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, ev.clientX + 14)}px`;
    tip.style.top = `${Math.min(window.innerHeight - tip.offsetHeight - 8, ev.clientY + 16)}px`;
  });
}
