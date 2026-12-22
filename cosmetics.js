// Looks, emotes and the boombox. All tunes are generated here from seeds; nothing is sampled or quoted.

export const HATS = [
  { id: 'hardhat', name: 'Sarı baret', cost: 0 }, { id: 'none', name: 'Şapkasız', cost: 0 },
  { id: 'beanie', name: 'Yün bere', cost: 150 }, { id: 'fez', name: 'Püsküllü fes', cost: 250 },
  { id: 'chef', name: 'Aşçı külahı', cost: 300 }, { id: 'cowboy', name: 'Kovboy şapkası', cost: 400 },
  { id: 'crown', name: 'Vardiya tacı', cost: 1200 },
].map(h => ({ ...h, file: h.id === 'none' ? null : `hat_${h.id}.glb` }));

export const STACHES = [
  { id: 'none', name: 'Bıyıksız', cost: 0 }, { id: 'pencil', name: 'İnce bıyık', cost: 100 },
  { id: 'cemal', name: 'Cemal bıyığı', cost: 200 }, { id: 'handlebar', name: 'Pala bıyık', cost: 350 },
].map(s => ({ ...s, file: s.id === 'none' ? null : `stache_${s.id}.glb` }));

// `colors` are keyed by material names in the worker model.
const suit = (id, name, cost, s, accent, glove, boot) => ({ id, name, cost, colors: { suit: s, accent, glove, boot } });
export const SUITS = [
  suit('orange', 'Turuncu tulum', 0, '#c4581a', '#e8e0c8', '#e8e0c8', '#2a1c12'),
  suit('teal', 'Petrol yeşili', 0, '#2f6e68', '#d9a514', '#d9a514', '#1c2220'),
  suit('navy', 'Lacivert usta', 0, '#24406b', '#d9a514', '#d8d2b0', '#161616'),
  suit('olive', 'Haki nöbetçi', 0, '#6b6e3a', '#c06a1a', '#8a6a48', '#3a2a1a'),
  suit('white', 'Beyaz laborant', 200, '#e6e2d0', '#2f6e68', '#3a7f8f', '#4a524f'),
  suit('red', 'Domates kırmızısı', 250, '#b3200f', '#f4f0e6', '#2a2a2a', '#161616'),
  suit('mustard', 'Hardal sarısı', 250, '#c99512', '#1c2422', '#1c2422', '#5a3a1a'),
  suit('brown', 'Demli çay', 300, '#7a3a1d', '#e8c890', '#e8c890', '#2a1c12'),
  suit('black', 'Gece siyahı', 450, '#1f2426', '#7fe0a0', '#7fe0a0', '#0d0f10'),
  suit('gold', 'Emeklilik yaldızı', 1000, '#c9a45a', '#f4f0e6', '#f4f0e6', '#6b5237'),
];

export const EMOTES = [
  { id: 'wave', name: 'El salla', cost: 0, clip: 'wave', duration: 2 },
  { id: 'dance', name: 'Göbek havası', cost: 0, clip: 'dance', duration: 4, loop: true },
  { id: 'facepalm', name: 'Eyvah', cost: 0, clip: 'facepalm', duration: 2.5 },
  { id: 'thumbs', name: 'Eline sağlık', cost: 0, clip: 'thumbs', duration: 1.8 },
];

export const defaultLook = () => ({ hat: 'hardhat', stache: 'none', suit: 'orange' });
export function cleanLook(any) {
  const look = defaultLook();
  for (const [key, list] of [['hat', HATS], ['stache', STACHES], ['suit', SUITS]]) {
    let v;
    try { v = any?.[key]; } catch { v = undefined; }
    if (typeof v === 'string' && list.some(x => x.id === v)) look[key] = v;
  }
  return look;
}

// ---- Tunes ----------------------------------------------------------------
// A tune is a list of notes on a grid of equal steps: {step, len, inst, midi, vel}.
const seeded = seed => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

