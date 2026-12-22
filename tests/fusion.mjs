// Simulated operators for the tokamak, plus invariant checks. Run: node tests/fusion.mjs
import assert from 'node:assert/strict';
import { Tokamak, STAGES, TUNE } from '../fusion.js';

const LENGTH = 300, DT = 1 / 20;
const seeded = seed => { let s = (seed * 7919 + 13) % 2147483647 || 1; for (let i = 0; i < 5; i++) s = (s * 16807) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
// react: how old the picture is that the operator acts on; period: time between coil taps; heat: between heater looks
const PROFILES = { fast: { react: .25, period: .25, heat: 2 }, average: { react: .5, period: .45, heat: 3 }, slow: { react: .9, period: .8, heat: 5 } };
// Assumed walking (seconds): between two consoles, and capsule rack round trip (fetch and load).
const WALK = 4, TRIP = 10;

// A worker is a queue: [seconds, action] pairs. While busy, the worker does nothing else.
function worker() { let left = 0, job = null; return { get busy() { return job !== null; }, go(t, f) { left = t; job = f || (() => {}); }, tick(dt) { if (job && (left -= dt) <= 0) { const f = job; job = null; f(); } } }; }

function play(name, { pair = false, seed = 1, away = 0, awayAt = 40, dt = DT, length = LENGTH } = {}) {
  const prof = PROFILES[name], k = new Tokamak({ players: pair ? 2 : 1, rnd: seeded(seed) });
  const people = pair ? [worker(), worker()] : [worker()], history = [];
  const r = { start: null, held: 0, energy: 0, quenches: 0, drawMJ: 0, awaySurvived: null, ignitions: 0 };
  let tap = 0, heatLook = 0, gone = 0, goneEnd = 0, awayDone = false, burnSince = null, t = 0;
  const seen = () => { const want = t - prof.react; for (let i = history.length - 1; i >= 0; i--) if (history[i].t <= want) return history[i]; return history[0]; };
  const steer = () => { // nudge the coils against what was seen, including the movement
    if ((tap -= dt) > 0) return; tap = prof.period;
    const s = seen();
    k.act('coil', [0, 1].map(a => { const d = -prof.period * (.8 * (s.d[a] + s.v[a] * prof.react) + 1.3 * s.v[a]); return Math.abs(d) < .012 ? 0 : d; }));
  };
  const tend = () => { if ((heatLook -= dt) > 0) return; heatLook = prof.heat; const s = seen(); if (s.temp > 172) k.act('heater', -1); else if (s.temp < 135) k.act('heater', 1); };
  const carry = (w, kind) => w.go(TRIP + prof.react, () => k.act('load', kind));
  const useful = w => { // start-up and repair jobs, one at a time
    if (k.stage === 'quenched') return;
    const bad = k.damaged;
    if (bad.length) return w.go(WALK + 5, () => k.act('tile', bad[0]));
    if (!k.pumpOn) return w.go(WALK + prof.react, () => { if (!k.pumpOn) k.act('pump'); });
  };
  while (t < length - 1e-9) {
    const before = k.stage; k.step(dt, true); t += dt; k.ev.forEach(([e]) => { if (e === 'quench') r.quenches++; });
    if (away && awayDone && t < goneEnd + 4 && (k.ev.some(([e]) => e === 'quench' || e === 'empty') || (before === 'burning' && k.stage !== 'burning'))) r.awaySurvived = false;
    k.ev.length = 0;
    history.push({ t, d: [...k.drift], v: [...k.vel], temp: k.plasmaTemp }); if (history.length > 24) history.shift();
    r.energy += k.out * dt; r.drawMJ += k.draw * dt;
    if (before !== 'burning' && k.stage === 'burning') burnSince = t;
    people.forEach(w => w.tick(dt));
    if (k.stage === 'burning') {
      r.held += dt;
      if (away && !awayDone && t - burnSince >= awayAt) { awayDone = true; gone = away; goneEnd = t + away; r.awaySurvived = true; }
      const lone = people[0];
      if (!(gone > 0) && !lone.busy) { steer(); tend(); }
      const need = !k.capsules.d ? 'd' : !k.capsules.t ? 't' : null, fetcher = pair ? people[1] : lone;
      // fetch the next capsule when fuel gets low; alone, only when the plasma is calm
      if (need && k.fuel < (pair ? .45 : .25) && k.fuel * (pair ? TUNE.fuelTime : TUNE.soloFuelTime) < length - t && !fetcher.busy && !(gone > 0) && (pair || Math.hypot(...k.drift) < .2)) carry(fetcher, need);
    } else {
      const [a, b] = people;
      if (pair) { // A runs the consoles, B carries capsules and replaces tiles; A fetches tritium while the magnets cool
        if (b.hold && !b.busy && (k.stage === 'fuel' || k.stage === 'heating')) { k.act('load', b.hold); b.hold = null; }
        if (a.hold && !a.busy && (k.stage === 'fuel' || k.stage === 'heating')) { k.act('load', a.hold); a.hold = null; }
        if (!b.busy) {
          if (k.damaged.length && k.stage !== 'quenched') useful(b);
          else if (!b.hold && k.fuel <= 0 && !k.capsules.d) b.go(TRIP, () => { b.hold = 'd'; });
          else if (!b.hold && k.stage === 'fuel' && !k.capsules.t && a.hold !== 't') b.go(TRIP, () => { b.hold = 't'; });
        }
        if (!a.busy) {
          if (!k.pumpOn) useful(a);
          else if (!k.cryoOn) { if (k.vacuum >= TUNE.coolVacuum) a.go(prof.react, () => k.cryoOn || k.act('cryo')); }
          else if (!a.hold && k.fuel <= 0 && !k.capsules.t && b.hold !== 't' && (k.stage === 'cooling' || k.stage === 'vacuum')) a.go(TRIP, () => { a.hold = 't'; });
          else if (k.stage === 'heating' && k.heater < 5) a.go(prof.react, () => k.act('heater', 1));
          else if (k.stage === 'heating' && k.plasmaTemp >= TUNE.ignite && !k.damaged.length) a.go(prof.react + .5, () => k.act('ignite'));
        }
      } else if (!a.busy) { // alone: hands hold one capsule, consoles need free hands
        if (k.damaged.length && k.stage !== 'quenched') useful(a);
        else if (!k.pumpOn) useful(a);
        else if (!k.cryoOn) { if (k.vacuum >= TUNE.coolVacuum) a.go(prof.react, () => k.act('cryo')); }
        else if (a.hold) { if (k.stage === 'fuel' || k.stage === 'heating') { const h = a.hold; a.hold = null; a.go(1 + prof.react, () => k.act('load', h)); } }
        else if (k.fuel <= 0 && k.stage !== 'quenched' && !(k.capsules.d && k.capsules.t)) { const h = k.capsules.d ? 't' : 'd'; a.go(TRIP, () => { a.hold = h; }); }
        else if (k.stage === 'heating' && k.heater < 5) a.go(a.at === 'heat' ? prof.react : WALK, () => { a.at = 'heat'; k.act('heater', 1); });
        else if (k.stage === 'heating' && k.plasmaTemp >= TUNE.ignite) a.go(prof.react + .5, () => { k.act('ignite'); a.at = null; });
      }
    }
    if (k.stage === 'burning' && before !== 'burning') { r.ignitions++; if (r.start === null) r.start = t; heatLook = prof.react; people.forEach(w => { w.at = null; }); }
    if (gone > 0) gone -= dt;
  }
  return r;
}

const SEEDS = 40, seeds = Array.from({ length: SEEDS }, (_, i) => i + 1);
const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1);
const table = {};
for (const pair of [false, true]) for (const name of Object.keys(PROFILES)) {
  const R = seeds.map(seed => play(name, { pair, seed }));
  const starts = R.map(r => r.start).filter(v => v !== null);
  table[`${pair ? 'pair' : 'solo'} ${name}`] = {
    started: `${starts.length}/${SEEDS}`, startS: +mean(starts).toFixed(0), heldS: +mean(R.map(r => r.held)).toFixed(0),
    energyGJ: +(mean(R.map(r => r.energy)) / 1000).toFixed(0), MWwhileBurning: +(mean(R.map(r => r.energy)) / mean(R.map(r => r.held))).toFixed(0),
    drawGJ: +(mean(R.map(r => r.drawMJ)) / 1000).toFixed(1), quenches: +mean(R.map(r => r.quenches)).toFixed(2), cleanShift: `${R.filter(r => !r.quenches).length}/${SEEDS}`,
  };
}
console.table(table);

