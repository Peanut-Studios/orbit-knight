// Saved settings and records (localStorage). Safe when storage is blocked.
const SET_KEY = 'orbit-knight.settings';
const REC_KEY = 'orbit-knight.records';
const BEST_KEY = 'orbit-knight.best'; // older saves kept only the best kills
const MUTE_KEY = 'orbit-knight.muted';

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const parse = (s) => { try { return JSON.parse(s) || {}; } catch { return {}; } };

export const settings = { music: 0.6, sfx: 0.8, shake: true, muted: false, ...parse(read(SET_KEY)) };
if (read(MUTE_KEY) != null) settings.muted = read(MUTE_KEY) === '1';
export function saveSettings() {
  write(SET_KEY, JSON.stringify(settings));
  write(MUTE_KEY, settings.muted ? '1' : '0');
}

export const records = { kills: 0, time: 0, fastWin: 0, wins: 0, runs: 0, combo: 0, level: 0, dmg: 0, ...parse(read(REC_KEY)) };
records.kills = Math.max(records.kills, Number(read(BEST_KEY)) || 0);

// Save a finished run. Returns which records it broke.
export function recordRun(g, run) {
  const fresh = {
    kills: g.kills > records.kills && g.kills > 0,
    time: g.elapsed > records.time,
    fastWin: g.won && (!records.fastWin || g.elapsed < records.fastWin),
    combo: run.maxCombo > records.combo,
    level: g.level > records.level,
    dmg: run.dmg > records.dmg,
  };
  records.runs += 1;
  if (g.won) records.wins += 1;
  if (fresh.kills) records.kills = g.kills;
  if (fresh.time) records.time = g.elapsed;
  if (fresh.fastWin) records.fastWin = g.elapsed;
  if (fresh.combo) records.combo = run.maxCombo;
  if (fresh.level) records.level = g.level;
  if (fresh.dmg) records.dmg = Math.round(run.dmg);
  write(REC_KEY, JSON.stringify(records));
  write(BEST_KEY, String(records.kills));
  return fresh;
}
