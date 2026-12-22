// Peer-to-peer rooms over PeerJS: star topology, the host (id 0) in the middle.
// Every client link has two channels: the PeerJS connection (reliable, ordered) for events and
// control, and a negotiated RTCDataChannel (unordered, no retransmits) for state.
// Everything that arrives from the network is treated as hostile.

export const PROTOCOL = 1;
const PREFIX = 'gecev1-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PEER_ID = /^gecev1-[A-Za-z0-9-]{1,48}$/;
const KIND = /^[A-Za-z0-9_.:-]{1,32}$/;
const MAX_BYTES = 65536, MAX_DEPTH = 16, MAX_NODES = 20000;
const STATE_CHANNEL_ID = 101, STATE_BACKLOG = 16384;
const PING_EVERY = 2000, SILENCE = 8000, HELLO_TIMEOUT = 8000, JOIN_TIMEOUT = 15000;

const MSG = {
  badCode: 'Geçersiz oda kodu',
  noRoom: 'Oda bulunamadı',
  full: 'Oda dolu',
  timeout: 'Bağlantı zaman aşımına uğradı',
  version: 'Oyun sürümü uyuşmuyor, sayfayı yenileyin',
  server: 'Eşleştirme sunucusuna ulaşılamadı',
  support: 'Tarayıcınız çevrimiçi oyunu desteklemiyor',
  left: 'Oda sahibi oyundan ayrıldı',
  lost: 'Oda sahibiyle bağlantı koptu',
  kicked: 'Odadan çıkarıldınız',
  self: 'Odadan ayrıldınız',
};

const encoder = new TextEncoder();

function randomChars(n, alphabet) {
  const out = [], limit = 256 - (256 % alphabet.length), buf = new Uint8Array(n * 2);
  while (out.length < n) {
    crypto.getRandomValues(buf);
    for (const b of buf) if (b < limit && out.length < n) out.push(alphabet[b % alphabet.length]);
  }
  return out.join('');
}

export const makeCode = () => randomChars(6, ALPHABET);

const cleanCode = code => String(code ?? '').toUpperCase().replace(/[\s-]/g, '');

function cleanName(name) {
  const s = typeof name === 'string' ? name.slice(0, 200) : '';
  const t = [...s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, '').trim()].slice(0, 16).join('').trim();
  return t || 'Oyuncu';
}

// Copies parsed JSON, dropping prototype keys and rejecting absurd shapes.
function scrub(value, depth, budget) {
  if (++budget.n > MAX_NODES || depth > MAX_DEPTH) throw new Error('too big');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new Error('number'); return value; }
  if (Array.isArray(value)) return value.map(v => scrub(v, depth + 1, budget));
  const out = {};
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = scrub(value[key], depth + 1, budget);
  }
  return out;
}

const tooBig = s => s.length > MAX_BYTES || (s.length * 3 > MAX_BYTES && encoder.encode(s).length > MAX_BYTES);

// String from the wire -> clean plain object, or null.
function decode(raw) {
  if (typeof raw !== 'string' || tooBig(raw)) return null;
  try {
    const m = scrub(JSON.parse(raw), 0, { n: 0 });
    return m && typeof m === 'object' && !Array.isArray(m) ? m : null;
  } catch { return null; }
}

function encode(message) {
  try {
    const s = JSON.stringify(message);
    if (!tooBig(s)) return s;
    console.warn('net: message over 64 KB dropped', message.t, message.k ?? '');
  } catch (e) { console.warn('net: message is not JSON', e); }
  return null;
}

function cleanLook(look) {
  if (!look || typeof look !== 'object' || Array.isArray(look)) return {};
  try {
    const s = JSON.stringify(look);
    return s.length > 1024 ? {} : scrub(JSON.parse(s), 0, { n: 0 });
  } catch { return {}; }
}

const validKind = k => typeof k === 'string' && KIND.test(k) && !(k in Object.prototype) && k !== 'prototype';

// Token bucket.
function bucket(rate, burst) {
  let tokens = burst, at = Date.now();
  return (cost = 1) => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + (now - at) * rate / 1000);
    at = now;
    if (tokens < cost) return false;
    tokens -= cost;
    return true;
  };
}

