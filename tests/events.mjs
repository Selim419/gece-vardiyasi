// Simulated crews play every night event over many seeds. Run: node tests/events.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Night, EVENTS, LINES, NODES, LINKS, DOORS, HIDE_SPOTS, LIGHTNING_SWITCH, route, roomOf, EARLY, LATE } from '../events.js';

// ---- static checks
const build = readFileSync(new URL('../build.js', import.meta.url), 'utf8');
const nodesSrc = build.match(/NODES = (\{.*?\});/)[1], linksSrc = build.match(/LINKS = '([^']+)'/)[1];
assert.deepEqual(NODES, Function('return ' + nodesSrc)(), 'NODES differ from build.js');
assert.equal(LINKS.map(l => l.join('-')).join(' '), linksSrc, 'LINKS differ from build.js');
for (const k of Object.keys(EVENTS)) {
  const all = Object.values(LINES[k]).flat();
  assert(all.length >= 8, k + ' needs 8 lines'); assert.equal(new Set(all).size, all.length, k + ' duplicate line');
}

const rng = seed => { let s = seed * 7919 % 2147483646 + 1; return () => (s = s * 48271 % 2147483647) / 2147483647; };
function finite(v, path = 'x') {
  if (typeof v === 'number') assert(Number.isFinite(v), 'not finite at ' + path);
  else if (v && typeof v === 'object') for (const k in v) finite(v[k], path + '.' + k);
  else assert(v !== undefined, 'undefined at ' + path);
}

