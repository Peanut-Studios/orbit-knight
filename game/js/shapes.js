// Upgrade icons for the new upgrades (neon line art, 64x64 viewBox; the parent <svg> in
// ui.js sets fill none, stroke-width 2.4, round caps and joins). main.js merges them in.
// The draw hooks below let a content pass draw its own enemy kinds, shots and hazards;
// they return false, so scene.js draws its built-in versions.
const c = '#38f6ff'; const p = '#ff3ea5'; const m = '#ff4bf0'; const v = '#a35bff';
const y = '#ffe14a'; const r = '#ff3d5a'; const g = '#5bff9a'; const w = '#f4f0ff';

export const EXTRA_ICONS = {
  // Tight Weave: three blades woven close around the core
  weave: `<circle cx="32" cy="32" r="5" fill="${w}" stroke="${w}"/><circle cx="32" cy="32" r="14" stroke="${c}"/><path d="M32 14l4 6-4 4-4-4zM47.6 41l-7.2.5-1.4-5.5 5.6 1.4zM16.4 41l2.9-6.6 5.6 1.4-1.4 5.5z" stroke="${m}" fill="${m}33"/><path d="M14 22a22 22 0 0 1 8-8M50 22a22 22 0 0 0-8-8M32 54a22 22 0 0 0 10-2" stroke="${p}"/>`,
  // Prism Lens: a crystal splitting light into a fan
  lens: `<path d="M24 12l14 20-14 20-8-20z" stroke="${c}" fill="${c}33"/><path d="M8 32h8" stroke="${w}"/><path d="M38 32l18-12" stroke="${p}"/><path d="M38 32h18" stroke="${y}"/><path d="M38 32l18 12" stroke="${g}"/>`,
  // Static Hull: a hull ring with sparks jumping off it
  static: `<circle cx="32" cy="32" r="12" stroke="${c}" fill="${c}22"/><path d="M30 26l-4 7h6l-3 7" stroke="${y}"/><path d="M14 14l5 6-3 2 5 6M50 14l-5 6 3 2-5 6M14 50l6-5 2 3 6-5M50 50l-6-5-2 3-6-5" stroke="${m}"/>`,
  // Ember Trail: a blade dragging flames
  ember: `<path d="M44 14l8 8-6 6-8-8z" stroke="${w}" fill="${w}33"/><path d="M38 26c-6 4-10 2-14 8s-4 12-12 16c8 2 16-2 18-8s8-8 8-16" stroke="${y}" fill="${y}22"/><path d="M28 36c-2 4-6 6-8 10M20 26c-2 2-6 2-8 6" stroke="${r}"/>`,
  // Arc Lash: a zigzag bolt linking three nodes
  arc: `<circle cx="12" cy="44" r="5" stroke="${m}" fill="${m}33"/><circle cx="34" cy="20" r="5" stroke="${m}" fill="${m}33"/><circle cx="54" cy="42" r="5" stroke="${m}" fill="${m}33"/><path d="M16 40l6-4-2-4 10-8M38 24l4 6 4-2 6 10" stroke="${c}"/>`,
  // Mirror Guard: a shield with a shot bouncing off it
  mirror: `<path d="M26 10a26 26 0 0 1 0 44" stroke="${c}"/><path d="M22 14a22 22 0 0 1 0 36" stroke="${c}" stroke-dasharray="3 4"/><path d="M56 16L30 32l26 16" stroke="${g}"/><circle cx="56" cy="16" r="3" fill="${g}" stroke="${g}"/><path d="M50 44l6 4-7 1" stroke="${g}"/>`,
  // Apex Strike: a crosshair with a star burst
  crit: `<circle cx="32" cy="32" r="20" stroke="${r}"/><path d="M32 6v10M32 48v10M6 32h10M48 32h10" stroke="${r}"/><path d="M32 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" stroke="${y}" fill="${y}33"/>`,
  // Bloodline: a heart pierced by a streak of tally marks
  streak: `<path d="M32 50S14 39 14 27a9 9 0 0 1 18-3 9 9 0 0 1 18 3c0 12-18 23-18 23z" stroke="${r}" fill="${r}22"/><path d="M8 18l8 4M8 28l8 2M8 38l8 0" stroke="${m}"/><path d="M26 30h12M32 24v12" stroke="${w}"/>`,
  // Boomerang: a curved blade with its return path
  boomer: `<path d="M14 44c8-20 22-30 40-30-10 4-20 14-24 30z" stroke="${y}" fill="${y}22"/><path d="M14 52c10 6 30 6 40-6" stroke="${c}" stroke-dasharray="4 5"/><path d="M50 40l4 6-7 1" stroke="${c}"/>`,
  // Pulse Nova: rings blowing outward
  nova: `<circle cx="32" cy="32" r="6" fill="${w}" stroke="${w}"/><circle cx="32" cy="32" r="14" stroke="${m}"/><circle cx="32" cy="32" r="23" stroke="${v}" stroke-dasharray="5 5"/><path d="M32 4v6M32 54v6M4 32h6M54 32h6M12 12l4 4M48 48l4 4M52 12l-4 4M12 52l4-4" stroke="${c}"/>`,
  // Aegis: a hex shield with a charge ring
  aegis: `<path d="M32 8l20 12v24L32 56 12 44V20z" stroke="${c}" fill="${c}22"/><path d="M32 18l11 7v14l-11 7-11-7V25z" stroke="${g}"/><path d="M27 32l4 4 7-8" stroke="${w}"/>`,
  // --- evolutions ---
  // Supernova: a star surrounded by a ring of fire
  supernova: `<path d="M32 18l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" stroke="${w}" fill="${y}33"/><circle cx="32" cy="32" r="22" stroke="${m}"/><path d="M14 16c-2-4 2-6 0-10 4 2 6 6 4 10M50 16c2-4-2-6 0-10-4 2-6 6-4 10M14 48c-2 4 2 6 0 10 4-2 6-6 4-10M50 48c2 4-2 6 0 10-4-2-6-6-4-10" stroke="${y}"/>`,
  // Tempest Halo: a halo of lightning around a crosshair
  tempest: `<circle cx="32" cy="32" r="24" stroke="${v}" stroke-dasharray="3 5"/><path d="M32 10l-5 10h8l-6 12h8L26 54" stroke="${c}" fill="none"/><path d="M14 22l6 4M50 22l-6 4M14 42l6-4M50 42l-6-4" stroke="${y}"/><circle cx="32" cy="32" r="4" stroke="${r}" fill="${r}33"/>`,
  // Prismatic Mirror: a mirrored shield splitting a shot into three
  prismatic: `<path d="M22 8a28 28 0 0 1 0 48" stroke="${c}"/><path d="M16 16l8 16-8 16" stroke="${m}" fill="${m}22"/><path d="M26 32l28-16M26 32h30M26 32l28 16" stroke="${g}"/><circle cx="54" cy="16" r="2.5" fill="${p}" stroke="${p}"/><circle cx="56" cy="32" r="2.5" fill="${y}" stroke="${y}"/><circle cx="54" cy="48" r="2.5" fill="${g}" stroke="${g}"/>`,
  // Twin Moons: two crescent blades circling each other
  twinmoon: `<path d="M24 10a16 16 0 1 0 12 26 13 13 0 1 1-12-26z" stroke="${c}" fill="${c}22"/><path d="M40 54a16 16 0 1 0-12-26 13 13 0 1 1 12 26z" stroke="${m}" fill="${m}22"/>`,
  // Phoenix Core: a winged flame rising from a heart
  phoenix: `<path d="M32 56S20 48 20 40a6 6 0 0 1 12-2 6 6 0 0 1 12 2c0 8-12 16-12 16z" stroke="${r}" fill="${r}33"/><path d="M32 34c-4-8 4-12 0-24 8 6 10 14 4 22" stroke="${y}"/><path d="M28 30C18 30 10 22 6 12c8 6 14 6 20 8M36 30c10 0 18-8 22-18-8 6-14 6-20 8" stroke="${p}"/>`,
  // Sunwheel: a sun disc with many blades
  sunwheel: `<circle cx="32" cy="32" r="10" stroke="${y}" fill="${y}33"/><path d="M32 4l3 8h-6zM32 60l-3-8h6zM4 32l8-3v6zM60 32l-8 3v-6zM12 12l8 3-4 4zM52 52l-8-3 4-4zM52 12l-3 8-4-4zM12 52l3-8 4 4z" stroke="${p}" fill="${p}22"/><circle cx="32" cy="32" r="18" stroke="${c}" stroke-dasharray="2 6"/>`,
};

export function drawEnemyExtra() { return false; }
export function drawShotExtra() { return false; }
export function drawHazard() { return false; }
