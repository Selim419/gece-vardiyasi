// Looks and boombox checks with a recording stand-in for Web Audio. Run: node tests/cosmetics.mjs
import assert from 'node:assert/strict';
import { HATS, STACHES, SUITS, EMOTES, defaultLook, cleanLook, Boombox, TRACKS } from '../cosmetics.js';

for (const [list, min] of [[HATS, 6], [STACHES, 4], [SUITS, 8], [EMOTES, 4]]) {
  assert(list.length >= min); assert.equal(new Set(list.map(x => x.id)).size, list.length);
  for (const x of list) assert(x.name && Number.isFinite(x.cost) && x.cost >= 0);
}
for (const id of ['hardhat', 'fez', 'chef', 'cowboy', 'beanie', 'crown']) assert(HATS.some(h => h.id === id));
for (const id of ['cemal', 'handlebar', 'pencil', 'none']) assert(STACHES.some(h => h.id === id));
assert.deepEqual(EMOTES.map(e => e.clip), ['wave', 'dance', 'facepalm', 'thumbs']);
for (const s of SUITS) for (const c of Object.values(s.colors)) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  assert(!(b > g + 25 && r > g + 25), 'purple in ' + s.id);
}
for (const junk of [undefined, null, 5, 'x', [], {}, { hat: '__proto__', stache: {}, suit: 9 }, { get hat() { throw 1; } }]) assert.deepEqual(cleanLook(junk), defaultLook());
assert.deepEqual(cleanLook({ hat: 'fez', stache: 'cemal', suit: 'red', extra: 1 }), { hat: 'fez', stache: 'cemal', suit: 'red' });

// Fake audio graph: every scheduled value is validated, every source is recorded.
const log = [];
const check = (v, t) => { assert(Number.isFinite(v), 'bad value ' + v); if (t !== undefined) assert(Number.isFinite(t) && t >= 0, 'bad time ' + t); };
class Param { constructor() { this._v = 1; } set value(v) { check(v); this._v = v; } get value() { return this._v; }
  setValueAtTime(v, t) { check(v, t); } linearRampToValueAtTime(v, t) { check(v, t); } exponentialRampToValueAtTime(v, t) { check(v, t); assert(v > 0, 'exponential ramp to zero'); } }
class Node_ { constructor() { this.gain = new Param(); this.frequency = new Param(); this.threshold = new Param(); this.ratio = new Param(); this.attack = new Param(); this.release = new Param(); }
  connect(n) { assert(n, 'connect to nothing'); return n; } disconnect() { }
  start(t) { check(t, t); this.t0 = t; log.push(this); } stop(t) { check(t, t); assert(t > this.t0, 'stop before start'); this.t1 = t; } }
class FakeAC { constructor() { this.currentTime = 0; this.sampleRate = 8000; }
  createGain() { return new Node_(); } createOscillator() { return new Node_(); } createBiquadFilter() { return new Node_(); } createDynamicsCompressor() { return new Node_(); } createBufferSource() { return new Node_(); }
  createBuffer(c, n) { const d = new Float32Array(n); return { getChannelData: () => d }; } }

assert.equal(TRACKS.length, 4); assert.equal(new Set(TRACKS.map(t => t.name)).size, 4);
assert.equal(new Set(TRACKS.map(t => t.stepsPerBar + '/' + t.bpm)).size, 4, 'tunes share a feel');
const prints = TRACKS.map(t => JSON.stringify(t.notes.map(n => [n.step, n.inst, n.midi])));
assert.equal(new Set(prints).size, 4);
for (const [i, t] of TRACKS.entries()) {
  assert(t.length >= 30, t.name + ' repeats too soon');
  for (const n of t.notes) { assert(n.time >= 0 && n.time < t.length && n.dur > 0 && n.vel > 0 && n.vel <= 1); if (n.midi) assert(n.midi >= 30 && n.midi <= 96, 'midi ' + n.midi); }
  for (let bar = 0; bar < t.bars; bar++) assert(t.notes.some(n => n.step >= bar * t.stepsPerBar && n.step < (bar + 1) * t.stepsPerBar), 'silent bar');
  const inst = new Set(t.notes.map(n => n.inst));
  assert(inst.has('bass') && inst.has('kick') && [...inst].some(k => ['reed', 'pulse', 'flute', 'pluck'].includes(k)));
  // Second half of the melody differs from the first somewhere.
  assert(new Set(Array.from({ length: t.bars }, (_, b) => JSON.stringify(t.notes.filter(n => Math.floor(n.step / t.stepsPerBar) === b && n.inst === ({ 0: 'reed', 1: 'pulse', 2: 'flute', 3: 'pluck' })[i]).map(n => [n.step % t.stepsPerBar, n.midi])))).size >= 5, t.name + ' melody too repetitive');
  // Run the real scheduler at 60 ms ticks for two loops, with jitter and one long stall.
  log.length = 0;
  const ac = new FakeAC(), box = new Boombox(ac);
  box.play(i); clearInterval(box.timer);
  const starts = () => log.map(n => n.t0);
  let peakBeat = 0, late = 0;
  while (ac.currentTime < t.length * 2) {
    ac.currentTime += .06 + Math.random() * .1;
    const before = log.length;
    box.schedule(ac.currentTime + .3);
    for (const n of log.slice(before)) if (n.t0 < ac.currentTime - .021) late++;
    const b = box.beat(); assert(b >= 0 && b <= 1); peakBeat = Math.max(peakBeat, b);
  }
  assert.equal(late, 0); assert(peakBeat > .5, 'beat never pulses');
  const got = starts(), want = t.notes.length * 2;
  assert(got.length >= want - 2 && got.length <= want + 40, `${t.name}: ${got.length} notes, expected about ${want}`);
  for (let k = 1; k < got.length; k++) assert(got[k] >= got[k - 1] - 1e-6, 'out of order');
  for (let k = 1; k < got.length; k++) assert(got[k] - got[k - 1] < 1, 'gap in ' + t.name);
  const before = log.length; ac.currentTime += 200; box.schedule(ac.currentTime + .3);
  assert(log.length - before < 40, 'burst after stall');
  // Most sources alive at once (CPU budget).
  const edges = log.flatMap(n => [[n.t0, 1], [n.t1, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let alive = 0, most = 0; for (const [, d] of edges) most = Math.max(most, alive += d);
  assert(most <= 16, 'too many voices ' + most);
  console.log(`${i} ${t.name}: ${t.length.toFixed(1)} s, ${t.notes.length} notes, ${t.stepsPerBar} steps/bar, ${t.bpm} bpm, max ${most} voices`);
  box.stop(); assert.equal(box.playing, -1); assert.equal(box.beat(), 0); assert.equal(box.schedule(1e9), 0);
}
const box = new Boombox(new FakeAC());
assert.equal(box.next(), 0); assert.equal(box.next(), 1); assert.equal(box.play(3), 3); assert.equal(box.next(), 0);
assert.equal(box.play(-1), 3); assert.equal(box.play(NaN), 0); assert(box.node); box.stop(); box.stop();
console.log('cosmetics: all checks passed');
