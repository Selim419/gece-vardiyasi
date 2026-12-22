// Test scenarios for net-browser.mjs. Functions passed to run() execute inside the page.

async function hostAndJoin(options, clients) {
  const T = window.T, host = await T.Room.host({ name: 'Ev', peerOptions: options });
  const S = window.S = { host, rooms: [], logs: [], hostLog: [], options };
  const record = (room, log) => { for (const n of ['state', 'event', 'join', 'leave', 'closed']) room.on(n, (...a) => log.push([n, ...a])); };
  record(host, S.hostLog);
  for (let i = 0; i < clients; i++) {
    const r = await T.Room.join({ code: host.code, name: 'C' + (i + 1), peerOptions: options });
    S.rooms.push(r); S.logs.push([]); record(r, S.logs[i]);
    await new Promise(z => setTimeout(z, 50));
  }
  await new Promise(z => setTimeout(z, 300));
  return { code: host.code, ids: S.rooms.map(r => r.id), players: host.players.size };
}

function channelInfo() {
  const links = [window.S.host, ...window.S.rooms].flatMap(r => [...r._links]);
  const info = c => ({ label: c.label.slice(0, 8), ordered: c.ordered, maxRetransmits: c.maxRetransmits, state: c.readyState });
  return { links: links.length, events: links.map(l => info(l.conn.dataChannel)), state: links.map(l => info(l.state)) };
}

