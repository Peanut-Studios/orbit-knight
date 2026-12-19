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
  accel: 18, // how fast the knight reaches its wanted velocity (momentum)
  tetherShort: 0, // longest tether = reach (rWide) minus this
  reelOut: 9, // how fast a fast blade's tether pays out (1/s)
  reelIn: 3, // how fast a slowing blade reels back in
  idleSpin: 7, // rad/s at the tight radius: the blades circle on their own (the guard)
  drive: 420, // how hard the idle drive pushes slow blades, units/s^2
  whip: 3, // how strongly the knight's turns and stops fling the blades
  flailDrag: 0.6, // how fast extra swing speed bleeds off
  slowSpeed: 110, // blade speed (units/s) that counts as a slow guard (t = 0)
  fastSpeed: 220, // blade speed that counts as a full swing (t = 1)
  spinTight: 8.5, // rad/s
  spinWide: 4.2,
  dmg: 11, // damage at tight
  wideDmg: 2.5, // extra damage for a blade at full swing (x3.5)
  kbTight: 110, // knockback at tight
  kbWide: 40,
  hitCd: 0.22, // an enemy can be hit again after this
  pickup: 28, // shard magnet radius
  xpFirst: 4,
  xpGrow: 5, // each level needs this much more
  bossAt: 150, // seconds
  waveLen: 30,
  maxEnemies: 110,
  hpGrow: 80, // enemy hp x(1 + t / hpGrow)
  shieldArc: 1.0, // warden: blades within this angle of its face are deflected (radians)
  elite: { hp: 4, r: 1.4, speed: 1.08, xp: 4, chance: 0.025, from: 40 },
};

// Enemy kinds. hp, speed, r = body radius, xp = shard value, drop = chance to drop it,
// w = trickle weight (0 = only from formations), from = first second it can trickle in.
// Every kind faces its target or its movement (e.face).
export const ENEMIES = {
  drone: { name: 'Drone', hp: 22, speed: 34, r: 6, xp: 1, color: 'pink', from: 0, w: 5 },
  dart: { name: 'Dart', hp: 10, speed: 62, r: 4, xp: 1, color: 'yellow', from: 18, w: 3 },
  mote: { name: 'Mote', hp: 6, speed: 60, r: 3, xp: 1, drop: 0.5, color: 'lime', from: 8, w: 1.1, pack: 4 },
  splitter: { name: 'Splitter', hp: 40, speed: 30, r: 8, xp: 2, color: 'teal', from: 34, w: 1.3, splits: 3 },
  splitling: { name: 'Splitling', hp: 10, speed: 56, r: 4, xp: 1, drop: 0.5, color: 'teal', from: 999, w: 0 },
  brute: { name: 'Brute', hp: 80, speed: 26, r: 9, xp: 3, color: 'orange', from: 40, w: 1.3, heavy: 0.6 },
  warden: { name: 'Warden', hp: 55, speed: 30, r: 8, xp: 3, color: 'ice', from: 58, w: 1.2, turn: 2.2, heavy: 0.8 },
  ram: { name: 'Ram', hp: 45, speed: 30, r: 7, xp: 2, color: 'red', from: 62, w: 1.3, dash: 190 },
  bomber: { name: 'Bomber', hp: 24, speed: 40, r: 6, xp: 2, color: 'coral', from: 70, w: 1.2, fuse: 0.95, blast: 30, near: 30 },
  spitter: { name: 'Spitter', hp: 32, speed: 40, r: 6, xp: 2, color: 'green', from: 85, w: 1.2, keep: 90, fire: 2.6 },
  sniper: { name: 'Sniper', hp: 28, speed: 36, r: 6, xp: 3, color: 'azure', from: 96, w: 0.9, keep: 150, aim: 1.05, track: 0.62, cool: 3.4 },
  prism: { name: 'The Prism', hp: 6500, speed: 22, r: 20, xp: 0, color: 'violet', boss: true },
};

// Trickle spawn budget: enemies per second at a given time (before the boss).
export const spawnRate = (t) => 0.5 + t * 0.006 + t * t * 0.00008;

