// The screens shown in the modal: title, settings, pause, level-up pick, end of run.
import { RULES } from './data.js';
import { $, esc, fmtTime, fmtNum, icon, modal, upg, rarityOf, RARITY_NAME, slotHtml, SOUND_ON, SOUND_OFF } from './ui.js';
import { settings, records } from './store.js';

export const PICK_GUARD = 450; // ms before level-up cards take a click

const HERO = `<svg class="hero" viewBox="0 0 120 120" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="60" cy="60" r="52" stroke="#a35bff" stroke-dasharray="2 7" opacity=".55"/>
  <circle cx="60" cy="60" r="40" stroke="#ff4bf0" stroke-width="1.5" opacity=".35"/>
  <g class="orb"><path d="M60 12l6 12-6 6-6-6z" stroke="#ff4bf0" fill="#ff4bf055"/><path d="M60 108l-6-12 6-6 6 6z" stroke="#ff4bf0" fill="#ff4bf055"/><path d="M108 60l-12 6-6-6 6-6z" stroke="#38f6ff" fill="#38f6ff55"/><path d="M12 60l12-6 6 6-6 6z" stroke="#38f6ff" fill="#38f6ff55"/></g>
  <path d="M78 60L54 44l6 16-6 16z" stroke="#38f6ff" fill="#38f6ff33"/><circle cx="60" cy="60" r="3" fill="#fff"/></svg>`;

// Small looping diagrams of the one verb.
const blades = (n, r, cls) => Array.from({ length: n }, (_, i) => `<path class="${cls}" transform="rotate(${(360 / n) * i}) translate(${r} 0) rotate(90)" d="M5 0L0-3-5 0 0 3z"/>`).join('');
const DIAG_TIGHT = `<svg class="diag tight" viewBox="-50 -50 100 100" fill="none">
  <circle r="46" class="dg-bound"/>
  ${[20, 140, 260].map((a, i) => `<circle r="2.6" class="dg-shot" style="--a:${a}deg;animation-delay:${i * 0.45}s"/>`).join('')}
  <g class="dg-spin fast"><circle r="15" class="dg-ring"/>${blades(3, 15, 'dg-blade')}</g>
  <circle r="15" class="dg-shield"/>
  <path d="M7 0L-5-6l2 6-2 6z" class="dg-knight"/></svg>`;
const DIAG_WIDE = `<svg class="diag wide" viewBox="-50 -50 100 100" fill="none">
  <circle r="46" class="dg-bound"/>
  ${[60, 200, 320].map((a, i) => `<path class="dg-foe" style="--a:${a}deg;animation-delay:${i * 0.5}s" d="M0-4L4 0 0 4-4 0z"/>`).join('')}
  <g class="dg-spin slow"><circle r="36" class="dg-ring"/>${blades(3, 36, 'dg-blade')}</g>
  <path d="M7 0L-5-6l2 6-2 6z" class="dg-knight"/></svg>`;
const MOUSE = (held) => `<svg class="mouse ${held ? 'held' : ''}" viewBox="0 0 20 28" fill="none"><rect x="1.5" y="1.5" width="17" height="25" rx="8.5"/><path d="M10 1.5v9M1.5 10.5h17"/><path class="btn-l" d="M10 2v8.5H2V10a8 8 0 0 1 8-8z"/></svg>`;

export function settingsHtml() {
  const range = (key, label) => `<label class="set"><span>${label}</span><input type="range" min="0" max="100" step="5" data-set="${key}" value="${Math.round(settings[key] * 100)}" style="--v:${Math.round(settings[key] * 100)}%"><b data-val="${key}">${Math.round(settings[key] * 100)}</b></label>`;
  const sw = (key, label, on) => `<label class="set sw"><span>${label}</span><input type="checkbox" data-set="${key}" ${on ? 'checked' : ''}><i class="switch"></i></label>`;
  return `<div class="settings">${range('music', 'MUSIC')}${range('sfx', 'EFFECTS')}${sw('sound', 'SOUND', !settings.muted)}${sw('shake', 'SCREEN SHAKE', settings.shake)}</div>`;
}

