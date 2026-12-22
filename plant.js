// Rules of the plant. No graphics here, so shifts can be simulated in node.
export const SHIFTS = [ // quota in lira, mean seconds between faults, which faults can happen
  { quota: 300, gap: 42, kinds: ['leak', 'fuse'] }, { quota: 480, gap: 34, kinds: ['leak', 'fuse', 'fire'] }, { quota: 600, gap: 29, kinds: ['leak', 'fuse', 'fire', 'order'] },
  { quota: 650, gap: 25, kinds: ['leak', 'fuse', 'fire', 'order', 'leak'] }, { quota: 700, gap: 21, kinds: ['leak', 'fuse', 'fire', 'order', 'leak', 'fire'] },
  { quota: 850, gap: 24, kinds: ['leak', 'fuse', 'fire', 'order'] }, { quota: 1100, gap: 22, kinds: ['leak', 'fuse', 'fire', 'order', 'leak'] }]; // the last two need fusion
export const FUSION_FROM = 3; // shift index that opens the tokamak hall
export const LENGTH = 300, ROD_COST = 30, HOT = 550, DANGER = 700;
export const UPGRADES = [['rods', 'Uzun ömürlü yakıt', 'Çubuklar yüzde 50 geç tükenir', 500], ['pump', 'Güçlü pompa', 'Soğutma yüzde 25 artar', 550], ['suit', 'Kurşun önlük', 'Radyasyonu yarı yarıya alırsın', 350], ['wrench', 'İyi anahtar', 'Tamir iki kat hızlı', 400], ['shell', 'Çelik kılıf', 'Çubuklar darbeye dayanır', 450], ['tea', 'Demli çay', 'Cemal daha hızlı ve dikkatli', 300]];
export class Plant {
  constructor(shift = 0, up = {}, rnd = Math.random, crew = 1) {
    Object.assign(this, { shift, up, rnd, t: 0, ctrl: 0, pump: 2, temp: 60, P: 0, out: 0, gross: 0, water: 1, core: 100, main: true, demand: 420, want: 420, money: 0, spent: 0, over: 0, order: null, ring: 0, crew, fusOut: 0, fusDraw: 0, flushed: 0, lock: 0, ev: [], end: null, bins: 0 });
    this.slots = Array.from({ length: 9 }, (_, i) => i < 6 ? { life: .55 + rnd() * .45 } : null); this.fuses = Array(6).fill(true); this.leaks = Array(6).fill(false); this.fires = Array(4).fill(0); this.next = 34; this.dem = 40; this.last = '';
  }
  get cfg() { const c = SHIFTS[this.shift], k = this.crew - 1; return { ...c, quota: Math.round(c.quota * (1 + .3 * k) / 10) * 10, gap: c.gap / (1 + .28 * k) }; } get power() { return this.main && this.fuses.every(Boolean); } get net() { return this.money - this.spent; }
  emit(k, v) { this.ev.push([k, v]); }
  blow(n = 1) { for (let i = 0; i < n; i++) { const ok = this.fuses.map((f, j) => f ? j : -1).filter(j => j >= 0); if (ok.length) this.fuses[ok[this.rnd() * ok.length | 0]] = false; } if (this.main) { this.main = false; this.ctrl = Math.min(this.ctrl, 4); this.emit('dark'); }}
  scram() { this.ctrl = 0; this.lock = 12; this.emit('scram'); }
  setCtrl(d) { if (!this.power) return false; if (d > 0 && this.lock > 0) return false; this.ctrl = Math.max(0, Math.min(10, this.ctrl + d)); return true; }
  setPump(d) { if (!this.power) return false; this.pump = Math.max(1, Math.min(5, this.pump + d)); return true; }
  lever() { if (this.fuses.every(Boolean)) { this.main = true; this.emit('light'); return true; } this.emit('spark'); return false; }
  answer() { if (this.ring <= 0) return false; this.ring = 0; this.order = { t: 50, mw: 700 + Math.round(this.rnd() * 3) * 50 }; this.emit('order', this.order.mw); return true; }
  flush() { if (this.flushed > 0) return false; this.flushed = 60; this.temp = Math.max(60, this.temp - 280); this.water = Math.max(.25, this.water - .35); this.emit('flush'); return true; }
  buyRod() { this.spent += ROD_COST; }
  boom(near) { this.core -= near ? 14 : 4; this.emit('boom'); if (this.rnd() < .5) this.blow(); }
  fault(kind) { const free = (a, f) => a.map((v, i) => f(v) ? i : -1).filter(i => i >= 0), pick = a => a[this.rnd() * a.length | 0];
    if (kind === 'leak') { const i = pick(free(this.leaks, v => !v)); if (i !== undefined) { this.leaks[i] = true; this.emit('leak', i); } } else if (kind === 'fuse') this.blow(this.shift > 1 && this.rnd() < .4 ? 2 : 1); else if (kind === 'fire') { const i = pick(free(this.fires, v => !v)); if (i !== undefined) { this.fires[i] = .35; this.emit('fire', i); } } else if (kind === 'order' && !this.order && !this.ring) { this.ring = 18; this.emit('ring'); } }
  get faults() { return this.leaks.filter(Boolean).length + this.fires.filter(Boolean).length + (this.power ? 0 : 1); }
  snapshot() { const o = {}; for (const k in this) if (!['up', 'rnd', 'ev'].includes(k)) o[k] = typeof this[k] === 'number' ? Math.round(this[k] * 1000) / 1000 : this[k]; return o; }
  restore(s) { for (const k in s) if (Object.hasOwn(this, k) && !['up', 'rnd', 'ev'].includes(k)) this[k] = s[k]; }
  step(dt) {
    if (this.end) return; this.t += dt; this.flushed = Math.max(0, this.flushed - dt); this.lock = Math.max(0, this.lock - dt); const u = this.up;
    let r = 0; for (const s of this.slots) if (s) { if (s.life > 0) r += .5 + .5 * s.life; const was = s.life; s.life = Math.max(0, s.life - dt * (this.P / 1000) / (u.rods ? 210 : 140)); if (was > 0 && !s.life) this.emit('dead'); }
    const goal = 1150 * r / 9 * (this.ctrl / 10); this.P += (goal - this.P) * Math.min(1, dt / (this.ctrl ? 4 : 1.4)); const heat = Math.max(this.P, this.temp > 120 ? 45 : 0);
    const n = this.leaks.filter(Boolean).length; this.water = Math.max(0, Math.min(1, this.water + dt * (n ? -.012 * n : .03))); const flow = (this.power ? .35 + .2 * this.pump : .16) * (u.pump ? 1.25 : 1) * (.15 + .85 * this.water);
    this.temp += dt * (heat * .021 - flow * .046 * (this.temp - 40)); if (this.temp > DANGER) this.core -= dt * (this.temp - DANGER) * .016;
    this.gross = this.power ? this.P * Math.max(0, Math.min(1, (this.temp - 120) / 130)) : 0; this.out = Math.max(0, this.gross - this.fusDraw);
    if ((this.dem -= dt) < 0) { this.dem = 38 + this.rnd() * 25; this.want = 380 + this.shift * 25 + this.rnd() * 300; } const target = this.order ? this.order.mw : this.want; this.demand += (target - this.demand) * Math.min(1, dt / 6); if (this.order && (this.order.t -= dt) < 0) { this.order = null; this.emit('orderEnd'); }
    this.money += Math.min(this.out, this.demand) * dt * .0088 * (this.order ? 2 : 1) + this.fusOut * dt * .006; this.over = this.out > this.demand * 1.3 + 50 ? this.over + dt : Math.max(0, this.over - dt); if (this.over > 26) { this.over = 0; this.emit('overload'); this.blow(); }
    if (this.ring > 0 && (this.ring -= dt) <= 0) { this.ring = 0; this.emit('missed'); }
    this.fires.forEach((f, i) => { if (f) { this.fires[i] = f = Math.min(1, f + dt * .018); if (f === 1) { this.core -= dt * .35; if (this.rnd() < dt * .03) this.blow(); } } });
    if (this.t < LENGTH - 15 && (this.next -= dt) < 0) { if (this.faults > 2 + this.crew * .5) this.next = 6; else { let k; do k = this.cfg.kinds[this.rnd() * this.cfg.kinds.length | 0]; while (k === this.last && this.rnd() < .7); this.last = k; this.fault(k); this.next = this.cfg.gap * (.7 + this.rnd() * .6); } }
    if (this.core <= 0) { this.core = 0; this.end = 'meltdown'; } else if (this.t >= LENGTH) this.end = this.net >= this.cfg.quota ? 'win' : 'poor';
  }
}