// Melody: chord tones on strong steps, small scale moves between; phrases go A A' B A.
function melody(rnd, { scale, root, chords, stepsPerBar, strong, rhythms, inst, vel, low, high }) {
  const notes = [], ladder = [];
  for (let o = -1; o < 4; o++) for (const d of scale) { const m = root + 12 * o + d; if (m >= low && m <= high) ladder.push(m); }
  const phrase = (from, bars) => {
    const out = [];
    let pos = Math.floor(ladder.length / 2);
    for (let b = 0; b < bars; b++) {
      const chord = chords[(from + b) % chords.length], rhythm = rhythms[Math.floor(rnd() * rhythms.length)];
      let step = 0;
      for (const len of rhythm) {
        const rest = len < 0, L = Math.abs(len);
        if (!rest) {
          pos += [-2, -1, -1, 1, 1, 2, 3, -3][Math.floor(rnd() * 8)];
          if (pos < 0) pos = 1; if (pos >= ladder.length) pos = ladder.length - 2;
          if (strong.includes(step)) { // snap to the nearest chord tone
            for (let k = 0; k < ladder.length; k++) { const hit = [pos + k, pos - k].find(j => chord.some(c => (ladder[j] - c) % 12 === 0)); if (hit !== undefined) { pos = hit; break; } }
          }
          out.push({ step: b * stepsPerBar + step, len: L, inst, midi: ladder[pos], vel });
        }
        step += L;
      }
    }
    return out;
  };
  const a = phrase(0, 4), b = phrase(0, 4);
  const vary = list => list.map(n => (n.step >= 3 * stepsPerBar && rnd() < .5 ? { ...n, midi: ladder[Math.max(0, ladder.indexOf(n.midi) - 1)] } : n));
  return bar => { const p = [a, vary(a), b, a][Math.floor(bar / 4) % 4]; const within = bar % 4; return p.filter(n => Math.floor(n.step / stepsPerBar) === within).map(n => ({ ...n, step: n.step % stepsPerBar })); };
}

function build({ name, seed, stepSec, stepsPerBar, bars, beats, scale, root, chords, strong, rhythms, lead, bass, comp, drums, intro = 0, swing = 0 }) {
  const rnd = seeded(seed), tune = melody(rnd, { scale, root, chords, stepsPerBar, strong, rhythms, inst: lead.inst, vel: lead.vel, low: lead.low, high: lead.high });
  const notes = [];
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % chords.length], at = bar * stepsPerBar;
    const add = (step, len, inst, midi, vel) => notes.push({ step: at + step, len, inst, midi, vel });
    for (const [step, len, deg] of bass) add(step, len, 'bass', chord[0] - 12 + (deg === 1 ? 7 : deg === 2 ? 12 : 0), .5);
    for (const [step, len] of comp.hits) for (const m of chord) add(step, len, comp.inst, m + 12, comp.vel);
    for (const [kind, steps, vel] of drums) for (const step of steps) add(step, 1, kind, 0, vel * (rnd() * .2 + .9));
    if (bar % 8 === 7) for (let i = 0; i < 3; i++) add(stepsPerBar - 3 + i, 1, 'tom', 50 - i * 4, .4); // fill
    if (bar >= intro) for (const n of tune(bar)) add(n.step, n.len, n.inst, n.midi, n.vel);
  }
  notes.sort((x, y) => x.step - y.step);
  const length = bars * stepsPerBar * stepSec;
  for (const n of notes) { n.time = n.step * stepSec + (n.step % 2 ? swing * stepSec : 0); n.dur = n.len * stepSec; }
  return { name, bpm: Math.round(60 / (stepSec * stepsPerBar / beats.length)), stepSec, stepsPerBar, bars, beats, length, notes };
}