function recordsHtml() {
  const cell = (lbl, v) => `<div><span>${lbl}</span><b>${v}</b></div>`;
  return `<div class="records">${cell('BEST KILLS', fmtNum(records.kills))}${records.fastWin ? cell('FASTEST WIN', fmtTime(records.fastWin)) : cell('LONGEST RUN', fmtTime(records.time))}${cell('BEST STREAK', `x${records.combo}`)}${cell('WINS', `${records.wins}<small>/${records.runs}</small>`)}</div>`;
}

export function titleModal() {
  modal(`<div class="title-l">
      <div class="logo">${HERO}<div><div class="tag">A NEON ORBIT ROGUELITE</div><h1 class="logo-t" data-t="ORBIT KNIGHT"><span>ORBIT</span><span>KNIGHT</span></h1></div></div>
      <p class="pitch">Blades of light circle you. Survive the neon swarm for 2:30, then break <em>the Prism</em>.</p>
      <button class="btn hot fight" data-act="start">PLAY</button>
      <div class="press">or press <kbd>SPACE</kbd></div>
      ${recordsHtml()}
      <div class="title-btns"><button class="btn ghost" data-act="mute">${settings.muted ? SOUND_OFF : SOUND_ON}<span>${settings.muted ? 'SOUND OFF' : 'SOUND ON'}</span></button><button class="btn ghost" data-act="settings"><span>SETTINGS</span></button></div>
    </div>
    <div class="title-r">
      <div class="sec-h">HOW TO PLAY</div>
      <div class="diags">
        <figure>${DIAG_TIGHT}<figcaption>${MOUSE(false)}<div><b class="c">LET GO · TIGHT</b><span>Fast spin, heavy knockback. Blades <em>eat enemy shots</em>.</span></div></figcaption></figure>
        <figure>${DIAG_WIDE}<figcaption>${MOUSE(true)}<div><b class="m">HOLD · WIDE</b><span>Long reach, slower spin, <em>triple damage</em>.</span></div></figcaption></figure>
      </div>
      <ul class="keys">
        <li><kbd>MOUSE</kbd> or <kbd>WASD</kbd><span>move the knight</span></li>
        <li><kbd>HOLD CLICK</kbd> or <kbd>SPACE</kbd><span>swing wide</span></li>
        <li><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd><span>pick upgrades</span></li>
        <li><kbd>ESC</kbd><span>pause</span></li>
      </ul>
    </div>`, 'title');
}

export function settingsModal() {
  modal(`<div class="tag">OPTIONS</div><h2 class="h2">SETTINGS</h2>${settingsHtml()}
    <div class="btnrow"><button class="btn hot" data-act="title">BACK</button></div>`, 'narrow');
}

export function pauseModal(g) {
  const ids = Object.keys(g.owned);
  modal(`<div class="tag">${fmtTime(g.elapsed)} · WAVE ${g.wave} · ${g.kills} KILLS</div><h1 class="paused" data-t="PAUSED">PAUSED</h1>
    <div class="mini-build">${ids.length ? ids.map((id) => slotHtml(id, g.owned[id])).join('') : '<span class="none">No upgrades yet.</span>'}</div>
    ${settingsHtml()}
    <div class="btnrow col"><button class="btn hot" data-act="resume">RESUME</button><div class="btnrow"><button class="btn" data-act="restart">RESTART</button><button class="btn ghost" data-act="title">QUIT TO TITLE</button></div></div>
    <div class="press"><kbd>ESC</kbd> to resume</div>`, 'narrow pause');
}