const awayTable = {};
for (const pair of [false, true]) for (const name of ['average']) {
  const row = {};
  for (const away of [4, 8, 14, 20, 28]) {
    const R = seeds.map(seed => play(name, { pair, seed, away, awayAt: 20 + seed % 30, length: 130 + seed % 30 + away })).filter(r => r.awaySurvived !== null);
    row[`${away}s`] = Math.round(100 * R.filter(r => r.awaySurvived).length / R.length) + '%';
  }
  awayTable[`${pair ? 'pair' : 'solo'} ${name}`] = row;
}
console.log('Survived looking away (coils and heater untouched):'); console.table(awayTable);

// ---- invariants ----
const inRange = k => {
  const s = k.snapshot(), nums = Object.values(s).flatMap(v => typeof v === 'object' && v ? Object.values(v) : [v]).filter(v => typeof v === 'number');
  assert.ok(nums.every(Number.isFinite), 'NaN or infinity'); assert.ok(STAGES.includes(s.stage));
  for (const [v, lo, hi] of [[s.vacuum, 0, 1], [s.magnetTemp, 4, 300], [s.fuel, 0, 1], [s.density, 0, 1], [s.plasmaTemp, 0, 500], [s.heater, 0, 5], [s.out, 0, TUNE.outMax], [s.draw, 0, 450], ...s.drift.map(v => [v, -1, 1]), ...s.coils.map(v => [v, -1, 1]), ...s.tiles.map(v => [v, 0, 1])]) assert.ok(v >= lo && v <= hi, `out of range ${v}`);
  assert.equal(s.tiles.length, 12);
};
const ACTS = [['pump'], ['cryo'], ['load', 'd'], ['load', 't'], ['heater', 1], ['heater', -1], ['coil', [.1, -.1]], ['coil', [-.25, .25]], ['tile', 3], ['ignite'], ['stop']];
function mash(k, rnd, n) { for (let i = 0; i < n; i++) { if (rnd() < .15) { const [a, v] = ACTS[rnd() * ACTS.length | 0]; k.act(a, v); } k.step(rnd() * .2, rnd() > .01); k.ev.length = 0; inRange(k); } }
for (let s = 1; s <= 6; s++) { const k = new Tokamak({ players: 1 + s % 4, rnd: seeded(s) }); mash(k, seeded(s + 500), 5000); }
// long input starting from a burning plasma, so the burn code is mashed too
function lit(players, rnd) { const k = new Tokamak({ players, rnd }); const go = s => { for (let i = 0; i < s * 20; i++) k.step(.05, true); };
  k.act('pump'); go(21); k.act('cryo'); go(40); k.act('load', 'd'); k.act('load', 't'); go(.1); for (let i = 0; i < 5; i++) k.act('heater', 1); go(16); assert.ok(k.act('ignite'), 'could not ignite: ' + k.stage + ' ' + k.plasmaTemp); k.act('heater', -1); k.act('heater', -1); k.ev.length = 0; return k; }
