// Rules of the tokamak hall. No graphics here, so it can be simulated in node (tests/fusion.mjs).
// Fusion never runs away: it needs outside heating, and when control is lost the plasma
// touches the wall and goes out. The only damage is burnt wall tiles.
export const STAGES = ['off', 'vacuum', 'cooling', 'fuel', 'heating', 'burning', 'quenched'];
export const TUNE = {
  tick: 1 / 60,                         // internal fixed step, so results do not depend on the caller's dt
  pumpTime: 20, coolRate: 8.2,         // s to full vacuum, K/s while cooling down
  coolVacuum: .7,                       // cryo only starts above this vacuum
  warmRate: 1, quenchK: 9,              // cold magnets without power: K/s, loss limit (5 s grace)
  drawBase: 200, drawStep: 50,          // MW taken while heating: base + step * heater (250..450)
  heatPer: 30, alpha: 60, ignite: 100,  // million C per heater step, self-heating while burning, ignition point
  heatTau: 14, burnTau: 5, flameout: 75,
  noise: 20, noiseTau: 12,              // plasma temperature wander
  outMax: 1500, fuelTime: 150, soloFuelTime: 230,   // MW at best, s of burn per capsule pair
  gain: .6, damp: 1.7, push: .05,       // coil/gust force, drift damping, instability (pushes away from centre)
  gust: .27, gustTau: 9, gustMax: .85,  // gust standard deviation, correlation time, limit
  soloGust: .85, perPlayer: .15, hot: 190,   // extra gust per extra player, overheating makes gusts stronger above this
  burnAt: .65, burnRate: .06,           // drift where the wall burns, tile health lost per s at the limit
  hit: .55, hitSide: .3, minTile: .5,   // quench damage (nearest tile, neighbours), tile health needed to ignite
  lockout: 6, nudge: .25,               // s locked after a quench, largest coil change per action
};
const T = TUNE;
const KEYS = ['players', 'stage', 'pumpOn', 'cryoOn', 'vacuum', 'magnetTemp', 'fuel', 'capsules', 'plasmaTemp', 'density', 'drift', 'vel', 'wind', 'noise', 'coils', 'heater', 'tiles', 'out', 'draw', 'time', 'held', 'why', 'lock', 'powered', 'wasReady', 'burnCd', 'acc'];
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const copy = v => Array.isArray(v) ? v.slice() : v && typeof v === 'object' ? { ...v } : v;

export class Tokamak {
  constructor({ players = 1, rnd = Math.random } = {}) {
    this.rnd = rnd; this.ev = [];
    Object.assign(this, { players: clamp(players | 0, 1, 4), stage: 'off', pumpOn: false, cryoOn: false, vacuum: 0, magnetTemp: 300, fuel: 0, capsules: { d: false, t: false }, plasmaTemp: 0, density: 0, drift: [0, 0], vel: [0, 0], wind: [0, 0], noise: 0, coils: [0, 0], heater: 0, tiles: Array(12).fill(1), out: 0, draw: 0, time: 0, held: 0, why: '', lock: 0, powered: true, wasReady: false, burnCd: 0, acc: 0 });
  }
  emit(k, v) { this.ev.push([k, v]); }
  get damaged() { return this.tiles.map((h, i) => h < T.minTile ? i : -1).filter(i => i >= 0); }
  get nearTile() { return (Math.round(Math.atan2(this.drift[1], this.drift[0]) / (Math.PI / 6)) + 12) % 12; }

