// Synth sound effects made with WebAudio, no files. Starts on the first click.
let ac = null;
let master = null;
let muted = false;
const lastAt = {};

export function initAudio() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = muted ? 0 : 0.35;
  const comp = ac.createDynamicsCompressor();
  master.connect(comp).connect(ac.destination);
}

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.35; }
export const isMuted = () => muted;

function tone({ type = 'square', f0 = 440, f1 = f0, dur = 0.1, vol = 0.3, at = 0, attack = 0.005 }) {
  if (!ac || muted) return;
  const t = ac.currentTime + at;
  const o = ac.createOscillator(); const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise({ dur = 0.2, vol = 0.3, f = 1200 }) {
  if (!ac || muted) return;
  const t = ac.currentTime;
  const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ac.createBufferSource(); src.buffer = buf;
  const flt = ac.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = f;
  const g = ac.createGain(); g.gain.value = vol;
  src.connect(flt).connect(g).connect(master);
  src.start(t);
}

// rate limit so swarms don't turn into noise
function limited(key, gap) {
  const now = performance.now();
  if (lastAt[key] && now - lastAt[key] < gap) return false;
  lastAt[key] = now; return true;
}

export function playEvents(events) {
  for (const e of events) {
    if (e.type === 'hit' && limited('hit', 45)) tone({ type: 'square', f0: e.wide ? 520 : 880, f1: e.wide ? 260 : 660, dur: 0.06, vol: e.wide ? 0.16 : 0.08 });
    else if (e.type === 'kill' && limited('kill', 50)) { tone({ type: 'sawtooth', f0: 300, f1: 60, dur: 0.16, vol: 0.14 }); if (e.boss) noise({ dur: 1.2, vol: 0.5, f: 900 }); }
    else if (e.type === 'block' && limited('block', 60)) tone({ type: 'triangle', f0: 1600, f1: 1200, dur: 0.08, vol: 0.18 });
    else if (e.type === 'shard' && limited('shard', 40)) tone({ type: 'sine', f0: 1320, f1: 1760, dur: 0.05, vol: 0.08 });
    else if (e.type === 'hurt') { tone({ type: 'sawtooth', f0: 220, f1: 50, dur: 0.35, vol: 0.35 }); noise({ dur: 0.25, vol: 0.25, f: 600 }); }
    else if (e.type === 'level') [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.12, vol: 0.12, at: i * 0.06 }));
    else if (e.type === 'aim' && limited('aim', 200)) tone({ type: 'sawtooth', f0: 120, f1: 240, dur: 0.5, vol: 0.06, attack: 0.1 });
    else if (e.type === 'shot' && limited('shot', 90)) tone({ type: 'sine', f0: 600, f1: 300, dur: 0.1, vol: 0.06 });
    else if (e.type === 'ring') tone({ type: 'sawtooth', f0: 90, f1: 180, dur: 0.4, vol: 0.18 });
    else if (e.type === 'boss' || e.type === 'enrage') { tone({ type: 'sawtooth', f0: 55, f1: 110, dur: 1.4, vol: 0.3, attack: 0.3 }); tone({ type: 'square', f0: 82, f1: 164, dur: 1.4, vol: 0.12, attack: 0.3 }); }
    else if (e.type === 'wave') tone({ type: 'triangle', f0: 440, f1: 880, dur: 0.3, vol: 0.12 });
    else if (e.type === 'upgrade') tone({ type: 'triangle', f0: 660, f1: 1320, dur: 0.18, vol: 0.14 });
    else if (e.type === 'win') [392, 523, 659, 784, 1047, 1319].forEach((f, i) => tone({ type: 'square', f0: f, dur: 0.22, vol: 0.12, at: i * 0.1 }));
    else if (e.type === 'over') [392, 330, 262, 196].forEach((f, i) => tone({ type: 'sawtooth', f0: f, dur: 0.3, vol: 0.12, at: i * 0.15 }));
  }
}