export function pickModal(g) {
  const cards = g.choices.map((id, i) => {
    const u = upg(id); const have = g.owned[id] || 0; const r = rarityOf(u);
    const pips = Array.from({ length: u.max }, (_, k) => `<i class="${k < have ? 'on' : k === have ? 'next' : ''}"></i>`).join('');
    const flag = r === 'evo' ? '<span class="flag evo">EVOLVE</span>' : have === 0 ? '<span class="flag new">NEW</span>' : have + 1 >= u.max ? '<span class="flag max">MAX</span>' : `<span class="flag lv">LV ${have + 1}</span>`;
    return `<button class="pick r-${r}" data-pick="${esc(id)}" style="--d:${i * 0.07}s">
      <div class="rar">${RARITY_NAME[r]}</div><kbd>${i + 1}</kbd>${flag}
      <div class="ic">${icon(u.icon || id)}</div>
      <div class="nm">${esc(u.name).toUpperCase()}</div><div class="ds">${esc(u.desc)}</div>
      <div class="pips">${pips}</div><i class="guard"></i></button>`;
  }).join('');
  const more = g.pending > 1 ? `<span class="more">+${g.pending - 1} MORE</span>` : '';
  const ids = Object.keys(g.owned);
  modal(`<div class="lvl-burst"></div><div class="tag">LEVEL ${g.level} ${more}</div><h2 class="h2 gold">LEVEL UP</h2><p class="sub">Choose an upgrade · click or press <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></p>
    <div class="row picks">${cards}</div>
    ${ids.length ? `<div class="mini-build small">${ids.map((id) => slotHtml(id, g.owned[id])).join('')}</div>` : ''}`, 'clear pickm');
  const at = performance.now();
  setTimeout(() => { if ($('modalCard').classList.contains('pickm')) document.querySelectorAll('.pick').forEach((el) => el.classList.add('armed')); }, PICK_GUARD);
  return at;
}

export function endModal(g, run, fresh) {
  const won = g.won;
  const title = won ? '<h1 class="end win" data-t="PRISM BROKEN">PRISM BROKEN</h1>' : '<h1 class="end lose" data-t="KNIGHT DOWN">KNIGHT DOWN</h1>';
  const line = won ? 'The swarm scatters. The grid is yours.' : g.bossSpawned ? 'The Prism held. So close.' : g.elapsed > RULES.bossAt * 0.6 ? `The Prism was ${fmtTime(RULES.bossAt - g.elapsed)} away.` : 'The swarm got through.';
  const nb = (k) => (fresh[k] && records.runs > 1 ? '<em class="nb">NEW BEST</em>' : ''); // no badges on the very first run
  const stat = (lbl, val, cls, k, fmt = '') => `<div class="${cls}"><span>${lbl}</span><b data-count="${val}" data-fmt="${fmt}">${fmt === 't' ? fmtTime(0) : '0'}</b>${nb(k)}</div>`;
  const ids = Object.keys(g.owned);
  modal(`<div class="tag">${won ? 'VICTORY' : 'RUN OVER'}</div>${title}<p class="sub">${line}</p>
    <div class="stats-grid">
      ${stat('TIME', g.elapsed, 'c', won ? 'fastWin' : 'time', 't')}${stat('KILLS', g.kills, 'p', 'kills')}${stat('LEVEL', g.level, 'y', 'level')}
      ${stat('MAX STREAK', run.maxCombo, 'm', 'combo', 'x')}${stat('DAMAGE', Math.round(run.dmg), 'v', 'dmg')}
    </div>
    <div class="sec-h">YOUR BUILD</div>
    <div class="mini-build">${ids.length ? ids.map((id) => slotHtml(id, g.owned[id])).join('') : '<span class="none">No upgrades taken.</span>'}</div>
    <div class="best-line">BEST <b>${fmtNum(records.kills)}</b> KILLS · STREAK <b>x${records.combo}</b> · ${records.fastWin ? `FASTEST WIN <b>${fmtTime(records.fastWin)}</b>` : `LONGEST RUN <b>${fmtTime(records.time)}</b>`} · WINS <b>${records.wins}/${records.runs}</b></div>
    <div class="btnrow"><button class="btn hot fight" data-act="start">PLAY AGAIN</button><button class="btn ghost" data-act="title">TITLE</button></div>
    <div class="press">press <kbd>SPACE</kbd> to play again</div>`, `endm ${won ? 'won' : 'lost'}`);
  countUp();
}

function countUp() {
  const els = [...document.querySelectorAll('[data-count]')];
  const t0 = performance.now(); const dur = 900;
  const show = (el, v) => {
    const f = el.dataset.fmt;
    el.textContent = f === 't' ? fmtTime(v) : f === 'x' ? `x${Math.round(v)}` : fmtNum(v);
  };
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur); const e = 1 - (1 - k) ** 3;
    for (const el of els) show(el, Number(el.dataset.count) * e);
    if (k < 1 && els[0]?.isConnected) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