let peerLoading = null;
function loadPeer(Peer) {
  if (Peer) return Promise.resolve(Peer);
  if (globalThis.Peer) return Promise.resolve(globalThis.Peer);
  if (typeof document === 'undefined') return Promise.reject(new Error(MSG.support));
  peerLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./lib/peerjs/peerjs.min.js', import.meta.url).href;
    script.onload = () => globalThis.Peer ? resolve(globalThis.Peer) : reject(new Error(MSG.support));
    script.onerror = () => { peerLoading = null; script.remove(); reject(new Error(MSG.support)); };
    document.head.append(script);
  });
  return peerLoading;
}

function openPeer(Peer, id, options) {
  return new Promise((resolve, reject) => {
    let peer;
    const fail = type => {
      clearTimeout(timer);
      try { peer?.destroy(); } catch { }
      reject(Object.assign(new Error(type === 'browser-incompatible' ? MSG.support : MSG.server), { type }));
    };
    const timer = setTimeout(() => fail('timeout'), JOIN_TIMEOUT);
    const onError = e => fail(e?.type);
    try { peer = new Peer(id, { debug: 0, ...options }); } catch { return fail('browser-incompatible'); }
    peer.on('error', onError);
    peer.on('open', () => {
      if (timer === null) return;
      clearTimeout(timer);
      peer.off?.('error', onError);
      resolve(peer);
    });
  });
}

// One network connection to one other machine.
class Link {
  constructor(conn, fromHost) {
    this.conn = conn;
    this.id = null;              // player id once joined
    this.seqIn = 0;
    this.seen = Date.now();
    this.bad = 0;
    this.dropped = 0;
    this.lagAt = 0;
    this.dead = false;
    this.state = null;
    // A client trusts the host further than the host trusts a client.
    this.allowState = fromHost ? bucket(150, 300) : bucket(80, 160);
    this.allowEvent = fromHost ? bucket(300, 1000) : bucket(40, 80);
    this.allowBytes = fromHost ? bucket(2e6, 4e6) : bucket(256e3, 512e3);
  }
  openState(onMessage) {
    try {
      this.state = this.conn.peerConnection.createDataChannel('gv-state',
        { negotiated: true, id: STATE_CHANNEL_ID, ordered: false, maxRetransmits: 0 });
      this.state.onmessage = e => onMessage(e.data);
    } catch (e) { console.warn('net: no state channel', e); }
  }
  send(text) {
    if (text === null || this.dead || !this.conn.open) return false;
    try { this.conn.send(text); return true; } catch { return false; }
  }
  sendStateNow(text) {
    const c = this.state;
    if (this.dead || !c || c.readyState !== 'open' || c.bufferedAmount > STATE_BACKLOG) return false;
    try { c.send(text); return true; } catch { return false; }
  }
  close() {
    this.dead = true;
    try { this.state?.close(); } catch { }
    try { this.conn.close(); } catch { }
  }
}

export class Room {
  constructor(peer, isHost, code) {
    this.peer = peer;
    this.isHost = isHost;
    this.code = code;
    this.id = isHost ? 0 : -1;
    this.max = 4;
    this.players = new Map();
    this.lag = null;              // test hook: {ms, loss}
    this.closed = false;
    this.clientKinds = null;      // host: Set of event kinds clients may send (null = any well-formed)
    this.stats = { stateSkipped: 0, stateOld: 0, rejected: 0 };
    this._handlers = new Map();
    this._peerIds = new Map();    // player id -> PeerJS id
    this._links = new Set();
    this._seq = 0;
    this._retry = 0;
    this._last = Date.now();
    this._lastPing = 0;
    this._ticker = setInterval(() => this._tick(), 500);
    this._unload = () => this.close();
    globalThis.addEventListener?.('pagehide', this._unload);
    this._keepSignalling();
  }

  on(name, fn) {
    if (!this._handlers.has(name)) this._handlers.set(name, new Set());
    this._handlers.get(name).add(fn);
    return this;
  }
  off(name, fn) { this._handlers.get(name)?.delete(fn); return this; }
  _emit(name, ...args) {
    for (const fn of [...this._handlers.get(name) ?? []]) {
      try { fn(...args); } catch (e) { console.error(e); }
    }
  }

  peerFor(id) { return id === this.id ? this.peer.id : this._peerIds.get(id) ?? null; }

  // ---- hosting and joining ----

