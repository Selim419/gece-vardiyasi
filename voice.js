// Proximity voice. Every pair of players has one PeerJS media call (lower id calls higher).
// Calls carry a silent track until start() swaps the microphone in, so players without a
// microphone still hear everyone and turning the microphone on never renegotiates.
// Per speaker: source -> highpass -> lowpass -> gain -> stereo panner -> out.

const NEAR = 1.5, FAR = 16, FALLOFF = 1.5;
const OPEN_LOW = 20000, OPEN_HIGH = 20, WALL_LOW = 700, WALL_GAIN = 0.7;
const PHONE_HIGH = 300, PHONE_LOW = 3400;
const SMOOTH = 0.08;               // seconds, time constant for every change
const CALL_RETRY = 5000;           // no answer at all
const CALL_SLOW = 20000;           // answered but still not connected

export const distanceGain = d => d <= NEAR ? 1 : d >= FAR ? 0 : ((FAR - d) / (FAR - NEAR)) ** FALLOFF;

export class Voice {
  // blocked(ax, ay, az, bx, by, bz) -> boolean, the same signature as world.js `blocked`.
  constructor({ room, ac, out, blocked, getUserMedia } = {}) {
    this.room = room;
    this.ac = ac;
    this.out = out || ac.destination;
    this.blocked = blocked || (() => false);
    this.getUserMedia = getUserMedia || (c => navigator.mediaDevices.getUserMedia(c));
    this.muted = false;
    this.started = false;
    this.error = '';               // Turkish, set when start() fails
    this.peers = new Map();        // player id -> {call, stream, nodes..., at}
    this.mic = null;
    this._micNodes = null;
    this._starting = null;

    const silent = ac.createMediaStreamDestination();
    if ('channelCount' in silent) silent.channelCount = 1;
    this.silent = silent.stream;

    this._onCall = call => this._incoming(call);
    this._onLeave = p => this._remove(p.id);
    this._onJoin = () => this._sync();   // _sync replaces a call whose peer id changed
    this._onDispose = () => this.destroy();
    room.peer.on('call', this._onCall);
    room.on('join', this._onJoin).on('leave', this._onLeave).on('dispose', this._onDispose);
    this._timer = setInterval(() => this._sync(), 1000);
    this._sync();
  }

  // ---- microphone ----

  start() {
    if (this.destroyed) return Promise.resolve(false);
    if (this.started) return Promise.resolve(true);
    this.ac.resume?.()?.catch?.(() => { });
    this._starting ??= (async () => {
      const wanted = this._wanted = {};
      let stream;
      try {
        stream = await this.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        if (!stream.getAudioTracks().length) throw new Error('no audio track');
      } catch (e) {
        this.error = e?.name === 'NotAllowedError' ? 'Mikrofon izni verilmedi' : 'Mikrofon bulunamadı';
        return false;
      } finally { if (this._wanted === wanted) this._starting = null; }
      if (this._wanted !== wanted || this.destroyed) { for (const t of stream.getTracks()) t.stop(); return false; }
      this.mic = stream;
      this.started = true;
      this.error = '';
      const track = stream.getAudioTracks()[0];
      track.enabled = !this.muted;
      try {
        const source = this.ac.createMediaStreamSource(stream), analyser = this._analyser();
        source.connect(analyser);
        this._micNodes = { source, analyser, data: new Float32Array(analyser.fftSize), level: 0 };
      } catch { }
      for (const s of this.peers.values()) this._feed(s);
      return true;
    })();
    return this._starting;
  }

  stop() {
    this._wanted = null;
    this._starting = null;
    this.started = false;
    const mic = this.mic;
    this.mic = null;
    this._micNodes?.source.disconnect();
    this._micNodes = null;
    for (const s of this.peers.values()) this._feed(s);
    for (const t of mic?.getTracks() ?? []) t.stop();
  }

  setMuted(b) {
    this.muted = !!b;
    for (const t of this.mic?.getAudioTracks() ?? []) t.enabled = !this.muted;
  }

  _local() { return this.mic || this.silent; }

  // Put the current local track on an existing call.
  _feed(s) {
    const track = this._local().getAudioTracks()[0];
    for (const sender of s.call?.peerConnection?.getSenders?.() ?? []) {
      if (sender.track !== track && (!sender.track || sender.track.kind === 'audio')) sender.replaceTrack(track)?.catch?.(e => console.warn('voice: replaceTrack', e));
    }
  }

  // ---- calls ----

  // Make the set of calls match the room: drop strangers, call higher ids, retry dead calls.
  _sync() {
    if (this.destroyed || this.room.closed) return;
    const room = this.room, now = Date.now();
    for (const [id, s] of this.peers) if (!room.players.has(id) || room.peerFor(id) !== s.peerId) this._remove(id);
    for (const id of room.players.keys()) {
      if (id <= room.id) continue;
      const s = this.peers.get(id), state = s?.call?.peerConnection?.connectionState;
      if (s && state !== 'failed' && state !== 'closed' && (state === 'connected' || state === 'disconnected' || now - s.at < (s.stream ? CALL_SLOW : CALL_RETRY))) continue;
      this._remove(id);
      const peerId = room.peerFor(id);
      if (!peerId || room.peer.disconnected) continue;
      let call;
      try { call = room.peer.call(peerId, this._local()); } catch (e) { console.warn('voice: call failed', e); }
      if (call) this._adopt(id, peerId, call);
    }
  }