// The wave director: authored pattern events layered over the trickle.
// do: ring (n around the knight, closing in), line (a sweep across from a side),
// pack (a tight group from one edge point), elite (one glowing elite), breather (trickle pauses).
export const TIMELINE = [
  { t: 7, do: 'pack', kind: 'mote', n: 5 },
  { t: 14, do: 'ring', kind: 'drone', n: 6, r: 150 },
  { t: 22, do: 'line', kind: 'dart', n: 6, side: 'left' },
  { t: 27, do: 'breather', dur: 3 },
  { t: 32, do: 'pack', kind: 'mote', n: 10 },
  { t: 37, do: 'ring', kind: 'splitter', n: 4, r: 160 },
  { t: 44, do: 'ring', kind: 'drone', n: 8, r: 150 },
  { t: 48, do: 'elite', kind: 'brute' },
  { t: 53, do: 'line', kind: 'dart', n: 6, side: 'right' },
  { t: 57, do: 'breather', dur: 3 },
  { t: 61, do: 'ring', kind: 'warden', n: 4, r: 160 },
  { t: 66, do: 'pack', kind: 'mote', n: 12 },
  { t: 71, do: 'pack', kind: 'bomber', n: 3 },
  { t: 76, do: 'line', kind: 'drone', n: 9, side: 'top' },
  { t: 81, do: 'elite', kind: 'ram' },
  { t: 87, do: 'breather', dur: 3 },
  { t: 91, do: 'ring', kind: 'dart', n: 12, r: 160 },
  { t: 97, do: 'pack', kind: 'splitter', n: 3 },
  { t: 102, do: 'line', kind: 'brute', n: 5, side: 'bottom' },
  { t: 107, do: 'elite', kind: 'warden' },
  { t: 111, do: 'pack', kind: 'mote', n: 16 },
  { t: 117, do: 'breather', dur: 3 },
  { t: 121, do: 'ring', kind: 'drone', n: 14, r: 150 },
  { t: 126, do: 'elite', kind: 'bomber' },
  { t: 130, do: 'line', kind: 'dart', n: 8, side: 'left' },
  { t: 131, do: 'line', kind: 'dart', n: 8, side: 'right' },
  { t: 136, do: 'pack', kind: 'sniper', n: 2 },
  { t: 139, do: 'ring', kind: 'warden', n: 5, r: 160 },
  { t: 144, do: 'breather', dur: 6 },
];

// The Prism: three phases by hp, each a cycle of attacks.
export const BOSS = {
  phases: [1, 0.66, 0.33], // phase n starts below this hp fraction
  gap: [1.6, 1.3, 1.0], // seconds between attacks
  cycle: [
    ['ring', 'spokes', 'fan', 'summon', 'ring', 'spokes'],
    ['spokes', 'fan', 'ring', 'summon', 'spokes', 'shatter'],
    ['spokes', 'shatter', 'ring', 'fan', 'summon', 'spokes', 'ring'],
  ],
  spokes: [{ n: 3, spin: 0.6 }, { n: 4, spin: 0.72 }, { n: 5, spin: 0.85 }],
  ringN: [16, 20, 24],
  ringLayers: [1, 2, 2],
  ringSpeed: 120, // second ring layer (phase 3) is a bit faster
  fanSpeed: 190,
  // what it calls in with 'summon', per phase
  summon: [['drone', 'drone', 'drone', 'dart', 'dart'], ['mote', 'mote', 'mote', 'mote', 'mote', 'splitter', 'dart', 'dart'], ['bomber', 'bomber', 'warden', 'dart', 'dart', 'mote', 'mote', 'mote']],
  trickle: [0.9, 1.2, 1.5], // enemies per second from the edges during the fight, per phase
  trickleKinds: ['drone', 'dart', 'mote', 'dart', 'splitter'],
  shield: 1.4, // invulnerable seconds when a new phase starts
  laserWarn: 1.0,
  laserFire: 2.0,
};

export const RARITY = {
  common: { w: 10, label: 'COMMON' },
  rare: { w: 5.5, label: 'RARE' },
  epic: { w: 2.6, label: 'EPIC' },
  evo: { w: 0, label: 'EVOLUTION' }, // offered when its two parts are maxed
};