  static async host({ name, look, max = 4, Peer, peerOptions, clientKinds } = {}) {
    const P = await loadPeer(Peer);
    let peer, code;
    for (let attempt = 0; ; attempt++) {
      code = makeCode();
      try { peer = await openPeer(P, PREFIX + code, peerOptions); break; } catch (e) {
        if (e.type !== 'unavailable-id' || attempt >= 4) throw new Error(e.message);
      }
    }
    const room = new Room(peer, true, code);
    room.max = Math.max(1, Math.min(4, max | 0 || 4));
    room.clientKinds = clientKinds ? new Set(clientKinds) : null;
    room.players.set(0, { id: 0, name: cleanName(name), look: cleanLook(look), ping: 0 });
    peer.on('connection', conn => room._accept(conn));
    return room;
  }

  static async join({ code, name, look, Peer, peerOptions } = {}) {
    const wanted = cleanCode(code);
    if (wanted.length !== 6 || [...wanted].some(c => !ALPHABET.includes(c))) throw new Error(MSG.badCode);
    const P = await loadPeer(Peer);
    const peer = await openPeer(P, PREFIX + 'c-' + randomChars(16, ALPHABET), peerOptions).catch(e => { throw new Error(e.message); });
    const room = new Room(peer, false, wanted);
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = message => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        room._shutdown(null);
        reject(new Error(message));
      };
      const timer = setTimeout(() => fail(MSG.timeout), JOIN_TIMEOUT);
      peer.on('error', e => { if (e?.type === 'peer-unavailable') fail(MSG.noRoom); else if (e?.type === 'webrtc') fail(MSG.timeout); });

      let conn;
      try { conn = peer.connect(PREFIX + wanted, { reliable: true, serialization: 'raw' }); } catch { }
      if (!conn) return fail(MSG.server);
      const link = new Link(conn, true);
      link.id = 0;
      room._links.add(link);
      let queue = [];             // holds messages until the caller has had a chance to subscribe

      const welcome = m => {
        if (m.v !== PROTOCOL) return fail(MSG.version);
        if (!Number.isInteger(m.id) || m.id < 1 || m.id > 3 || !Array.isArray(m.players)) return fail(MSG.lost);
        room.id = m.id;
        for (const p of m.players.slice(0, 4)) room._addPlayer(p);
        if (!room.players.has(0) || !room.players.has(m.id)) return fail(MSG.lost);
        settled = true;
        clearTimeout(timer);
        const existing = [...room.players.values()].filter(p => p.id !== room.id);
        setTimeout(() => {
          const held = queue;
          queue = null;
          if (room.closed) return;
          for (const p of existing) if (room.players.get(p.id) === p) room._emit('join', p);
          for (const [isState, data] of held) room._fromHost(link, data, isState);
        }, 0);
        resolve(room);
      };

      const receive = isState => data => {
        if (link.dead || room.closed) return;
        link.seen = Date.now();
        if (!settled) {
          if (isState) return;
          const m = decode(data);
          if (m?.t === 'welcome') welcome(m);
          else if (m?.t === 'reject') fail(m.why === 'full' ? MSG.full : m.why === 'version' ? MSG.version : MSG.noRoom);
        } else if (queue) { if (queue.length < 500) queue.push([isState, data]); }
        else room._fromHost(link, data, isState);
      };