  step(dt, gridOK = true) {
    if (!(dt > 0)) return;
    this.powered = !!gridOK; this.acc += Math.min(dt, 1);
    while (this.acc >= T.tick - 1e-9) { this.acc -= T.tick; this.tick(T.tick); }
  }
  tick(dt) {
    const on = this.powered; this.time += dt; this.lock = Math.max(0, this.lock - dt); this.burnCd = Math.max(0, this.burnCd - dt);
    if (this.stage !== 'burning') this.vacuum = clamp(this.vacuum + dt * (this.pumpOn && on ? 1 / T.pumpTime : this.pumpOn || this.vacuum ? -.004 : 0), 0, 1);
    if (this.cryoOn && on) this.magnetTemp = Math.max(4, this.magnetTemp - T.coolRate * dt);
    else this.magnetTemp = Math.min(300, this.magnetTemp + dt * (this.magnetTemp < 20 ? T.warmRate : 3));
    if (this.stage === 'burning') this.burn(dt); else this.idle(dt);
  }
  idle(dt) {
    const on = this.powered;
    this.takeCapsules();
    this.stage = this.lock > 0 ? 'quenched' : this.vacuum < .99 ? (this.pumpOn || this.vacuum > 0 ? 'vacuum' : 'off') : this.magnetTemp > 4.5 ? 'cooling' : this.fuel <= 0 ? 'fuel' : 'heating';
    const heating = this.stage === 'heating' && on, goal = heating ? this.heater * T.heatPer : 0;
    this.plasmaTemp += (goal - this.plasmaTemp) * Math.min(1, dt / (heating && goal > this.plasmaTemp ? T.heatTau : 3));
    this.density += ((this.stage === 'heating' ? 1 : 0) - this.density) * Math.min(1, dt / 3);
    this.draw = heating && this.heater ? T.drawBase + T.drawStep * this.heater : 0; this.out = 0;
    for (let a = 0; a < 2; a++) { this.drift[a] *= Math.max(0, 1 - 2 * dt); this.vel[a] = 0; }
    const ready = heating && this.plasmaTemp >= T.ignite && !this.damaged.length;
    if (ready && !this.wasReady) this.emit('ready');
    this.wasReady = ready;
  }
  gauss() { return Math.sqrt(-2 * Math.log(1 - this.rnd() * .999999)) * Math.cos(2 * Math.PI * this.rnd()); }
  wander(x, sd, tau, dt) { const a = 1 - dt / tau; return x * a + sd * Math.sqrt(1 - a * a) * this.gauss(); }
  burn(dt) {
    const on = this.powered; this.held += dt; this.draw = 0;
    this.takeCapsules();
    this.fuel = Math.max(0, this.fuel - dt / (this.players > 1 ? T.fuelTime : T.soloFuelTime));
    this.noise = this.wander(this.noise, T.noise, T.noiseTau, dt);
    const goal = Math.max(0, (on ? this.heater * T.heatPer : 0) + T.alpha + this.noise);
    this.plasmaTemp += (goal - this.plasmaTemp) * Math.min(1, dt / T.burnTau);
    this.density += ((this.fuel > 0 ? 1 : 0) - this.density) * Math.min(1, dt / 3);
    const temp = this.plasmaTemp, eff = temp < 130 ? clamp(.4 + .6 * (temp - 90) / 40, .2, 1) : temp > 180 ? Math.max(.6, 1 - (temp - 180) / 100) : 1;
    this.out = T.outMax * this.density * eff;
    const strength = (this.players > 1 ? 1 + T.perPlayer * (this.players - 1) : T.soloGust) * (1 + Math.max(0, temp - T.hot) / 60);
    const hold = clamp((T.quenchK - this.magnetTemp) / (T.quenchK - 5), 0, 1); // weak magnets answer the coils less
    for (let a = 0; a < 2; a++) {
      this.wind[a] = clamp(this.wander(this.wind[a], T.gust, T.gustTau, dt), -T.gustMax, T.gustMax);
      const force = T.gain * (this.wind[a] * strength + this.coils[a] * hold) + T.push * this.drift[a];
      this.vel[a] += (force - T.damp * this.vel[a]) * dt;
      this.drift[a] = clamp(this.drift[a] + this.vel[a] * dt, -1, 1);
    }
    const r = Math.hypot(this.drift[0], this.drift[1]);
    if (r > T.burnAt) {
      const i = this.nearTile; this.tiles[i] = Math.max(0, this.tiles[i] - T.burnRate * dt * Math.min(1, (r - T.burnAt) / (1 - T.burnAt)));
      if (!this.burnCd) { this.burnCd = 1; this.emit('burnTile', i); }
    }
    if (r >= 1) return this.quench('Plazma duvara çarptı ve söndü.');
    if (this.magnetTemp >= T.quenchK) return this.quench(on ? 'Mıknatıs soğutması kapandı, plazma kaçtı.' : 'Elektrik kesildi, mıknatıslar plazmayı tutamadı.');
    if (this.fuel <= 0) { this.emit('empty'); return this.goOut('Yakıt bitti, plazma söndü.'); }
    if (temp < T.flameout) this.goOut('Plazma soğudu ve söndü.');
  }
  takeCapsules() {
    if (this.capsules.d && this.capsules.t && this.fuel <= .4) { this.fuel = Math.min(1, this.fuel + 1); this.capsules.d = this.capsules.t = false; }
  }
  goOut(why) { // gentle end: no damage, heat up and ignite again
    this.why = why; this.stage = this.fuel > 0 ? 'heating' : 'fuel'; this.heater = 0; this.out = 0; this.plasmaTemp = 30; this.wasReady = false;
  }
  quench(why) {
    const i = this.nearTile, hurt = (j, h) => { j = (j + 12) % 12; this.tiles[j] = Math.max(0, this.tiles[j] - h); };
    hurt(i, T.hit); hurt(i - 1, T.hitSide); hurt(i + 1, T.hitSide);
    Object.assign(this, { why, stage: 'quenched', lock: T.lockout, heater: 0, out: 0, draw: 0, plasmaTemp: 0, density: 0, fuel: this.fuel * .7, wasReady: false, drift: [0, 0], vel: [0, 0], coils: [0, 0] });
    this.vacuum = Math.min(this.vacuum, .7); this.magnetTemp = Math.max(this.magnetTemp, 60);
    this.emit('quench', why);
  }