export async function netScenario({ openTab, check, sleep, server, options }) {
  const tab = await openTab(), run = tab.run;
  const made = await run(hostAndJoin, options, 3);
  check(made.ids.join() === '1,2,3' && made.players === 4, 'host + 3 clients over real PeerJS', made.ids);
  const ch = await run(channelInfo);
  check(ch.links === 6 && ch.events.every(c => c.ordered === true && c.maxRetransmits === null && c.state === 'open'), 'event channels: ordered, reliable', ch.events[0]);
  check(ch.state.every(c => c.ordered === false && c.maxRetransmits === 0 && c.state === 'open'), 'state channels: ordered=false, maxRetransmits=0', ch.state[0]);

  const plain = await run(async options => {
    const make = id => new Promise(r => { const p = new window.Peer(id, { debug: 0, ...options }); p.on('open', () => r(p)); });
    const a = await make('gecev1-probe-a' + Math.random().toString(36).slice(2)), b = await make('gecev1-probe-b' + Math.random().toString(36).slice(2));
    const c = a.connect(b.id, { reliable: false });
    await new Promise(r => c.on('open', r));
    const out = { ordered: c.dataChannel.ordered, maxRetransmits: c.dataChannel.maxRetransmits, maxPacketLifeTime: c.dataChannel.maxPacketLifeTime };
    a.destroy(); b.destroy();
    return out;
  }, options);
  check(plain.ordered === false && plain.maxRetransmits === null, 'for reference: PeerJS reliable:false alone still retransmits', plain);

  const refused = await run(async () => {
    const out = {};
    for (const [k, code] of [['fifth', window.S.host.code], ['wrong', window.S.host.code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ']]) {
      const t = Date.now();
      try { await window.T.Room.join({ code, peerOptions: window.S.options }); out[k] = 'joined'; } catch (e) { out[k] = [e.message, Date.now() - t]; }
    }
    return out;
  });
  check(refused.fifth[0] === 'Oda dolu', 'fifth player refused', refused.fifth);
  check(refused.wrong[0] === 'Oda bulunamadı', 'wrong code', refused.wrong);

  const order = await run(async () => {
    const S = window.S;
    for (let i = 0; i < 100; i++) S.rooms.forEach(r => { if (i < 25) r.sendEvent('n', i); });
    await new Promise(z => setTimeout(z, 500));
    const got = S.hostLog.filter(e => e[0] === 'event');
    return { n: got.length, ordered: [1, 2, 3].every(id => got.filter(e => e[1] === id).map(e => e[3]).join() === [...Array(25).keys()].join()) };
  });
  check(order.n === 75 && order.ordered, '75 simultaneous events, each sender in order', order.n);

  const lag = await run(async () => {
    const S = window.S, c = S.rooms[0], delays = [], sent = [], events = [];
    S.host.lag = { ms: 150, loss: 0.1 };
    const onState = (_, s) => delays.push(performance.now() - sent[s.i]), onEvent = (_, k, d) => events.push(d);
    c.on('state', onState).on('event', onEvent);
    for (let i = 0; i < 160; i++) {
      sent[i] = performance.now(); S.host.sendState({ i, pad: 'x'.repeat(800) });
      if (i % 4 === 0) S.host.sendEvent('lag', i);
      await new Promise(z => setTimeout(z, 33));
    }
    await new Promise(z => setTimeout(z, 500));
    S.host.lag = null; c.off('state', onState); c.off('event', onEvent);
    delays.sort((a, b) => a - b);
    return { states: delays.length, of: 160, medianMs: Math.round(delays[delays.length >> 1]), minMs: Math.round(delays[0]), events: events.length, inOrder: events.every((v, i) => v === i * 4) };
  });
  check(lag.states > 125 && lag.states < 159 && lag.minMs >= 145 && lag.events === 40 && lag.inOrder, '150 ms lag, 10% loss', lag);

  const hostile = await run(async () => {
    const S = window.S, link = [...S.rooms[0]._links][0], before = S.hostLog.length;
    for (const m of ['nope', '{"t":"join","p":{"id":2}}', '{"t":"ev","k":"__proto__"}', '{"t":"ev","k":"x","d":1e999}', 'x'.repeat(100000)]) link.conn.send(m);
    link.conn.send(new ArrayBuffer(10));
    link.state.send('{"s":1e999,"d":{}}'); link.state.send('garbage');
    link.conn.send('{"t":"ev","k":"ok","from":3,"d":{"__proto__":{"p":1},"v":1}}');
    await new Promise(z => setTimeout(z, 400));
    const got = S.hostLog.slice(before);
    return { got: got.map(e => [e[0], e[1], e[2], e[3]]), polluted: ({}).p === 1, players: S.host.players.size, rejected: S.host.stats.rejected };
  });
  check(hostile.got.length === 1 && hostile.got[0][1] === 1 && JSON.stringify(hostile.got[0][3]) === '{"v":1}' && !hostile.polluted && hostile.players === 4, 'malformed and spoofed messages', hostile);

  // Signalling drop during play.
  const hostPeer = await run(() => window.S.host.peer.id);
  server.drop(hostPeer);
  await sleep(2500);
  const back = await run(async () => {
    window.S.host.sendEvent('after', 1);
    await new Promise(z => setTimeout(z, 200));
    return { open: !window.S.host.peer.disconnected, closed: window.S.host.closed, got: window.S.logs[0].some(e => e[2] === 'after') };
  });
  check(back.open && !back.closed && back.got && server.clients.has(hostPeer), 'signalling dropped: game continues, reconnected', back);

  const rejoin = await run(async () => {
    const S = window.S;
    let t = performance.now();
    S.rooms[1].close();
    while (S.host.players.size === 4 && performance.now() - t < 9000) await new Promise(z => setTimeout(z, 10));
    const dropMs = Math.round(performance.now() - t);
    const r = await window.T.Room.join({ code: S.host.code, name: 'Geri', peerOptions: S.options });
    const joins = [];
    r.on('join', p => joins.push(p.id));
    await new Promise(z => setTimeout(z, 200));
    S.rooms[1] = r;
    return { dropMs, id: r.id, joins };
  });
  check(rejoin.id === 2 && rejoin.joins.join() === '0,1,3', 'client drop and rejoin, id reused', rejoin);

  // A page that unloads, and a page that dies without a word.
  const code = await run(() => window.S.host.code);
  await run(() => window.S.rooms[2].close());
  await sleep(500);
  const guest = async () => {
    const t = await openTab();
    await t.run(async (code, options) => { window.R = await window.T.Room.join({ code, name: 'Sekme', peerOptions: options }); }, code, options);
    await run(() => { window.S.gone = null; window.S.host.on('leave', () => { window.S.gone ??= Date.now(); }); });
    return t;
  };
  const until = async limit => { for (let i = 0; i < limit / 100; i++) { const g = await run(() => window.S.gone); if (g) return g; await sleep(100); } return null; };
  let other = await guest();
  let start = Date.now();
  other.page.send('Page.navigate', { url: 'about:blank' });
  let gone = await until(10000);
  check(gone && gone - start < 2000, 'unloading page says goodbye (ms)', gone && gone - start);
  await other.close();
  other = await guest();
  start = Date.now();
  other.page.send('Page.crash');
  gone = await until(11000);
  check(gone && gone - start < 10000, 'crashed page is dropped (ms)', gone && gone - start);

  const end = await run(async () => {
    const S = window.S;
    S.host.close();
    await new Promise(z => setTimeout(z, 600));
    return S.logs.slice(0, 2).map(l => l.filter(e => e[0] === 'closed').map(e => e[1]));
  });
  check(end[0][0] === 'Oda sahibi oyundan ayrıldı', 'host leaving', end);
}

// Host has no microphone; clients 1 and 2 send steady tones. Loudness is measured at each output.
export async function voiceScenario({ openTab, check, options }) {
  const { run } = await openTab();
  await run(hostAndJoin, options, 2);
  const started = await run(async () => {
    const S = window.S, ac = new AudioContext();
    await ac.resume();
    S.ac = ac;
    const tone = hz => async () => {
      const osc = ac.createOscillator(), level = ac.createGain(), out = ac.createMediaStreamDestination();
      osc.frequency.value = hz; level.gain.value = 0.3; osc.connect(level).connect(out); osc.start();
      S.tones ??= [];
      S.tones.push(osc);
      return out.stream;
    };
    S.wall = false;
    S.asked = 0;
    const rooms = [S.host, ...S.rooms];
    S.outs = []; S.meters = [];
    S.voices = rooms.map((room, i) => {
      const out = ac.createGain(), meter = ac.createAnalyser();
      meter.fftSize = 2048; out.connect(meter);
      const sink = ac.createGain(); sink.gain.value = 0; meter.connect(sink).connect(ac.destination);
      S.meters.push(meter);
      return new window.T.Voice({ room, ac, out, blocked: () => S.wall, getUserMedia: i === 0 ? async () => { S.asked++; throw new DOMException('none', 'NotFoundError'); } : (i === 1 ? tone(1000) : tone(2000)) });
    });
    const askedEarly = S.asked;
    const ok = [];
    for (const v of S.voices) ok.push(await v.start());
    S.wait = ms => new Promise(z => setTimeout(z, ms));
    for (let i = 0; i < 80; i++) {
      await S.wait(100);
      if (S.voices.every(v => v.peers.size === 2 && [...v.peers.values()].every(p => p.stream && p.call.peerConnection.connectionState === 'connected'))) break;
    }
    return { askedEarly, ok, error: S.voices[0].error, connected: S.voices.map(v => [...v.peers.values()].filter(p => p.call.peerConnection.connectionState === 'connected').length) };
  });
  check(started.askedEarly === 0, 'microphone not requested before start()');
  check(started.connected.join() === '2,2,2' && started.ok.join() === 'false,true,true' && started.error === 'Mikrofon bulunamadı', 'full mesh; player without microphone still connected', started);

  await run(() => {
    const S = window.S;
    // Listener is voice i; only speaker `id` is placed, everyone else stays unplaced (silent).
    S.measure = async (i, id, distance, { wall = false, phone = false, settle = 700 } = {}) => {
      S.wall = wall;
      const step = () => S.voices[i].update({ x: 0, y: 1.6, z: 0, yaw: 0 }, new Map(distance === null ? [] : [[id, { x: 0, y: 1.6, z: -distance }]]), new Set(phone ? [id] : []));
      for (let t = 0; t < settle; t += 30) { step(); await S.wait(30); }
      const data = new Float32Array(2048);
      let sum = 0;
      for (let n = 0; n < 8; n++) { S.meters[i].getFloatTimeDomainData(data); for (const v of data) sum += v * v; step(); await S.wait(50); }
      const s = S.voices[i].peers.get(id);
      return { rms: +Math.sqrt(sum / (8 * 2048)).toFixed(4), gain: +s.gain.gain.value.toFixed(3), low: Math.round(s.low.frequency.value), high: Math.round(s.high.frequency.value) };
    };
  });
  const m = (i, id, d, o) => run((...a) => window.S.measure(...a), i, id, d, o ?? {});
  const d1 = await m(0, 1, 1), d8 = await m(0, 1, 8), d20 = await m(0, 1, 20);
  check(d1.rms > 0.1 && d1.gain > 0.99, 'host without mic hears client at 1 m', d1);
  check(d8.gain > 0.35 && d8.gain < 0.46 && Math.abs(d8.rms / d1.rms - d8.gain) < 0.08, 'at 8 m', d8);
  check(d20.gain < 0.005 && d20.rms < 0.003, 'silent at 20 m', d20);
  const open = await m(0, 2, 2), wall = await m(0, 2, 2, { wall: true });
  check(wall.low >= 690 && wall.low <= 720 && wall.rms < open.rms * 0.25, 'wall muffles a 2 kHz voice', { open, wall });
  const phone = await m(0, 1, 30, { phone: true });
  check(phone.gain > 0.99 && phone.high >= 295 && phone.low <= 3450 && phone.rms > d1.rms * 0.7, 'phone at 30 m is clear, 300-3400 Hz', phone);
  const mesh = await m(1, 2, 1), mesh2 = await m(2, 1, 1);
  check(mesh.rms > 0.1 && mesh2.rms > 0.1, 'client to client, both directions', [mesh.rms, mesh2.rms]);

  const controls = await run(async () => {
    const S = window.S, out = {};
    const loud = async () => { await S.wait(600); let v = 0; for (let n = 0; n < 6; n++) { v = S.voices[0].level(1); await S.wait(50); } return +v.toFixed(2); };
    await S.measure(0, 1, 1);
    const before = S.voices[0].peers.get(1).at;
    out.speaking = await loud();
    out.own = +S.voices[1].level(1).toFixed(2);
    S.voices[1].setMuted(true); out.muted = await loud(); out.mutedOwn = S.voices[1].level(1);
    S.voices[1].setMuted(false); out.unmuted = await loud();
    S.voices[1].stop(); out.stopped = await loud();
    await S.voices[1].start(); out.restarted = await loud();
    out.sameCall = S.voices[0].peers.get(1).at === before;
    return out;
  });
  check(controls.speaking > 0.5 && controls.own > 0.5 && controls.muted < 0.05 && controls.mutedOwn === 0 && controls.unmuted > 0.5 && controls.stopped < 0.05 && controls.restarted > 0.5 && controls.sameCall, 'level(), mute, stop and restart without a new call', controls);

  const early = await run(async () => {
    const S = window.S, T = window.T;
    const room = await T.Room.join({ code: S.host.code, name: 'C3', peerOptions: S.options });
    const voice = new T.Voice({ room, ac: S.ac });     // same tick as the join, before the 'join' events
    const t = performance.now();
    while (performance.now() - t < 9000 && !(S.voices[0].peers.get(3)?.stream && voice.peers.get(0)?.stream)) await S.wait(50);
    const ms = Math.round(performance.now() - t);
    room.close();
    await S.wait(500);
    return ms;
  });
  check(early < 3000, 'voice created straight after join connects at once (ms)', early);
  const gone = await run(async () => {
    const S = window.S;
    S.rooms[1].close();
    await S.wait(800);
    const stranger = new window.Peer('gecev1-stranger' + Math.random().toString(36).slice(2), { debug: 0, ...S.options });
    await new Promise(r => stranger.on('open', r));
    const call = stranger.call(S.rooms[0].peer.id, S.ac.createMediaStreamDestination().stream);
    let answered = false;
    call.on('stream', () => { answered = true; });
    await S.wait(1200);
    stranger.destroy();
    const sizes = [S.voices[0].peers.size, S.voices[1].peers.size];
    S.host.close();
    await S.wait(500);
    return { sizes, answered, after: S.voices.map(v => v.peers.size) };
  });
  check(gone.sizes.join() === '1,1' && !gone.answered && gone.after.join() === '0,0,0', 'leaver cleaned up, stranger not answered, all torn down with the room', gone);
}

// Real getUserMedia path with Chrome's fake microphone; the other side joins voice late.
export async function micScenario({ openTab, check, options }) {
  const { run } = await openTab();
  await run(hostAndJoin, options, 1);
  const r = await run(async () => {
    const S = window.S, ac = new AudioContext(), wait = ms => new Promise(z => setTimeout(z, ms));
    await ac.resume();
    const client = new window.T.Voice({ room: S.rooms[0], ac });
    const ok = await client.start();
    const track = client.mic.getAudioTracks()[0], settings = track.getSettings();
    await wait(1500);
    const t = performance.now();                       // host creates its Voice late: it must call now
    const host = new window.T.Voice({ room: S.host, ac });
    let peak = 0, connectedMs = null;
    while (performance.now() - t < 9000 && peak < 0.3) {
      host.update({ x: 0, y: 1.6, z: 0, yaw: 0 }, new Map([[1, { x: 1, y: 1.6, z: 0 }]]), new Set());
      if (connectedMs === null && client.peers.get(0)?.stream) connectedMs = Math.round(performance.now() - t);
      peak = Math.max(peak, host.level(1));
      await wait(50);
    }
    const pan = +host.peers.get(1).pan.pan.value.toFixed(2);
    client.destroy();
    return { ok, echo: settings.echoCancellation, noise: settings.noiseSuppression, peak: +peak.toFixed(2), connectedMs, pan, stopped: track.readyState };
  });
  check(r.ok && r.echo && r.noise, 'fake microphone with echo cancellation and noise suppression', r);
  check(r.peak > 0.3, 'host hears the fake microphone beep (level)', r.peak);
  check(r.pan > 0.3, 'speaker to the right is panned right', r.pan);
  check(r.stopped === 'ended', 'destroy() releases the microphone');
}

// The public PeerJS signalling server. No microphone, so Chrome keeps local addresses hidden (mDNS).
export async function realScenario({ openTab, check, options }) {
  const { run } = await openTab();
  const t0 = Date.now();
  const made = await run(hostAndJoin, options, 2);
  check(made.ids.join() === '1,2', 'host + 2 clients through 0.peerjs.com (ms)', Date.now() - t0);
  const ch = await run(channelInfo);
  check(ch.state.every(c => c.ordered === false && c.maxRetransmits === 0 && c.state === 'open'), 'state channels open', ch.state[0]);
  const r = await run(async () => {
    const S = window.S, ac = new AudioContext(), wait = ms => new Promise(z => setTimeout(z, ms));
    await ac.resume();
    S.host.sendState({ a: 1 }); S.rooms[0].sendEvent('hi', 1); S.host.sendEvent('yo', 2);
    const voices = [S.host, ...S.rooms].map(room => new window.T.Voice({ room, ac }));
    for (let i = 0; i < 100 && !voices.every(v => [...v.peers.values()].filter(p => p.stream && p.call.peerConnection.connectionState === 'connected').length === 2); i++) await wait(100);
    const out = { state: S.logs[0].some(e => e[0] === 'state'), toHost: S.hostLog.some(e => e[2] === 'hi'), toClient: S.logs[1].some(e => e[2] === 'yo'), calls: voices.map(v => [...v.peers.values()].filter(p => p.call.peerConnection.connectionState === 'connected').length), ice: S.host.peer.options.config.iceServers.length };
    S.host.close();
    await wait(800);
    out.closed = S.logs[0].some(e => e[0] === 'closed');
    return out;
  });
  check(r.state && r.toHost && r.toClient && r.closed, 'state, events, goodbye', r);
  check(r.calls.join() === '2,2,2', 'voice calls connected (silent tracks)', r.calls);
}