      link.openState(receive(true));
      conn.on('data', receive(false));
      conn.on('open', () => link.send(encode({ t: 'hello', v: PROTOCOL, name: cleanName(name), look: cleanLook(look) })));
      const gone = () => { if (!settled) fail(MSG.noRoom); else room._shutdown(MSG.lost); };
      conn.on('close', gone);
      conn.on('error', () => { if (!settled) fail(MSG.timeout); });
      room._watch(link, gone);
    });
  }

  _watch(link, gone) {
    const pc = link.conn.peerConnection;
    pc?.addEventListener?.('connectionstatechange', () => {
      if (!link.dead && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) gone();
    });
  }

  _addPlayer(p) {
    if (!p || !Number.isInteger(p.id) || p.id < 0 || p.id > 3 || typeof p.peer !== 'string' || !PEER_ID.test(p.peer)) return null;
    const player = { id: p.id, name: cleanName(p.name), look: cleanLook(p.look), ping: 0 };
    this.players.set(p.id, player);
    this._peerIds.set(p.id, p.peer);
    return player;
  }

  _describe(id) {
    const p = this.players.get(id);
    return { id, name: p.name, look: p.look, peer: this.peerFor(id) };
  }

  // ---- host side ----

  _accept(conn) {
    let waiting = 0;
    for (const l of this._links) {
      if (l.id === null) waiting++;
      if (l.conn.peer === conn.peer) this._drop(l);    // one link per machine
    }
    if (this.closed || waiting >= 6 || conn.serialization !== 'raw' || !PEER_ID.test(conn.peer)) {
      try { conn.close(); } catch { }
      return;
    }
    const link = new Link(conn, false);
    link.born = Date.now();
    this._links.add(link);
    link.openState(data => this._fromClient(link, data, true));
    conn.on('data', data => this._fromClient(link, data, false));
    conn.on('close', () => this._drop(link));
    conn.on('error', () => { });
    this._watch(link, () => this._drop(link));
  }

  _refuse(link, why) {
    link.send(encode({ t: 'reject', why }));
    link.refused = true;
    setTimeout(() => this._drop(link), 1000);
  }

  _hello(link, m) {
    if (m.v !== PROTOCOL) return this._refuse(link, 'version');
    let id = 1;
    while (id < this.max && this.players.has(id)) id++;
    if (id >= this.max) return this._refuse(link, 'full');
    link.id = id;
    const player = { id, name: cleanName(m.name), look: cleanLook(m.look), ping: 0 };
    this.players.set(id, player);
    this._peerIds.set(id, link.conn.peer);
    this._reliable(link, { t: 'welcome', v: PROTOCOL, id, players: [...this.players.keys()].map(i => this._describe(i)) });
    for (const l of this._links) if (l !== link && l.id !== null) this._reliable(l, { t: 'join', p: this._describe(id) });
    this._emit('join', player);
  }

  _fromClient(link, raw, isState) {
    if (link.dead || this.closed || link.refused) return;
    const size = typeof raw === 'string' ? raw.length : MAX_BYTES;
    // Excess state is simply dropped (it can burst after a stall); excess events count towards a kick.
    if (!link.allowBytes(size) || (isState && !link.allowState())) { this.stats.rejected++; return; }
    if (!isState && !link.allowEvent()) return this._flood(link);
    const m = decode(raw);
    if (!m) return this._bad(link);
    link.seen = Date.now();
    if (isState) return this._takeState(link, m, link.id);
    if (link.id === null) return m.t === 'hello' ? this._hello(link, m) : this._bad(link);
    // The sender's identity comes from the link, never from the message.
    if (m.t === 'ev') {
      if (!validKind(m.k) || (this.clientKinds && !this.clientKinds.has(m.k))) return this._bad(link);
      this._emit('event', link.id, m.k, m.d ?? null);
    } else if (m.t === 'pong') {
      const rtt = Date.now() - m.n;
      if (rtt >= 0 && rtt < 60000) { this.players.get(link.id).ping = Math.round(rtt); this._emit('ping', this.players); }
    } else if (m.t === 'bye') this._drop(link);
    else this._bad(link);        // includes welcome/join/leave/ping: only the host may send those
  }

  _bad(link) {
    this.stats.rejected++;
    if (++link.bad > 50) this._kickLink(link);
  }
  _flood(link) {
    this.stats.rejected++;
    if (++link.dropped > 500 && !link.refused) this._kickLink(link);
  }
  _kickLink(link) {
    link.send(encode({ t: 'bye', why: 'kick' }));
    link.refused = true;
    setTimeout(() => this._drop(link), 300);
  }
  kick(id) {
    for (const l of this._links) if (this.isHost && l.id === id) this._kickLink(l);
  }

  _drop(link) {
    if (!this._links.delete(link)) return;
    link.close();
    const player = link.id === null ? null : this.players.get(link.id);
    if (!player || !this.isHost) return;
    this.players.delete(link.id);
    this._peerIds.delete(link.id);
    for (const l of this._links) if (l.id !== null) this._reliable(l, { t: 'leave', id: link.id });
    this._emit('leave', player);
  }

  // ---- client side ----

  _fromHost(link, raw, isState) {
    if (link.dead || this.closed) return;
    const size = typeof raw === 'string' ? raw.length : MAX_BYTES;
    if (!link.allowBytes(size) || !(isState ? link.allowState() : link.allowEvent())) { this.stats.rejected++; return; }
    const m = decode(raw);
    if (!m) { this.stats.rejected++; return; }
    if (isState) return this._takeState(link, m, 0);
    if (m.t === 'ev') {
      if (validKind(m.k)) this._emit('event', 0, m.k, m.d ?? null);
    } else if (m.t === 'ping') {
      this._reliable(link, { t: 'pong', n: m.n });
      if (Array.isArray(m.l)) {
        for (const e of m.l.slice(0, 4)) {
          const p = Array.isArray(e) && this.players.get(e[0]);
          if (p && Number.isFinite(e[1]) && e[1] >= 0) p.ping = Math.round(e[1]);
        }
        this._emit('ping', this.players);
      }
    } else if (m.t === 'join') {
      if (m.p?.id === this.id || this.players.has(m.p?.id)) return;
      const player = this._addPlayer(m.p);
      if (player) this._emit('join', player);
    } else if (m.t === 'leave') {
      const player = this.players.get(m.id);
      if (!player || m.id === this.id || m.id === 0) return;
      this.players.delete(m.id);
      this._peerIds.delete(m.id);
      this._emit('leave', player);
    } else if (m.t === 'bye') this._shutdown(m.why === 'kick' ? MSG.kicked : MSG.left);
  }

  _takeState(link, m, from) {
    if (from === null || !Number.isSafeInteger(m.s) || !m.d || typeof m.d !== 'object') return;
    if (m.s <= link.seqIn) { this.stats.stateOld++; return; }
    link.seqIn = m.s;
    this._emit('state', from, m.d);
  }

  // ---- sending ----

  // Reliable path. With the lag hook the queue stays first in, first out.
  _reliable(link, message) {
    const text = encode(message);
    if (text === null) return false;
    const now = Date.now();
    if (!this.lag?.ms && link.lagAt <= now) return link.send(text);
    link.lagAt = Math.max(link.lagAt, now + (this.lag?.ms || 0));
    setTimeout(() => link.send(text), link.lagAt - now);
    return true;
  }

  sendState(obj) {
    if (this.closed || !obj || typeof obj !== 'object') return false;
    const text = encode({ s: ++this._seq, d: obj });
    if (text === null) return false;
    for (const link of this._links) {
      if (link.id === null) continue;
      const send = () => { if (!link.sendStateNow(text)) this.stats.stateSkipped++; };
      if (!this.lag) send();
      else if (Math.random() >= (this.lag.loss || 0)) setTimeout(send, this.lag.ms || 0);
    }
    return true;
  }

  sendEvent(kind, data = null, to) {
    if (this.closed || !validKind(kind)) return false;
    let sent = false;
    for (const link of this._links) {
      if (link.id === null || (this.isHost && to !== undefined && to !== null && link.id !== to)) continue;
      sent = this._reliable(link, { t: 'ev', k: kind, d: data }) || sent;
    }
    return sent;
  }

  // ---- upkeep ----

  _tick() {
    const now = Date.now();
    // If this page itself was frozen, the silence is ours, not the other side's.
    const stalled = now - this._last > 4000;
    this._last = now;
    const ping = now - this._lastPing >= PING_EVERY;
    if (ping) this._lastPing = now;
    const list = ping && this.isHost ? [...this.players.values()].map(p => [p.id, p.ping]) : null;
    for (const link of [...this._links]) {
      if (stalled) link.seen = now;
      link.dropped = Math.max(0, link.dropped - 20);
      if (this.isHost) {
        if (link.id === null) { if (now - link.born > HELLO_TIMEOUT) this._drop(link); }
        else if (now - link.seen > SILENCE) this._drop(link);
        else if (ping) this._reliable(link, { t: 'ping', n: now, l: list });
      } else if (this.players.size && now - link.seen > SILENCE) this._shutdown(MSG.lost);
    }
  }

  // Losing the signalling server does not end a game: data channels keep working.
  _keepSignalling() {
    this.peer.on('error', () => { });
    this.peer.on('open', () => { this._retry = 0; });
    this.peer.on('disconnected', () => {
      if (this.closed || this._reconnect) return;
      const delay = Math.min(15000, 1000 * 2 ** this._retry++);
      this._reconnect = setTimeout(() => {
        this._reconnect = null;
        if (this.closed || this.peer.destroyed || !this.peer.disconnected) return;
        try { this.peer.reconnect(); } catch (e) { console.warn('net: reconnect failed', e); }
      }, delay);
    });
  }

  close() { this._shutdown(null); }

  _shutdown(reason) {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this._ticker);
    clearTimeout(this._reconnect);
    globalThis.removeEventListener?.('pagehide', this._unload);
    const links = [...this._links];
    for (const link of links) link.send(encode({ t: 'bye' }));
    this._links.clear();
    const peer = this.peer;
    // Give the goodbye a moment to leave before tearing the connection down.
    setTimeout(() => {
      for (const link of links) link.close();
      try { peer.destroy(); } catch { }
    }, reason === null ? 250 : 0);
    this._emit('dispose');
    if (reason !== null) this._emit('closed', reason);
  }
}