  act(name, value) {
    const burning = this.stage === 'burning', no = why => { this.emit('refused', why); return false; };
    switch (name) {
      case 'pump':
        if (burning) return no('Plazma yanarken pompaya dokunulmaz.');
        this.pumpOn = !this.pumpOn; return true;
      case 'cryo':
        if (!this.cryoOn && this.vacuum < T.coolVacuum) return no('Önce vakum lazım.');
        this.cryoOn = !this.cryoOn; return true;
      case 'load':
        if (value !== 'd' && value !== 't') return false;
        if (!burning && this.stage !== 'fuel' && this.stage !== 'heating') return no('Mıknatıslar soğumadan kapsül takılmaz.');
        if (this.capsules[value]) return no('O yuva dolu.');
        this.capsules[value] = true; if (!burning) this.takeCapsules(); return true;
      case 'heater': {
        if (value !== 1 && value !== -1) return false;
        if (!burning && this.stage !== 'heating' && value > 0) return no('Isıtıcı için önce yakıt lazım.');
        if (!this.powered) return no('Elektrik yok.');
        const next = clamp(this.heater + value, 0, 5); if (next === this.heater) return false;
        this.heater = next; return true;
      }
      case 'coil': {
        if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite)) return false;
        if (!this.powered) return no('Elektrik yok.');
        for (let a = 0; a < 2; a++) this.coils[a] = clamp(this.coils[a] + clamp(value[a], -T.nudge, T.nudge), -1, 1);
        return true;
      }
      case 'tile':
        if (!Number.isInteger(value) || value < 0 || value > 11) return false;
        if (burning) return no('Plazma yanarken içeri girilmez.');
        if (this.tiles[value] >= .99) return false;
        this.tiles[value] = 1; return true;
      case 'ignite':
        if (this.stage !== 'heating') return no('Daha hazır değil.');
        if (this.damaged.length) return no('Önce yanık karoları değiştir.');
        if (!this.powered || this.plasmaTemp < T.ignite) return no('Plazma yeterince sıcak değil.');
        this.stage = 'burning'; this.why = ''; this.noise = 0; this.wind = [0, 0]; this.vel = [0, 0]; this.drift = [0, 0]; this.coils = [0, 0];
        this.emit('ignite'); return true;
      case 'stop':
        if (burning) { this.goOut(''); return true; }
        if (!this.heater) return false;
        this.heater = 0; return true;
      default: return false;
    }
  }

  hint() {
    if (this.stage === 'burning') {
      if (!this.powered) return 'Elektrik gitti! Şalteri hemen kaldırın.';
      if (!this.cryoOn) return 'Soğutmayı aç, mıknatıslar ısınıyor!';
      if (Math.hypot(...this.drift) > .45) return 'Plazma kayıyor, bobinlerle ortala!';
      if (this.plasmaTemp > 185) return 'Plazma fazla sıcak, ısıtıcıyı kıs.';
      if (this.plasmaTemp < 125) return 'Plazma soğuyor, ısıtıcıyı aç.';
      if (this.fuel < .35 && !(this.capsules.d && this.capsules.t)) return !this.capsules.d ? 'Yakıt azalıyor, döteryum kapsülü getir.' : 'Yakıt azalıyor, trityum kapsülü getir.';
      return 'Güzel yanıyor. Plazmayı ortada tut.';
    }
    if (!this.powered) return 'Elektrik yok. Önce santrali ayağa kaldırın.';
    if (this.stage === 'quenched') return 'Plazma söndü. Tokamak kendini toparlıyor, bekle.';
    const bad = this.damaged.length;
    if (bad) return `Yanık karoları değiştir (${bad} tane).`;
    if (!this.pumpOn) return 'Vakum pompasını çalıştır.';
    if (!this.cryoOn) return this.vacuum < T.coolVacuum ? 'Vakum oluşuyor, az bekle.' : 'Mıknatıs soğutmasını aç.';
    if (this.stage === 'vacuum') return 'Vakum oluşuyor, kapsülleri hazırla.';
    if (this.stage === 'off' || this.stage === 'cooling') return 'Mıknatıslar soğuyor, kapsülleri hazırla.';
    if (this.stage === 'fuel') return !this.capsules.d && !this.capsules.t ? 'Döteryum ve trityum kapsüllerini tak.' : this.capsules.d ? 'Trityum kapsülünü tak.' : 'Döteryum kapsülünü tak.';
    if (this.plasmaTemp >= T.ignite) return 'Plazma hazır, ateşle!';
    return this.heater < 5 ? 'Isıtıcıyı sonuna kadar aç.' : 'Plazma ısınıyor, bekle.';
  }

  snapshot() { const s = {}; for (const k of KEYS) s[k] = copy(this[k]); return s; }
  restore(s) { for (const k of KEYS) if (s && s[k] !== undefined) this[k] = copy(s[k]); }
}
