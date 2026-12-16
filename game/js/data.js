// All tuning numbers and content. Pure data, no logic.

export const ARENA = { w: 480, h: 270, pad: 10 };

export const RULES = {
  hearts: 5,
  maxHearts: 8,
  speed: 82, // knight move speed, units/s
  bodyR: 6,
  invuln: 1.1, // seconds after a hit
  blades: 2,
  bladeR: 6, // blade hit radius
  rTight: 17,
  rWide: 46,
  swing: 170, // how fast the orbit radius changes, units/s
  spinTight: 8.5, // rad/s
  spinWide: 4.2,
  dmg: 6, // damage at tight
  wideDmg: 2, // extra damage at full wide (x3)
  kbTight: 110, // knockback at tight
  kbWide: 40,
  hitCd: 0.22, // an enemy can be hit again after this
  pickup: 22, // shard magnet radius
  xpFirst: 5,
  xpGrow: 4, // each level needs this much more
  bossAt: 150, // seconds
  waveLen: 30,
};

// Enemy kinds. hp, speed, r = body radius, xp = shard value, dmg = hearts per touch.
export const ENEMIES = {
  drone: { name: 'Drone', hp: 22, speed: 34, r: 6, xp: 1, color: 'pink', from: 0 },
  dart: { name: 'Dart', hp: 10, speed: 72, r: 4, xp: 1, color: 'yellow', from: 18 },
  brute: { name: 'Brute', hp: 80, speed: 26, r: 9, xp: 3, color: 'orange', from: 40 },
  ram: { name: 'Ram', hp: 45, speed: 30, r: 7, xp: 2, color: 'red', from: 62, dash: 190 },
  spitter: { name: 'Spitter', hp: 32, speed: 40, r: 6, xp: 2, color: 'green', from: 85, keep: 90, fire: 2.6 },
  prism: { name: 'The Prism', hp: 550, speed: 18, r: 20, xp: 0, color: 'violet', boss: true },
};

// Spawn budget: enemies per second at a given time (before the boss).
export const spawnRate = (t) => 0.8 + t * 0.016;

export const UPGRADES = {
  blade: { name: 'Extra Blade', desc: 'One more blade in your orbit.', max: 5, icon: 'blade' },
  edge: { name: 'Hot Edge', desc: 'Blades deal +30% damage.', max: 5, icon: 'edge' },
  chain: { name: 'Long Chain', desc: 'Swing wide 9 units further.', max: 3, icon: 'chain' },
  spin: { name: 'Overclock', desc: 'Blades spin 18% faster.', max: 4, icon: 'spin' },
  boots: { name: 'Thrusters', desc: 'Move 14% faster.', max: 3, icon: 'boots' },
  magnet: { name: 'Lodestone', desc: 'Pull shards from 60% further.', max: 2, icon: 'magnet' },
  heart: { name: 'Core Patch', desc: '+1 max heart and heal 2.', max: 3, icon: 'heart' },
  guard: { name: 'Bulwark', desc: 'Tight orbit: blades 50% bigger and knock back 40% harder.', max: 2, icon: 'guard' },
};

// Neon palette for the canvas. The interface uses the matching :root variables.
export const NEON = {
  bg0: '#07030f', bg1: '#120726', grid: '#3a1466', grid2: '#5b1f8c',
  cyan: '#38f6ff', pink: '#ff3ea5', magenta: '#ff4bf0', violet: '#a35bff',
  yellow: '#ffe14a', orange: '#ff9a3c', red: '#ff3d5a', green: '#5bff9a', white: '#f4f0ff',
  sun0: '#ffe14a', sun1: '#ff3ea5',
};