export const TRACKS = [
  build({ // 9/8 groove counted 2+2+2+3, hijaz-like colour over A
    name: 'Bozkırda Nöbet', seed: 1986, stepSec: .19, stepsPerBar: 9, bars: 24, beats: [0, 2, 4, 6], intro: 2,
    scale: [0, 1, 4, 5, 7, 8, 10], root: 69, strong: [0, 4, 6],
    chords: [[57, 61, 64], [57, 61, 64], [58, 62, 65], [57, 61, 64], [62, 65, 69], [62, 65, 69], [58, 62, 65], [57, 61, 64]],
    rhythms: [[2, 2, 2, 3], [1, 1, 2, 2, 3], [4, 2, 3], [2, 1, 1, 2, 1, 1, 1], [-2, 2, 2, 3], [6, 3]],
    lead: { inst: 'reed', vel: .2, low: 64, high: 82 },
    bass: [[0, 2, 0], [2, 1, 2], [4, 2, 0], [6, 2, 1], [8, 1, 0]], comp: { inst: 'organ', vel: .045, hits: [[2, 1], [4, 1], [7, 2]] },
    drums: [['kick', [0, 4, 6], .7], ['snare', [2, 6], .4], ['hat', [0, 1, 2, 3, 4, 5, 6, 7, 8], .12], ['tom', [8], .25]],
  }),
  build({ // fast synth pop in C
    name: 'Turbo Trafo', seed: 4711, stepSec: 60 / 132 / 4, stepsPerBar: 16, bars: 20, beats: [0, 4, 8, 12], intro: 2,
    scale: [0, 2, 4, 7, 9], root: 72, strong: [0, 8],
    chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
    rhythms: [[2, 2, 2, 2, 4, 4], [3, 3, 2, 3, 3, 2], [4, 2, 2, -2, 2, 4], [2, 1, 1, 4, 8], [-4, 2, 2, 2, 2, 4]],
    lead: { inst: 'pulse', vel: .13, low: 67, high: 88 },
    bass: [0, 2, 4, 6, 8, 10, 12, 14].map(s => [s, 1, s % 4 ? 2 : 0]), comp: { inst: 'stab', vel: .035, hits: [[0, 2], [3, 2], [6, 2], [11, 2]] },
    drums: [['kick', [0, 4, 8, 12], .75], ['clap', [4, 12], .32], ['hat', [2, 6, 10, 14], .18]],
  }),
  build({ // slow garden waltz in F
    name: 'Çay Bahçesinde Ağır Ağır', seed: 273, stepSec: 60 / 84 / 2, stepsPerBar: 6, bars: 24, beats: [0, 2, 4],
    scale: [0, 2, 4, 5, 7, 9, 11], root: 65, strong: [0],
    chords: [[53, 57, 60], [50, 53, 57], [55, 58, 62], [48, 52, 55], [53, 57, 60], [58, 62, 65], [48, 52, 55], [53, 57, 60]],
    rhythms: [[4, 2], [2, 2, 2], [6], [3, 1, 2], [2, 4]],
    lead: { inst: 'flute', vel: .2, low: 65, high: 84 },
    bass: [[0, 2, 0]], comp: { inst: 'pluck', vel: .06, hits: [[2, 1], [4, 1]] },
    drums: [['kick', [0], .3], ['brush', [2, 4], .14]],
  }),
  build({ // swung drum machine jam in E minor
    name: 'Sigorta Kutusu', seed: 909, stepSec: 60 / 104 / 4, stepsPerBar: 16, bars: 16, beats: [0, 4, 8, 12], swing: .28,
    scale: [0, 3, 5, 7, 10], root: 64, strong: [0],
    chords: [[52, 55, 59], [52, 55, 59], [57, 60, 64], [59, 62, 66]],
    rhythms: [[-2, 1, 1, -4, 2, -6], [3, -5, 1, 1, -6], [-8, 2, 2, -4], [1, -3, 1, -3, 4, -4]],
    lead: { inst: 'pluck', vel: .2, low: 64, high: 83 },
    bass: [[0, 2, 0], [3, 1, 2], [6, 2, 0], [10, 1, 1], [11, 2, 2], [14, 2, 0]], comp: { inst: 'stab', vel: .04, hits: [[7, 2]] },
    drums: [['kick', [0, 3, 8, 10], .75], ['snare', [4, 12], .45], ['clap', [12], .25], ['hat', [0, 2, 4, 6, 8, 10, 12, 13, 14], .13], ['cowbell', [2, 7, 11], .1], ['tom', [15], .25]],
  }),
];

// inst: waveform, attack, release, filter cutoff
const VOICES = {
  bass: ['triangle', .008, .06, 900], reed: ['sawtooth', .025, .08, 2200], organ: ['square', .02, .05, 1400],
  pulse: ['square', .006, .05, 3200], stab: ['sawtooth', .004, .08, 1800], flute: ['triangle', .06, .15, 2600], pluck: ['sawtooth', .003, .12, 1600],
};
const AHEAD = .3, AHEAD_HIDDEN = 1.6, TICK = 60;
const freq = m => 440 * 2 ** ((m - 69) / 12);