// ---- simulated crew
class Crew {
  constructor(n, skill, rnd, night) {
    this.n = n; this.skill = skill; this.rnd = rnd; this.night = night; this.t = 0;
    this.players = Array.from({ length: n }, (_, i) => ({ x: 1 + i * .5, z: 11.5, down: false, crouch: false, path: [], goal: null, busy: 0, run: false, delay: (1 - skill) * 9 * rnd(), ducks: rnd() < skill, lead: 3 + (1 - skill) * 18 * rnd() }));
    if (night.s.force === 'birthday') { const rooms = [[1, 11.5], [-10.3, 2.7], [0, 4], [13.6, -5], [13, 11.9]]; for (const p of this.players) [p.x, p.z] = rooms[rnd() * rooms.length | 0]; }
    this.items = []; this.fires = [false, false, false, false]; this.leaks = [false, false, false, false, false, false]; this.power = true; this.fixT = 0; this.nextId = 1; this.mem = {};
  }
  world() { return { t: this.t, length: 300, power: this.power, players: this.players.map(p => ({ x: p.x, z: p.z, down: p.down, crouch: p.crouch })), items: this.items, fires: this.fires, leaks: this.leaks, core: 100 }; }
  mess(k) {
    const spots = [[0, 4], [-10, 0], [1, 12], [13, 1], [9.6, 2], [14, -5], [13, 11]];
    for (let i = 0; i < k; i++) { const [x, z] = spots[this.rnd() * spots.length | 0]; const r = this.rnd();
      this.items.push({ kind: r < .5 ? 'rod' : r < .75 ? 'fuse' : 'ext', x: x + this.rnd() - .5, z: z + this.rnd() - .5, id: this.nextId++ }); }
  }
  goto(p, x, z, run, dt) {
    if (!p.goal || Math.hypot(p.goal[0] - x, p.goal[1] - z) > .6) { p.goal = [x, z]; p.path = route(p.x, p.z, x, z); }
    let step = (run ? 5.4 : 3.1) * dt;
    while (p.path.length && step > 0) { const [tx, tz] = p.path[0], d = Math.hypot(tx - p.x, tz - p.z); if (d <= step) { p.x = tx; p.z = tz; step -= d; p.path.shift(); } else { p.x += (tx - p.x) / d * step; p.z += (tz - p.z) / d * step; step = 0; } }
    return Math.hypot(x - p.x, z - p.z) < .7;
  }
  act(dt) {
    const c = this.night.current, P = this.players, skill = this.skill, rnd = this.rnd;
    for (const p of P) p.delay = Math.max(0, p.delay - dt);
    if (!c) return;
    const free = i => P[i].delay <= 0 && !P[i].down;
    if (c.kind === 'inspector') {
      if (c.phase === 'report') return;
      // A clumsy crew only spots each mess after a while.
      const spotted = o => (this.mem[o] ??= c.t + (1 - skill) * 90 * rnd()) <= c.t;
      const jobs = [...this.items.filter(i => spotted('i' + i.id)).map(i => ({ x: i.x, z: i.z, time: 2, done: () => this.items.splice(this.items.indexOf(i), 1) })),
        ...this.fires.map((f, k) => f && spotted('f' + k) && { x: [9.6, 15.3, -9.5, 15.3][k], z: [-6.8, -6.5, 6.4, 3.6][k], time: 6, done: () => this.fires[k] = false }).filter(Boolean),
        ...this.leaks.map((f, k) => f && spotted('l' + k) && { x: [-16.8, -16.8, -15.2, -12.2, -11, -14.6][k], z: [2.2, 5.2, 6.8, 6.8, -6.8, -6.8][k], time: 4, done: () => this.leaks[k] = false }).filter(Boolean)];
      const staller = this.n > 1 && skill > .5 ? 0 : -1;
      P.forEach((p, i) => {
        if (!free(i)) return;
        if (i === staller && c.phase === 'walk') {
          if (this.goto(p, c.x, c.z, true, dt)) { if (!this.night.act('tea', i)) this.night.act('talk', i); }
          return;
        }
        if (this.n === 1 && skill > .7 && c.phase === 'walk' && !c.teas) { if (this.goto(p, c.x, c.z, true, dt)) this.night.act('tea', i); return; }
        const job = jobs[i % Math.max(1, jobs.length)];
        if (!job) return;
        if (this.goto(p, job.x, job.z, skill > .4, dt)) { p.busy += dt; if (p.busy > job.time / (.4 + skill)) { p.busy = 0; job.done(); jobs.splice(jobs.indexOf(job), 1); } }
      });
    } else if (c.kind === 'mice') {
      const alive = c.mice.filter(m => m.state !== 'caught' && m.state !== 'gone');
      if (!alive.length) return;
      const pair = skill > .5 && this.n > 1;
      P.forEach((p, i) => {
        if (!free(i)) return;
        const m = [...alive].sort((a, b) => a.gnaw - b.gnaw)[pair ? (i / 2 | 0) % alive.length : i % alive.length];
        let tx = m.x, tz = m.z;
        if (pair) [tx, tz] = this.night.point(m.room, m.s + (i % 2 ? 1.6 : -1.6));
        const d = Math.hypot(p.x - m.x, p.z - m.z);
        const run = skill < .35 || d > 7;
        if (pair && m.state !== 'cornered' && d > 2.5) this.goto(p, tx, tz, run, dt); else this.goto(p, m.x, m.z, run, dt);
        if (Math.hypot(p.x - m.x, p.z - m.z) < 1.2 && rnd() < dt * (1 + skill * 6)) this.night.act('catch', { p: i, i: m.i });
      });
    } else if (c.kind === 'quake') {
      P.forEach((p, i) => {
        if (!free(i)) return;
        if (skill > .6) { const d = DOORS.reduce((a, b) => Math.hypot(b[0] - p.x, b[1] - p.z) < Math.hypot(a[0] - p.x, a[1] - p.z) ? b : a); if (Math.hypot(d[0] - p.x, d[1] - p.z) < 6) this.goto(p, ...d, true, dt); else p.crouch = true; }
        else if (p.ducks) p.crouch = true;
      });
    } else if (c.kind === 'storm') {
      // Player 0 holds the switch; the rest (or a solo player between strikes) reset the fuses.
      if (!this.power) this.fixT += dt;
      const resetter = this.n > 1 ? 1 : 0;
      const p = P[resetter];
      if (!this.power && free(resetter) && (this.n > 1 || c.next > 10)) { if (this.goto(p, 15.3, -6.8, true, dt) && this.fixT > 3) { this.power = true; this.fixT = 0; } }
      if (free(0) && (this.n > 1 || this.power || c.next <= 10) && c.next < (skill > .5 ? 6 : P[0].lead)) { if (this.goto(P[0], c.switch.x - .5, c.switch.z, true, dt) && rnd() < .2 + skill) this.night.act('hold', 0); }
    } else if (c.kind === 'birthday') {
      if (c.phase !== 'hide') return;
      const k = c.cake, m = c.cemal, cemalNearCake = Math.hypot(m.x - k.x, m.z - k.z) < 6 && roomOf(m.x, m.z) === roomOf(k.x, k.z);
      P.forEach((p, i) => {
        if (!free(i)) return;
        if (i === 0) {
          const careful = skill > .5;
          if (k.holder !== 0) {
            if (roomOf(k.x, k.z) === 'tea') return void this.goto(p, 13, 11, false, dt);
            if (this.goto(p, k.x, k.z, true, dt)) this.night.act('cake', 0);
          } else {
            const run = p.ducks === false && skill < .5;
            const tea = HIDE_SPOTS[0];
            if (careful && roomOf(m.x, m.z) === 'tea') { const hide = HIDE_SPOTS[2]; if (this.goto(p, hide.x, hide.z, false, dt)) this.night.act('cake', 0); }
            else if (careful && cemalNearCake) { const h = HIDE_SPOTS.reduce((a, b) => Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a); if (this.goto(p, h.x, h.z, false, dt)) this.night.act('cake', 0); }
            else if (this.goto(p, tea.x, tea.z, run, dt)) this.night.act('cake', 0);
          }
        } else if (i === 1 && skill > .5 && cemalNearCake) { if (this.goto(p, m.x, m.z, true, dt)) this.night.act('talk', 1); }
        else this.goto(p, 13 + i * .3, 11.6, false, dt);
      });
    }
  }
}

