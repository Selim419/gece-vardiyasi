// In-memory stand-in for PeerJS, only as much of it as net.js uses.
export function fakeNetwork() {
  const peers = new Map(), net = { peers, log: [] };
  const later = fn => setImmediate(fn);
  class Emitter {
    constructor() { this.h = {}; }
    on(n, f) { (this.h[n] ??= []).push(f); return this; }
    off(n, f) { this.h[n] = (this.h[n] || []).filter(x => x !== f); }
    emit(n, ...a) { for (const f of [...this.h[n] || []]) f(...a); }
  }
  class Channel {
    constructor(opts) { Object.assign(this, opts); this.readyState = 'open'; this.bufferedAmount = 0; this.other = null; this.sent = 0; }
    send(d) { this.sent++; const o = this.other; if (o && !this.frozen) later(() => o.onmessage?.({ data: d })); }
    close() { this.readyState = 'closed'; }
  }
  class Conn extends Emitter {
    constructor(owner, peer, serialization) {
      super(); this.owner = owner; this.peer = peer; this.serialization = serialization; this.open = false; this.channels = {};
      this.peerConnection = { connectionState: 'connected', addEventListener() { }, createDataChannel: (label, o) => {
        const c = this.channels[o.id] = new Channel(o), mate = this.other?.channels[o.id];
        if (mate) { c.other = mate; mate.other = c; }
        return c;
      } };
    }
    send(d) { if (this.frozen) return; later(() => this.other.open && this.other.emit('data', d)); }
    close() {
      if (this.closed) return; this.closed = true; this.open = false; this.emit('close');
      const o = this.other; if (!this.frozen) later(() => o?.close());
    }
    // Simulate a machine that vanished without a word.
    freeze() { this.frozen = true; for (const c of Object.values(this.channels)) c.frozen = true; }
  }
  class Peer extends Emitter {
    constructor(id) {
      super(); this.id = id; this.conns = []; this.disconnected = false; this.destroyed = false; net.log.push(id);
      later(() => {
        if (net.takeNext > 0) { net.takeNext--; return this.emit('error', { type: 'unavailable-id' }); }
        if (peers.has(id)) return this.emit('error', { type: 'unavailable-id' });
        peers.set(id, this); this.emit('open', id);
      });
    }
    connect(target, o) {
      const a = new Conn(this, target, o.serialization); this.conns.push(a); net.last = a;
      later(() => {
        const host = peers.get(target);
        if (!host) return this.emit('error', { type: 'peer-unavailable' });
        const b = new Conn(host, this.id, o.serialization); a.other = b; b.other = a; host.conns.push(b);
        host.emit('connection', b);
        for (const [id, c] of Object.entries(a.channels)) { const m = b.channels[id]; if (m) { c.other = m; m.other = c; } }
        later(() => { a.open = b.open = true; b.emit('open'); a.emit('open'); });
      });
      return a;
    }
    disconnect() { this.disconnected = true; this.emit('disconnected'); }
    reconnect() { this.disconnected = false; this.reconnects = (this.reconnects || 0) + 1; later(() => this.emit('open', this.id)); }
    destroy() { if (this.destroyed) return; this.destroyed = true; peers.delete(this.id); for (const c of this.conns) c.close(); }
  }
  net.Peer = Peer;
  return net;
}
