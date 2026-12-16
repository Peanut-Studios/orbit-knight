// Page primitives: icons, modal, banner, toasts, tooltips, small helpers.
// The HUD lives in hud.js, the screens (title, pause, pick, end) in screens.js.
import { UPGRADES } from './data.js';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const fmtNum = (n) => Math.round(n).toLocaleString('en-US');

// Restart a CSS animation class on an element.
export function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
}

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
// More icons can arrive from shapes.js (EXTRA_ICONS); main.js merges them in.
export const hasIcon = (id) => !!ICONS[id];
export function addIcons(extra) { if (extra && typeof extra === 'object') Object.assign(ICONS, extra); }
const fallbackIcon = (id) => `<path d="M32 6l22 13v26L32 58 10 45V19z" stroke="${C.v}" fill="${C.v}22"/><text x="32" y="40" text-anchor="middle" font-family="Orbitron, sans-serif" font-size="20" font-weight="900" fill="${C.w}" stroke="none">${esc(String(id || '?')[0].toUpperCase())}</text>`;
export const icon = (id) => `<svg viewBox="0 0 64 64" fill="none" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[id] || fallbackIcon(id)}</svg>`;

// Upgrade helpers that survive new fields (rarity, evolutions) arriving in data.js.
export const upg = (id) => UPGRADES[id] || { name: id, desc: '', max: 1, icon: id };
export const rarityOf = (u) => (u.evolve || u.evolution || u.evo || u.rarity === 'evolution' || u.rarity === 'evolve' ? 'evo' : ['rare', 'epic'].includes(u.rarity) ? u.rarity : 'common');
export const RARITY_NAME = { common: 'COMMON', rare: 'RARE', epic: 'EPIC', evo: 'EVOLUTION' };
export function upgradeTip(id, have) {
  const u = upg(id); const r = rarityOf(u);
  return esc(`<h4>${esc(u.name)}</h4><span class="r-${r}">${RARITY_NAME[r]}</span><br>${esc(u.desc)}${have != null ? `<br><em>${have} / ${u.max}</em>` : ''}`);
}
export const slotHtml = (id, n) => `<div class="slot r-${rarityOf(upg(id))}" data-tip="${upgradeTip(id, n)}">${icon(upg(id).icon || id)}<b>${n}</b></div>`;

export const heartSvg = () => '<svg viewBox="0 0 24 24"><path d="M12 21S2 14.5 2 8.5A5 5 0 0 1 12 6a5 5 0 0 1 10 2.5C22 14.5 12 21 12 21z" fill="currentColor"/></svg>';
export const LOGO = '<svg viewBox="0 0 64 64" fill="none" stroke-width="3" stroke-linecap="round"><circle cx="32" cy="32" r="24" stroke="#ff4bf0" stroke-dasharray="8 6"/><path d="M46 32L26 20l4 12-4 12z" stroke="#38f6ff" fill="#38f6ff33"/><path d="M32 4l4 6-4 4-4-4z" fill="#ff4bf0" stroke="#ff4bf0"/></svg>';
export const SOUND_ON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14"/></svg>';
export const SOUND_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
export const PAUSE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
export const PRISM_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2l9 16H3z"/><path d="M12 2v16M7 11h10" opacity=".6"/></svg>';

export function modal(html, kind = '') {
  const m = $('modal');
  $('modalCard').innerHTML = html;
  $('modalCard').className = `modal-card ${kind}`;
  m.className = `modal on ${kind}`;
  $('tip').classList.remove('on');
}
export function closeModal() { $('modal').className = 'modal'; $('tip').classList.remove('on'); }
export const modalOn = () => $('modal').classList.contains('on');

export function banner(text, kind = '', sub = '') {
  const el = $('banner');
  el.className = `banner ${kind}`;
  el.innerHTML = `<span class="bt" data-t="${esc(text)}">${esc(text)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`;
  void el.offsetWidth;
  el.classList.add('show');
}

export function toast(text, kind = '', iconId = null) {
  const box = $('toasts');
  while (box.childElementCount > 3) box.firstChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${iconId ? icon(iconId) : ''}<span>${esc(text)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

// Tooltips: any element with data-tip (HTML allowed).
export function initTips() {
  const tip = $('tip');
  document.addEventListener('mousemove', (ev) => {
    const el = ev.target.closest?.('[data-tip]');
    if (!el || el.closest('.hud-off')) { tip.classList.remove('on'); return; }
    if (tip.dataset.src !== el.dataset.tip) { tip.innerHTML = el.dataset.tip; tip.dataset.src = el.dataset.tip; }
    tip.classList.add('on');
    tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tip.offsetWidth - 8, ev.clientX + 14))}px`;
    tip.style.top = `${Math.max(8, Math.min(window.innerHeight - tip.offsetHeight - 8, ev.clientY + 18))}px`;
  });
  document.addEventListener('mouseleave', () => tip.classList.remove('on'));
}