function play(kind, n, skill, seed, { snapshotTest = false, garbage = false, dt = .15 } = {}) {
  const rnd = rng(seed), night = new Night({ shift: 2, players: n, rnd, kind }), crew = new Crew(n, skill, rnd, night);
  const events = [], stats = { starts: 0, ends: 0, steps: 0 };
  let twin = null, startT = 0, result = null;
  if (kind === 'inspector') { crew.mess(3 + (rnd() * 5 | 0)); if (rnd() < .4) crew.fires[rnd() * 4 | 0] = true; if (rnd() < .4) crew.leaks[rnd() * 6 | 0] = true; }
  while (crew.t < 300) {
    crew.t += dt;
    crew.act(dt);
    const w = crew.world();
    night.step(dt, w);
    if (twin) { twin.night.step(dt, JSON.parse(JSON.stringify(w))); assert.deepEqual(twin.night.snapshot(), night.snapshot(), 'restore diverged'); assert.deepEqual(twin.night.ev, night.ev); twin.night.ev.length = 0; }
    for (const [k, v] of night.ev.splice(0)) {
      events.push([k, v]);
      if (k === 'start') { stats.starts++; startT = crew.t; assert(crew.t >= EARLY, 'started early ' + crew.t); }
      if (k === 'end') { stats.ends++; result = v; result.dur = crew.t - startT; assert(crew.t <= 300 - LATE + dt + 1e-6, 'ended late ' + crew.t); }
      if (k === 'say') { assert(v.who && typeof v.text === 'string' && v.text.length > 3); }
      if (k === 'fault' && v === 'lightning') crew.power = false;
      if (k === 'stumble') assert(v.p >= 0 && v.p < n);
    }
    if (night.current && ++stats.steps % 10 === 0) { finite(night.current); assert(JSON.stringify(night.current).length < 20000); }
    if (snapshotTest && night.current && !twin && crew.t > startT + 5 + rnd() * 20) {
      const copy = new Night({ players: 1 }); assert(copy.restore(JSON.parse(JSON.stringify(night.snapshot())))); twin = { night: copy };
    }
    if (twin && garbage === false) { /* actions are replayed below */ }
    if (snapshotTest && twin && !twin.wrapped) {
      twin.wrapped = true; const real = night.act.bind(night);
      night.act = (a, v) => { const x = real(a, v), y = twin.night.act(a, v); assert.equal(x, y); return x; };
    }
    if (garbage) {
      const junk = [undefined, null, -1, 99, NaN, Infinity, 'x', {}, [], { p: 'a', i: {} }, { p: 7 }, { id: null }, 1.5, '__proto__', 'constructor'];
      const names = ['catch', 'talk', 'tea', 'tidy', 'cake', 'hold', 'release', 'nope', '__proto__', 'toString', null, 5];
      for (let i = 0; i < 3; i++) night.act(names[rnd() * names.length | 0], junk[rnd() * junk.length | 0]);
      if (rnd() < .01) night.step(NaN, w);
      if (rnd() < .01) night.step(.1, { t: crew.t, players: [null, { x: NaN }], items: [null, 3], fires: 'no', leaks: [{}, 'a'] });
    }
  }
  assert(stats.starts <= 1, 'more than one event'); assert.equal(stats.starts, stats.ends, kind + ' never ended'); assert.equal(night.current, null);
  return { result, events, night };
}