  _incoming(call) {
    const room = this.room;
    let id = null;
    for (const p of room.players.keys()) if (p < room.id && room.peerFor(p) === call?.peer) id = p;
    // Only players of this room, and only the lower id is allowed to call.
    if (this.destroyed || room.closed || id === null) { try { call.close(); } catch { } return; }
    const old = this.peers.get(id);
    if (old && old.peerId === call.peer && Date.now() - old.at < 1000) { try { call.close(); } catch { } return; }
    this._remove(id);
    this._adopt(id, call.peer, call);
    call.answer(this._local());
    this._feed(this.peers.get(id));
  }

  _adopt(id, peerId, call) {
    const s = { call, peerId, stream: null, at: Date.now(), level: 0 };
    this.peers.set(id, s);
    call.on('stream', stream => { if (this.peers.get(id) === s) this._attach(s, stream); });
    call.on('close', () => { if (this.peers.get(id) === s) this._remove(id); });
    call.on('error', e => console.warn('voice: call error', e?.type || e));
  }

  _analyser() {
    const a = this.ac.createAnalyser();
    a.fftSize = 512;
    return a;
  }

  _attach(s, stream) {
    if (s.stream === stream || !stream.getAudioTracks().length) return;
    this._unwire(s);
    const ac = this.ac;
    s.stream = stream;
    // Chrome gives no Web Audio output for a remote stream unless a media element also holds it.
    if (typeof Audio !== 'undefined') {
      s.element = new Audio();
      s.element.muted = true;
      s.element.srcObject = stream;
      s.element.play()?.catch?.(() => { });
    }
    s.source = ac.createMediaStreamSource(stream);
    s.analyser = this._analyser();
    s.data = new Float32Array(s.analyser.fftSize);
    s.high = ac.createBiquadFilter();
    s.high.type = 'highpass';
    s.high.frequency.value = OPEN_HIGH;
    s.high.Q.value = 0;
    s.low = ac.createBiquadFilter();
    s.low.type = 'lowpass';
    s.low.frequency.value = OPEN_LOW;
    s.low.Q.value = 0;
    s.gain = ac.createGain();
    s.gain.gain.value = 0;         // silent until update() knows where the speaker is
    s.pan = ac.createStereoPanner();
    s.source.connect(s.analyser);
    s.source.connect(s.high).connect(s.low).connect(s.gain).connect(s.pan).connect(this.out);
    s.now = { gain: 0, pan: 0, high: OPEN_HIGH, low: OPEN_LOW };
  }

  _unwire(s) {
    for (const node of [s.source, s.analyser, s.high, s.low, s.gain, s.pan]) node?.disconnect();
    if (s.element) { s.element.pause?.(); s.element.srcObject = null; }
    s.source = s.analyser = s.high = s.low = s.gain = s.pan = s.element = s.now = s.stream = null;
  }

  _remove(id) {
    const s = this.peers.get(id);
    if (!s) return;
    this.peers.delete(id);
    this._unwire(s);
    try { s.call.close(); } catch { }
  }

  // ---- per frame ----

  _set(s, key, param, value, epsilon) {
    if (Math.abs(s.now[key] - value) <= epsilon && !(value === 0 && s.now[key] !== 0)) return;
    s.now[key] = value;
    param.setTargetAtTime(value, this.ac.currentTime, SMOOTH);
  }

  // listener {x,y,z,yaw} (yaw as the camera: forward is -sin, -cos), others Map id -> {x,y,z},
  // phoneIds Set of players on the phone with the listener. Use head height for y.
  update(listener, others, phoneIds) {
    for (const [id, s] of this.peers) {
      if (!s.gain) continue;
      let gain = 0, pan = 0, low = OPEN_LOW, high = OPEN_HIGH;
      const p = others?.get(id);
      if (phoneIds?.has(id)) {
        gain = 1; low = PHONE_LOW; high = PHONE_HIGH;
      } else if (p && listener) {
        const dx = p.x - listener.x, dy = (p.y ?? 0) - (listener.y ?? 0), dz = p.z - listener.z;
        gain = distanceGain(Math.hypot(dx, dy, dz)) || 0;
        const flat = Math.hypot(dx, dz), yaw = listener.yaw || 0;
        if (flat > 1e-3) pan = 0.85 * Math.min(1, flat / 2) * (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / flat || 0;
        if (gain > 0 && this.blocked(listener.x, listener.y ?? 0, listener.z, p.x, p.y ?? 0, p.z)) { low = WALL_LOW; gain *= WALL_GAIN; }
      }
      this._set(s, 'gain', s.gain.gain, gain, 0.005);
      this._set(s, 'pan', s.pan.pan, pan, 0.01);
      this._set(s, 'low', s.low.frequency, low, 1);
      this._set(s, 'high', s.high.frequency, high, 1);
    }
  }

  // 0..1 loudness for the speaking icon; own id gives the microphone level.
  level(id) {
    const s = id === this.room.id ? (this.muted ? null : this._micNodes) : this.peers.get(id);
    if (!s?.analyser) return 0;
    s.analyser.getFloatTimeDomainData(s.data);
    let sum = 0;
    for (const v of s.data) sum += v * v;
    const now = Math.min(1, Math.max(0, Math.sqrt(sum / s.data.length) - 0.01) * 6);
    const t = performance.now(), keep = Math.exp(-(t - (s.levelAt || 0)) / 120);   // fast attack, ~120 ms release
    s.levelAt = t;
    s.level = Math.max(now, s.level * keep + now * (1 - keep));
    return s.level;
  }

  destroy() {
    if (this.destroyed) return;
    this.stop();
    this.destroyed = true;
    clearInterval(this._timer);
    for (const id of [...this.peers.keys()]) this._remove(id);
    this.room.peer.off?.('call', this._onCall);
    this.room.off('join', this._onJoin).off('leave', this._onLeave).off('dispose', this._onDispose);
  }
}