// Upgrades. evo: [a, b] = an evolution, offered once both a and b are maxed.
export const UPGRADES = {
  blade: { name: 'Extra Blade', desc: 'One more blade in your orbit.', max: 5, icon: 'blade', rarity: 'rare' },
  edge: { name: 'Hot Edge', desc: 'Blades deal +30% damage.', max: 5, icon: 'edge', rarity: 'common' },
  chain: { name: 'Long Chain', desc: 'Longer tethers: blades reach 9 units further.', max: 3, icon: 'chain', rarity: 'common' },
  spin: { name: 'Overclock', desc: 'Blades circle 18% faster on their own.', max: 4, icon: 'spin', rarity: 'common' },
  boots: { name: 'Thrusters', desc: 'Move 14% faster.', max: 3, icon: 'boots', rarity: 'common' },
  magnet: { name: 'Lodestone', desc: 'Pull shards from 60% further.', max: 2, icon: 'magnet', rarity: 'common' },
  heart: { name: 'Core Patch', desc: '+1 max heart and heal 2.', max: 3, icon: 'heart', rarity: 'common' },
  guard: { name: 'Bulwark', desc: 'Slow blades are 50% bigger and knock back 40% harder.', max: 2, icon: 'guard', rarity: 'common' },
  weave: { name: 'Tight Weave', desc: 'Slow blade hits deal +35% damage.', max: 3, icon: 'weave', rarity: 'common' },
  lens: { name: 'Prism Lens', desc: 'Shards are worth 25% more.', max: 2, icon: 'lens', rarity: 'common' },
  static: { name: 'Static Hull', desc: 'When hit, zap everything near you and stay safe a bit longer.', max: 2, icon: 'static', rarity: 'common' },
  ember: { name: 'Ember Trail', desc: 'Wide blades leave burning trails that scorch enemies.', max: 2, icon: 'ember', rarity: 'rare' },
  arc: { name: 'Arc Lash', desc: 'Wide hits chain lightning to nearby enemies.', max: 2, icon: 'arc', rarity: 'rare' },
  mirror: { name: 'Mirror Guard', desc: 'Tight orbit reflects shots back as homing bolts.', max: 2, icon: 'mirror', rarity: 'rare' },
  crit: { name: 'Apex Strike', desc: 'Hits at full swing can crit for 2.5x damage.', max: 2, icon: 'crit', rarity: 'rare' },
  streak: { name: 'Bloodline', desc: 'Kill streaks heal: every 24 kills without a hit heals 1 (16 at level 2).', max: 2, icon: 'streak', rarity: 'rare' },
  boomer: { name: 'Boomerang', desc: 'The end of a big swing: a blade flies out at the nearest enemy and comes back.', max: 2, icon: 'boomer', rarity: 'epic' },
  nova: { name: 'Pulse Nova', desc: 'The end of a big swing: a shockwave hurts and hurls everything in reach.', max: 2, icon: 'nova', rarity: 'epic' },
  aegis: { name: 'Aegis', desc: 'A shield that eats one hit, then recharges (22 s, 14 s at level 2).', max: 2, icon: 'aegis', rarity: 'epic' },
  // evolutions
  supernova: { name: 'Supernova', desc: 'EVOLUTION: Pulse Nova recharges twice as fast and leaves a ring of fire.', max: 1, icon: 'supernova', rarity: 'evo', evo: ['nova', 'ember'] },
  tempest: { name: 'Tempest Halo', desc: 'EVOLUTION: every crit chains, arcs jump 3 more times at full damage.', max: 1, icon: 'tempest', rarity: 'evo', evo: ['arc', 'crit'] },
  prismatic: { name: 'Prismatic Mirror', desc: 'EVOLUTION: reflected shots split in three and tight blades cut through lasers.', max: 1, icon: 'prismatic', rarity: 'evo', evo: ['mirror', 'guard'] },
  twinmoon: { name: 'Twin Moons', desc: 'EVOLUTION: two huge boomerangs fly at once, with a short recharge.', max: 1, icon: 'twinmoon', rarity: 'evo', evo: ['boomer', 'chain'] },
  phoenix: { name: 'Phoenix Core', desc: 'EVOLUTION: once per run, rise again with 3 hearts instead of falling.', max: 1, icon: 'phoenix', rarity: 'evo', evo: ['aegis', 'heart'] },
  sunwheel: { name: 'Sunwheel', desc: 'EVOLUTION: +2 blades, and they circle 60% faster on their own.', max: 1, icon: 'sunwheel', rarity: 'evo', evo: ['blade', 'spin'] },
};

// Neon palette for the canvas. The interface uses the matching :root variables.
export const NEON = {
  bg0: '#07030f', bg1: '#120726', grid: '#3a1466', grid2: '#5b1f8c',
  cyan: '#38f6ff', pink: '#ff3ea5', magenta: '#ff4bf0', violet: '#a35bff',
  yellow: '#ffe14a', orange: '#ff9a3c', red: '#ff3d5a', green: '#5bff9a', white: '#f4f0ff',
  lime: '#c8ff3c', teal: '#2affd0', ice: '#9fdcff', coral: '#ff6e4a', azure: '#4a7dff', gold: '#ffd23a',
  sun0: '#ffe14a', sun1: '#ff3ea5',
};