export class Boombox {
  constructor(ac) {
    this.ac = ac; this.tracks = TRACKS; this.playing = -1; this.index = 0; this.timer = null; this.bus = null;
    this.node = ac.createGain(); this.node.gain.value = .7;
    const rnd = seeded(77), buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * .5), ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    this.noise = buf;
  }
  play(i = this.index) {
    const n = this.tracks.length;
    i = Number.isFinite(i) ? ((Math.floor(i) % n) + n) % n : 0;
    this.stop();
    this.index = this.playing = i;
    const ac = this.ac;
    // One compressor per play keeps the sum of voices out of clipping.
    this.bus = ac.createGain(); this.bus.gain.value = .55;
    this.comp = ac.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 6; this.comp.attack.value = .004; this.comp.release.value = .18;
    this.bus.connect(this.comp).connect(this.node);
    this.filters = {};
    for (const [k, v] of Object.entries(VOICES)) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = v[3]; f.connect(this.bus); this.filters[k] = f; }
    for (const [k, type, hz] of [['hat', 'highpass', 7000], ['snare', 'bandpass', 1900], ['clap', 'bandpass', 1200], ['brush', 'bandpass', 4200]]) { const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.connect(this.bus); this.filters[k] = f; }
    this.start = ac.currentTime + .08; this.cursor = 0; this.loop = 0;
    this.schedule(ac.currentTime + AHEAD);
    // An offline context has no running clock: the caller schedules it with schedule(seconds).
    if (typeof ac.startRendering !== 'function') this.timer = setInterval(() => this.schedule(ac.currentTime + (globalThis.document?.hidden ? AHEAD_HIDDEN : AHEAD)), TICK);
    return i;
  }
  // Queue every note that starts before `until` (context time).
  schedule(until) {
    if (this.playing < 0) return 0;
    const t = this.tracks[this.playing], now = this.ac.currentTime;
    let count = 0;
    // After a long stall skip what is already past instead of playing it all at once.
    if (now - (this.start + this.loop * t.length) > t.length) { this.loop = Math.floor((now - this.start) / t.length); this.cursor = 0; }
    for (;;) {
      const n = t.notes[this.cursor], at = this.start + this.loop * t.length + n.time;
      if (at >= until) return count;
      if (at >= now - .02) { this.voice(n, at); count++; }
      if (++this.cursor >= t.notes.length) { this.cursor = 0; this.loop++; }
    }
  }
  voice(n, at) {
    const ac = this.ac, g = ac.createGain();
    let src, end;
    const env = (peak, attack, hold, release) => {
      g.gain.setValueAtTime(.0001, at);
      g.gain.linearRampToValueAtTime(peak, at + attack);
      g.gain.setValueAtTime(peak, at + Math.max(attack, hold));
      end = at + Math.max(attack, hold) + release;
      g.gain.exponentialRampToValueAtTime(.0001, end);
    };
    const hit = (peak, len) => { g.gain.setValueAtTime(peak, at); end = at + len; g.gain.exponentialRampToValueAtTime(.0001, end); };
    if (VOICES[n.inst]) {
      const [type, a, r] = VOICES[n.inst];
      src = ac.createOscillator(); src.type = type; src.frequency.setValueAtTime(freq(n.midi), at);
      env(n.vel, a, n.inst === 'pluck' || n.inst === 'stab' ? a : n.dur * .85, n.inst === 'pluck' ? Math.max(r, n.dur * .7) : r);
      src.connect(g).connect(this.filters[n.inst]);
    } else if (n.inst === 'kick' || n.inst === 'tom' || n.inst === 'cowbell') {
      src = ac.createOscillator(); src.type = n.inst === 'cowbell' ? 'square' : 'sine';
      const f = n.inst === 'kick' ? 140 : n.inst === 'tom' ? freq(n.midi || 45) * 1.5 : 560;
      src.frequency.setValueAtTime(f, at);
      if (n.inst !== 'cowbell') src.frequency.exponentialRampToValueAtTime(f * (n.inst === 'kick' ? .32 : .6), at + .11);
      hit(n.vel, n.inst === 'cowbell' ? .09 : .22);
      src.connect(g).connect(this.bus);
    } else {
      src = ac.createBufferSource(); src.buffer = this.noise;
      hit(n.vel, n.inst === 'hat' ? .045 : n.inst === 'brush' ? .2 : .15);
      src.connect(g).connect(this.filters[n.inst]);
    }
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start(at); src.stop(end + .02);
  }
  stop() {
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null; }
    this.playing = -1;
    const bus = this.bus, comp = this.comp;
    this.bus = null;
    if (!bus) return;
    const t = this.ac.currentTime;
    bus.gain.setValueAtTime(bus.gain.value, t); bus.gain.linearRampToValueAtTime(0, t + .05);
    if (typeof this.ac.startRendering !== 'function') setTimeout(() => { bus.disconnect(); comp.disconnect(); }, 150);
  }
  next() { return this.play(this.playing < 0 ? this.index : this.playing + 1); }
  // 0..1 pulse that peaks on each beat of the playing tune.
  beat() {
    if (this.playing < 0) return 0;
    const t = this.tracks[this.playing], el = this.ac.currentTime - this.start;
    if (!(el >= 0)) return 0;
    const bar = t.stepsPerBar * t.stepSec, into = el % bar;
    let since = into;
    for (const b of t.beats) { const d = into - b * t.stepSec; if (d >= 0 && d < since) since = d; }
    return Math.max(0, Math.min(1, Math.exp(-since * 9)));
  }
}