for (let s = 1; s <= 20; s++) { const k = lit(2, seeded(s)); mash(k, seeded(s + 900), 1500); }
console.log('ok  no NaN, values in range');

{ // act() rejects bad input without throwing
  const k = lit(1, seeded(3)), before = JSON.stringify(k.snapshot());
  for (const [a, v] of [[undefined], ['nope'], ['__proto__'], ['load'], ['load', 'x'], ['load', {}], ['heater'], ['heater', 2], ['heater', NaN], ['heater', '1'], ['coil'], ['coil', 1], ['coil', [1]], ['coil', [NaN, 0]], ['coil', [Infinity, 0]], ['coil', ['1', 0]], ['coil', [0, 0, 0]], ['tile'], ['tile', -1], ['tile', 12], ['tile', 1.5], ['tile', '1'], ['ignite'], ['pump']]) assert.equal(k.act(a, v), false, `accepted ${a} ${v}`);
  assert.equal(JSON.stringify(k.snapshot()), before); k.step(NaN); k.step(-1); k.step(); assert.equal(JSON.stringify(k.snapshot()), before);
  console.log('ok  bad input rejected');
}
{ // snapshot through JSON, restore, continue identically with the same random source
  const tape = seeded(11);
  const rec = []; let idx = 0; const rnd = () => { if (idx === rec.length) rec.push(tape()); return rec[idx++]; };
  const a = lit(2, rnd); for (let n = 0; n < 200; n++) a.step(.037, true);
  const snap = JSON.parse(JSON.stringify(a.snapshot())), mark = idx;
  const run = k => { mash(k, seeded(77), 1500); return JSON.stringify(k.snapshot()); };
  const first = run(a); idx = mark; const b = new Tokamak({ rnd }); b.restore(snap); assert.equal(run(b), first);
  console.log('ok  snapshot/restore continues identically');
}
{ // step size
  for (const pair of [false, true]) {
    const at = dt => seeds.slice(0, 16).map(seed => play('average', { pair, seed, dt })), m = R => ({ held: mean(R.map(r => r.held)), start: mean(R.map(r => r.start)), q: mean(R.map(r => r.quenches)) });
    const x = m(at(1 / 60)), y = m(at(1 / 20));
    console.log(`step 1/60 vs 1/20 (${pair ? 'pair' : 'solo'}): held ${x.held.toFixed(0)}/${y.held.toFixed(0)} start ${x.start.toFixed(1)}/${y.start.toFixed(1)} quenches ${x.q.toFixed(2)}/${y.q.toFixed(2)}`);
    assert.ok(Math.abs(x.held - y.held) < 15 && Math.abs(x.start - y.start) < 2 && Math.abs(x.q - y.q) < .3);
  }
  const fixed = dt => { const k = lit(2, seeded(5)); for (let i = 0; i < Math.round(20 / dt); i++) k.step(dt, true); return k; };
  const p = fixed(1 / 60), q = fixed(1 / 20); assert.ok(Math.abs(p.drift[0] - q.drift[0]) < 1e-9 && p.stage === q.stage);
  console.log('ok  step size');
}
{ // power loss: short grace, then quench, never more than tile damage
  const k = lit(1, seeded(9)); let t = 0; while (k.stage === 'burning' && t < 30) { k.step(.05, false); t += .05; }
  console.log(`ok  blackout: plasma lost after ${t.toFixed(1)} s`); assert.ok(t > 2 && t <= 5.2); assert.equal(k.stage, 'quenched'); assert.ok(k.why && k.damaged.length >= 1 && k.out === 0);
  assert.equal(k.act('ignite'), false); for (const i of k.damaged) assert.ok(k.act('tile', i)); assert.equal(k.damaged.length, 0);
  const g = lit(1, seeded(9)); for (let i = 0; i < 60; i++) g.step(.05, false); for (let i = 0; i < 100; i++) g.step(.05, true); assert.equal(g.stage, 'burning'); console.log('ok  3 s blackout is survivable');
}