const SEEDS = 20;
console.log('event      players skill  success  avgBonus  avgSec');
const rates = {};
for (const kind of Object.keys(EVENTS)) for (const n of [1, 2, 4]) for (const skill of [.2, .9]) {
  let ok = 0, bonus = 0, dur = 0;
  for (let s = 1; s <= SEEDS; s++) { const { result } = play(kind, n, skill, s); assert(result, kind + ' missing'); ok += result.ok; bonus += result.bonus; dur += result.dur; }
  rates[`${kind}${n}${skill}`] = ok / SEEDS;
  console.log(kind.padEnd(10), String(n).padStart(4), String(skill).padStart(7), (Math.round(ok / SEEDS * 100) + '%').padStart(8), (bonus / SEEDS).toFixed(0).padStart(8), (dur / SEEDS).toFixed(0).padStart(8));
}
for (const kind of Object.keys(EVENTS)) for (const n of [1, 2, 4]) assert(rates[`${kind}${n}0.9`] >= rates[`${kind}${n}0.2`] - .05, kind + ' skill does not help with ' + n);

// The player index is honoured even when it equals the mouse or item number.
{ const n = new Night({ players: 2, rnd: rng(3), kind: 'mice', at: 60 }); n.step(.1, { t: 60, players: [{ x: 0, z: 0 }, { x: 0, z: 0 }] }); const m = n.current.mice[1];
  n.step(.1, { t: 60.1, players: [{ x: m.x, z: m.z }, { x: 100, z: 100 }] }); assert.equal(n.act('catch', { p: 1, i: 1 }), false); assert.equal(n.act('catch', { p: 0, i: 1 }), true); }
// Snapshot and restore mid-event, garbage input, odd frame times.
for (const kind of Object.keys(EVENTS)) for (let s = 1; s <= 8; s++) {
  play(kind, 1 + s % 4, s % 2 ? .9 : .3, 500 + s, { snapshotTest: true });
  play(kind, 1 + s % 4, .6, 900 + s, { garbage: true });
  play(kind, 2, .6, 40 + s, { dt: s % 2 ? .016 : .73 });
}
{ const n = new Night(); assert.equal(n.act('catch', 0), false); n.step(.1, null); n.step(.1); for (const bad of [null, 1, {}, { seed: 'a' }]) assert.equal(n.restore(bad), false); }
// Natural scheduling: shift gating, one event, not inside the protected windows.
const seen = {};
for (let shift = 0; shift < 5; shift++) for (let s = 1; s <= 200; s++) {
  const night = new Night({ shift, players: 2, rnd: rng(s) }); let started = 0;
  for (let t = .5; t <= 300; t += .5) { night.step(.5, { t, length: 300, players: [{ x: 0, z: 0 }] }); for (const [k, v] of night.ev.splice(0)) if (k === 'start') { started++; assert(shift >= EVENTS[v].minShift); assert(t >= EARLY); seen[v] = (seen[v] || 0) + 1; } }
  assert.equal(started, 1);
}
console.log('scheduled', seen);
{ const night = new Night({ shift: 3 }); for (let t = .5; t <= 90; t += .5) night.step(.5, { t, length: 90, players: [] }); assert.equal(night.ev.length, 0, 'no room for an event in a short shift'); }
console.log('events: all checks passed');
