// node --test tests/net.test.mjs   (fake in-memory Peer, no network)
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, makeCode, PROTOCOL } from '../net.js';
import { fakeNetwork } from './net-fake.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const record = room => {
  const log = [];
  for (const n of ['state', 'event', 'join', 'leave', 'closed']) room.on(n, (...a) => log.push([n, ...a]));
  return log;
};
async function setup(clients = 3, extra = {}) {
  const net = fakeNetwork(), Peer = net.Peer;
  const host = await Room.host({ name: 'Ev sahibi', Peer, ...extra });
  const hostLog = record(host), rooms = [], logs = [];
  for (let i = 0; i < clients; i++) {
    const r = await Room.join({ code: host.code, name: 'C' + (i + 1), Peer });
    rooms.push(r); logs.push(record(r)); await sleep(20);
  }
  return { net, Peer, host, hostLog, rooms, logs, done: () => { for (const r of [...rooms, host]) r.close(); } };
}
const of = (log, n) => log.filter(e => e[0] === n);
const linkOf = (room, id) => [...room._links].find(l => l.id === id);

test('makeCode', () => {
  for (let i = 0; i < 2000; i++) assert.match(makeCode(), /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
});

test('host + 3 clients, ids, join events, fifth refused, wrong code', async () => {
  const t = await setup(3);
  assert.deepEqual(t.rooms.map(r => r.id), [1, 2, 3]);
  assert.equal(t.host.players.size, 4);
  for (const r of t.rooms) {
    assert.equal(r.players.size, 4);
    assert.equal(r.peerFor(0), t.host.peer.id);
  }
  assert.deepEqual(of(t.logs[2], 'join').map(e => e[1].id), [0, 1, 2]);   // late joiner hears about everyone
  assert.deepEqual(of(t.logs[0], 'join').map(e => e[1].id), [0, 2, 3]);
  assert.ok(t.net.log.every(id => id.startsWith('gecev1-')));
  await assert.rejects(Room.join({ code: t.host.code, Peer: t.Peer }), { message: 'Oda dolu' });
  await assert.rejects(Room.join({ code: 'ZZZZZZ', Peer: t.Peer }), { message: 'Oda bulunamadı' });
  await assert.rejects(Room.join({ code: 'O0', Peer: t.Peer }), { message: 'Geçersiz oda kodu' });
  t.done();
});

test('taken code is retried; lower-case code with spaces accepted', async () => {
  const net = fakeNetwork(); net.takeNext = 2;
  const host = await Room.host({ Peer: net.Peer });
  assert.equal(net.log.length, 3);
  const c = await Room.join({ code: ' ' + host.code.toLowerCase().replace(/(...)/, '$1-'), Peer: net.Peer });
  assert.equal(c.id, 1);
  c.close(); host.close();
});

test('version mismatch', async () => {
  const net = fakeNetwork(), host = await Room.host({ Peer: net.Peer });
  const orig = host._hello.bind(host);
  host._hello = (link, m) => orig(link, { ...m, v: PROTOCOL + 1 });
  await assert.rejects(Room.join({ code: host.code, Peer: net.Peer }), /sürümü/);
  host.close();
});

test('simultaneous events keep per-sender order; targeted send', async () => {
  const t = await setup(3);
  for (let i = 0; i < 20; i++) t.rooms.forEach(r => r.sendEvent('n', i));
  await sleep(50);
  const got = of(t.hostLog, 'event');
  assert.equal(got.length, 60);
  for (const id of [1, 2, 3]) assert.deepEqual(got.filter(e => e[1] === id).map(e => e[3]), [...Array(20).keys()]);
  t.host.sendEvent('only', { a: 1 }, 2);
  t.host.sendEvent('all', 1);
  await sleep(30);
  assert.deepEqual(t.logs.map(l => of(l, 'event').map(e => e[2])), [['all'], ['only', 'all'], ['all']]);
  t.done();
});

test('state: newest wins, old sequence dropped, backlog skips', async () => {
  const t = await setup(1);
  const [c] = t.rooms;
  t.host.sendState({ x: 1 }); c.sendState({ y: 1 });
  await sleep(30);
  assert.deepEqual(of(t.logs[0], 'state').at(-1).slice(1), [0, { x: 1 }]);
  assert.deepEqual(of(t.hostLog, 'state').at(-1).slice(1), [1, { y: 1 }]);
  const link = linkOf(t.host, 1);
  link.state.other.onmessage({ data: JSON.stringify({ s: 1, d: { x: 'old' } }) });
  assert.equal(of(t.logs[0], 'state').length, 1);
  assert.equal(c.stats.stateOld, 1);
  link.state.bufferedAmount = 1e6;
  const before = link.state.sent;
  t.host.sendState({ x: 2 });
  assert.equal(link.state.sent, before);
  assert.equal(t.host.stats.stateSkipped, 1);
  t.done();
});

test('150 ms lag with 10% loss: events all arrive in order, about 10% of states lost', async () => {
  const t = await setup(1);
  const [c] = t.rooms;
  t.host.lag = c.lag = { ms: 150, loss: 0.1 };
  const sentAt = [], delays = [];
  c.on('state', (_, s) => delays.push(Date.now() - sentAt[s.i]));
  for (let i = 0; i < 400; i++) {
    sentAt[i] = Date.now(); t.host.sendState({ i });
    if (i % 10 === 0) t.host.sendEvent('n', i);
    await sleep(8);
  }
  await sleep(300);
  assert.deepEqual(of(t.logs[0], 'event').map(e => e[3]), [...Array(40).keys()].map(i => i * 10));
  const n = of(t.logs[0], 'state').length;
  console.log('  states received', n, '/ 400, delay ms min', Math.min(...delays), 'max', Math.max(...delays));
  assert.ok(n > 320 && n < 390);
  assert.ok(Math.min(...delays) >= 145);
  t.done();
});

test('client leaves, id is reused; host kicks', async () => {
  const t = await setup(3);
  t.rooms[1].close();
  await sleep(50);
  assert.deepEqual(of(t.hostLog, 'leave').map(e => e[1].id), [2]);
  assert.deepEqual(of(t.logs[0], 'leave').map(e => e[1].id), [2]);
  const again = await Room.join({ code: t.host.code, name: 'Geri', Peer: t.Peer });
  t.rooms.push(again);
  assert.equal(again.id, 2);
  const log = record(again);
  t.host.kick(2);
  await sleep(500);
  assert.deepEqual(of(log, 'closed'), [['closed', 'Odadan çıkarıldınız']]);
  t.done();
});

test('silent client is dropped after 8 s, silent host closes the client', async () => {
  const t = await setup(2);
  await sleep(2600);
  assert.ok(t.rooms[0].players.get(1).ping >= 0);
  const started = Date.now();
  t.net.last.freeze();                       // client 2 vanishes
  let left = 0;
  t.host.on('leave', () => { left = Date.now() - started; });
  linkOf(t.host, 1).conn.freeze();           // host goes silent towards client 1
  linkOf(t.host, 1).send = () => false;
  await sleep(10500);
  console.log('  dropped after', left, 'ms; client 1:', of(t.logs[0], 'closed'));
  assert.ok(left > 5500 && left < 10500);
  assert.equal(of(t.logs[0], 'closed')[0][1], 'Oda sahibiyle bağlantı koptu');
  t.done();
});

test('host leaving closes every client with a Turkish reason', async () => {
  const t = await setup(3);
  t.host.close();
  await sleep(100);
  for (const l of t.logs) assert.deepEqual(of(l, 'closed'), [['closed', 'Oda sahibi oyundan ayrıldı']]);
  t.done();
});

test('losing signalling does not end the game; it reconnects', async () => {
  const t = await setup(1);
  t.host.peer.disconnect();
  t.host.sendEvent('still', 1);
  await sleep(1200);
  assert.equal(t.host.peer.reconnects, 1);
  assert.equal(t.host.closed, false);
  assert.equal(of(t.logs[0], 'event').length, 1);
  t.done();
});

test('hostile input', async () => {
  const t = await setup(2, { clientKinds: ['use', 'chat'] });
  const [a] = t.rooms, conn = [...a._links][0].conn;
  const channel = [...a._links][0].state;
  const bad = [
    'not json', '[]', 'null', '5', '{"t":"ev","k":"__proto__"}', '{"t":"ev","k":"constructor"}',
    '{"t":"ev","k":"hostOnly","d":1}', '{"t":"join","p":{"id":3,"peer":"gecev1-x","name":"hayalet"}}',
    '{"t":"leave","id":2}', '{"t":"welcome","id":0}', '{"t":"ev","k":"use","d":1e999}',
    JSON.stringify({ t: 'ev', k: 'use', d: 'x'.repeat(70000) }), '{"t":"ev","k":"use","d":' + '['.repeat(40) + ']'.repeat(40) + '}',
    new ArrayBuffer(8), { t: 'ev', k: 'use' },
  ];
  for (const m of bad) conn.send(m);
  await sleep(40);
  assert.equal(of(t.hostLog, 'event').length, 0);
  assert.equal(t.host.players.size, 3);
  assert.deepEqual(t.logs[1].map(e => e[0]), ['join', 'join']);
  // spoofed sender and prototype pollution
  conn.send('{"t":"ev","k":"use","from":2,"id":2,"d":{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"ok":1}}');
  channel.send('{"s":5,"from":2,"d":{"__proto__":{"polluted":1},"p":1}}');
  await sleep(40);
  const [ev] = of(t.hostLog, 'event'), [st] = of(t.hostLog, 'state');
  assert.equal(ev[1], 1);
  assert.equal(st[1], 1);
  assert.deepEqual(Object.keys(ev[3]), ['ok']);
  assert.equal(Object.getPrototypeOf(ev[3]), Object.prototype);
  assert.equal(ev[3].polluted, undefined);
  assert.equal({}.polluted, undefined);
  assert.equal(a.sendEvent('use', 'y'.repeat(70000)), false);
  // flood: rate limited, then kicked
  const seen = of(t.hostLog, 'event').length;
  for (let i = 0; i < 2000; i++) conn.send('{"t":"ev","k":"use","d":0}');
  await sleep(600);
  const accepted = of(t.hostLog, 'event').length - seen;
  console.log('  flood of 2000: accepted', accepted, ', player kept:', t.host.players.has(1));
  assert.ok(accepted < 120);
  assert.equal(t.host.players.has(1), false);
  assert.equal(t.host.players.has(2), true);
  t.done();
});

test('names are cleaned and capped, look is bounded', async () => {
  const net = fakeNetwork(), host = await Room.host({ name: '\u202E  Çağrı\u0000 Şöför Öğünç uzun uzun  ', look: { hat: 'fez' }, Peer: net.Peer });
  const c = await Room.join({ code: host.code, name: { x: 1 }, look: { big: 'z'.repeat(5000) }, Peer: net.Peer });
  assert.equal(c.players.get(0).name, 'Çağrı Şöför Öğün');
  assert.deepEqual(c.players.get(0).look, { hat: 'fez' });
  assert.equal(c.players.get(1).name, 'Oyuncu');
  assert.deepEqual(c.players.get(1).look, {});
  c.close(); host.close();
});
