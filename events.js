// Night events: pure logic run by the host. No three.js, no DOM.
// Everything needed to draw an event is in `night.current`; one-shot effects are in `night.ev`.
// All state (including the random generator) lives in `night.s`, so snapshot/restore is exact.

export const EVENTS = {
  inspector: { title: 'Gece Teftişi', minShift: 1, cap: 130 },
  mice: { title: 'Parlayan Fareler', minShift: 0, cap: 80 },
  quake: { title: 'Sarsıntı', minShift: 1, cap: 16 },
  storm: { title: 'Yıldırım Gecesi', minShift: 2, cap: 110 },
  birthday: { title: "Cemal'in Doğum Günü", minShift: 0, cap: 110 },
};
export const EARLY = 60, LATE = 40;

// Copy of the walkable graph in build.js (that file needs three.js). tests/events.mjs checks they match.
export const NODES = { hN: [0, -5.2], dN: [0, -8.15], fD: [0, -9.8], fW: [-4.4, -11.6], fE: [4.4, -11.6], fNW: [-4.4, -19.4], fNE: [4.4, -19.4], hNE: [4.6, -1.6], desk: [-2, 10.4], ctl: [4.6, 11.3], dCH: [4.6, 8.15], hS: [4.6, 5.8], hE: [6.6, -.3], dHE: [8.15, -.3], cM: [9.65, -.3], dCC: [8.15, 11.1], cS: [9.65, 11.1], cF: [9.65, -5], dF: [11.15, -5], fuse: [13.6, -5], cSt: [9.65, 1.2], dSt: [11.15, 1.2], sto: [13.2, 1.2], cSh: [9.65, 6.9], dSh: [11.15, 6.9], sh: [13.2, 6.9], cT: [9.65, 11.9], dT: [11.15, 11.9], tea: [13, 11.9], hW: [-6.4, 2.7], dHW: [-8.15, 2.7], pm: [-10.3, 2.7], pN: [-10.3, -4.6], pS: [-10.3, 5.9], hSW: [-4.6, 5.4] };
export const LINKS = 'desk-ctl ctl-dCH dCH-hS hS-hE hE-dHE dHE-cM ctl-dCC dCC-cS cM-cF cF-dF dF-fuse cM-cSt cSt-dSt dSt-sto cSt-cSh cSh-dSh dSh-sh cSh-cS cS-cT cT-dT dT-tea hS-hSW hSW-hW hN-dN dN-fD fD-fW fD-fE fW-fNW fE-fNE fNW-fNE hE-hNE hNE-hN hW-dHW dHW-pm pm-pN pm-pS'.split(' ').map(s => s.split('-'));
export const DOORS = [[0, -8.15], [4.6, 8.15], [8.15, -.3], [8.15, 11.1], [-8.15, 2.7], [11.15, -5], [11.15, 1.2], [11.15, 6.9], [11.15, 11.9]];
export const LIGHTNING_SWITCH = { x: 10.8, z: 4.2 };           // on the corridor's east wall
export const HIDE_SPOTS = [{ x: 16.3, z: 9.8, name: 'çay dolabı' }, { x: 16.2, z: -1.7, name: 'depo rafı' }, { x: 16.4, z: 8.4, name: 'duş dolabı' }];
export const CAKE_START = { x: 13.2, z: 2.6 };
export const EXT_HOMES = [[8.6, 3], [7.7, 13.4], [-8.7, -1]];
const FIRE_AT = [[10.6, -6.8], [16.4, -7.2], [-9.1, 6.9], [16.3, 3.9]];
const LEAK_AT = [[-17.45, 2.2], [-17.45, 5.2], [-15.2, 7.45], [-12.2, 7.45], [-11, -7.45], [-14.6, -7.45]];
// Mouse tracks: a loop along the walls of each room, [x1, z1, x2, z2].
export const TRACKS = { hall: [-7.6, -7.1, 7.6, 7.6], ctl: [-4.2, 9.9, 7.6, 13.3], cor: [8.65, -7.6, 10.4, 13.6], sto: [11.6, -1.2, 15.9, 3.6], tea: [11.6, 9.6, 15.8, 12.3], pump: [-17.5, -7.5, -8.7, 7.3], fuse: [11.6, -7.0, 16.0, -2.8], fus: [-5.1, -20.6, 5.1, -8.9] };

export function roomOf(x, z) {
  if (z < -8.15 && Math.abs(x) < 7.4) return 'fus';
  if (x < -8.15) return 'pump';
  if (x > 11.15) return z < -2.35 ? 'fuse' : z < 4.65 ? 'sto' : z < 9.15 ? 'sh' : 'tea';
  if (x > 8.15) return 'cor';
  return z > 8.15 ? 'ctl' : 'hall';
}

const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r2 = v => Math.round(v * 1000) / 1000;

export function route(x, z, tx, tz) {
  if (roomOf(x, z) === roomOf(tx, tz)) return [[tx, tz]];
  const near = (px, pz) => {
    let best, m = 1e9;
    for (const [k, n] of Object.entries(NODES)) { const d = dist(px, pz, n[0], n[1]) + (roomOf(px, pz) === roomOf(n[0], n[1]) ? 0 : 60); if (d < m) { m = d; best = k; } }
    return best;
  };
  const a = near(x, z), b = near(tx, tz), prev = { [a]: null }, q = [a];
  while (q.length) {
    const c = q.shift();
    if (c === b) break;
    for (const [p, w] of LINKS) for (const [u, v] of [[p, w], [w, p]]) if (u === c && !(v in prev)) { prev[v] = c; q.push(v); }
  }
  const path = [];
  for (let c = b; c; c = prev[c]) path.unshift([NODES[c][0], NODES[c][1]]);
  path.push([tx, tz]);
  return path;
}

export const LINES = {
  inspector: {
    ring: ['Alo, ben Müfettiş Hikmet. Yirmi beş saniyeye kapıdayım. Sürpriz olsun diye arıyorum.', 'Teftişe geliyorum. Yerler parlasın, ama radyasyondan değil.', 'Kapıdayım sayılır. Ayakkabımı çıkarmayacağım, baştan söyleyeyim.'],
    panic: ['Müfettiş geliyor! Yerdeki her şeyi toplayın!', 'Çubukları rafa! Havuza! Nereye olursa!', 'Biriniz onu oyalasın, biriniz toplasın!', 'Yangın varsa söndürün, yoksa da çıkarmayın!'],
    enter: ['İyi geceler. Kalemim yeni açıldı.', 'Rahat olun, sadece her şeye bakacağım.', 'Defter yeni, sayfa çok.'],
    note: ['Hmm. Bunu yazıyorum.', 'Yerde bir şey var. Yer yerdir, raf raftır.', 'Bunu görmemiş olmayı çok isterdim.', 'Not: burası ev değil.', 'Kalem sizin için çalışıyor.', 'Bunu büyük harfle yazacağım.', 'Tövbe... yazıyorum.'],
    talk: ['Memleket neresi mi? Uzun hikâye...', 'Torunum da sizin gibi çok konuşur.', 'Peki, bir fıkra daha. Sonra işime dönerim.', 'Hava mı? İçeride hava yok ki.', 'Evet, bıyığımı kendim düzeltiyorum, sorduğunuz iyi oldu.'],
    bored: ['Bunu az önce de anlattınız.', 'Lafı uzatmayın, görev başındayım.', 'Beni oyalıyor gibisiniz. Gibi.'],
    tea: ['Oh, tavşan kanı. Bir yudum, beş dakika sürmez.', 'İnce belli bardak... Sizi sevmeye başladım.', 'Çay güzel. Kalem yoruldu zaten.'],
    good: ['Tertemiz. Buna alışık değilim, biraz bozuldum.', 'Kusur yok. Prim yazıyorum, kimseye söylemeyin.'],
    bad: ['Rapor uzun oldu, zımba yetmedi.', 'Ceza yazdım. Kalem de utandı.', 'Sizinle yakında yine görüşeceğiz.'],
  },
  mice: {
    start: ['Anons: Santralde parlayan fare görülmüştür. Tekrar: parlayan.', 'Abi fare gördüm. Gece lambası gibiydi.', 'Kabloları yiyecekler! Yakalayın!'],
    tip: ['Koşunca kaçıyorlar, sessiz yaklaşın.', 'Sen o taraftan, ben bu taraftan!', 'İki kişi sıkıştırırsak donup kalıyor.', 'Parmak ucunda yürü, parmak ucunda.', 'Kemiren duruyor, tam zamanı!'],
    caught: ['Yakaladım! Elim yeşil yeşil parlıyor.', 'Bir tane kavanoza.', 'Gel bakalım küçük ampul.', 'Fare tutuldu. Kariyerimin zirvesi.', 'Ciyakladı, ben de ciyakladım.'],
    gnaw: ['Kıt kıt kıt... o ses kablodan geliyor.', 'Bir fare akşam yemeğini sigortadan yedi.', 'Kablo gitti. Fare tok.'],
    good: ['Hepsi kavanozda. Okuma lambası oldu.', 'Fareler bitti. Kediye gerek kalmadı.'],
    bad: ['Kaçtılar. Duvarın içinden gülüyorlar.', 'Farelerin keyfi yerinde, kabloların değil.'],
  },
  quake: {
    start: ['Bardaktaki çay titriyor. Bu hiç iyi değil.', 'Bir uğultu var... Midem değil, yer!', 'Deprem! Kapı eşiğine geçin ya da çömelin!'],
    shout: ['Eşiğe geç, eşiğe!', 'Çömel! Çömel!', 'Çubuklara dikkat, yuvarlanıyorlar!', 'Ayakta durma öyle direk gibi!', 'Tutun bir yere! Bana değil!'],
    stumble: ['Ayağım nereye gitti benim?', 'Yer beni çağırdı, gittim.', 'Düşmedim, zemini inceledim.', 'Dizim! En sevdiğim dizim!'],
    good: ['Geçti. Kimse düşmedi, bina da şaşırdı.', 'Sapasağlam. Kapı eşiğine teşekkürler.'],
    bad: ['Geçti. Boruları ve gururunuzu kontrol edin.', 'Bina sallandı, ekip yuvarlandı.'],
  },
  storm: {
    start: ['Gök gürlüyor. Paratoner şalteri koridorda, biri tutsun!', 'Fırtına geliyor! Biri şaltere, biri sigortaya!', 'Yıldırım bacayı gözüne kestirdi.'],
    countdown: ['Bir sonraki yıldırım geliyor, şalteri tutan var mı?', 'Saniyeleri say, şalteri bırakma!', 'Sen tut, ben sigortaları hallederim.', 'Tuttun mu? Tuttum de!', 'Kolum uyuştu ama bırakmıyorum.'],
    tired: ['Kolum koptu, şalter kaydı!', 'Bırakmak zorundayım, parmaklarım uyudu!', 'Yay çok sert, biraz dinleneyim.'],
    saved: ['Toprağa gitti! Solucanlar düşünsün.', 'Çat! Işıklar yerinde. Eline sağlık.', 'Yıldırım boşa gitti, mahcup oldu.', 'Tutuş dediğin böyle olur.'],
    hit: ['Güm! Sigortalar havaya uçtu.', 'Karanlık. Biri şalter mi demişti?', 'Saçlarım dikildi, şartel indi.', 'Yine mi! Gökyüzünün bizimle derdi ne?'],
    good: ['Fırtına dindi. Paratonercilik de güzel meslekmiş.', 'Gök sustu. Bu turu biz aldık.'],
    bad: ['Fırtına dindi. Sigorta kutusu istifa ediyor.', 'Gök kazandı. Rövanş isteriz.'],
  },
  birthday: {
    start: ['Fısıltı: Bugün Cemal\'in doğum günü! Pasta masanın üstünde.', 'Pastayı saklayın, herkes çay ocağında toplansın!', 'Cemal görmesin, görürse duygulanır. Hem de erken.'],
    whisper: ['Pasta kimde? Sakın koridordan geçirme!', 'O buraya geliyor, pastayı sakla!', 'Sen onu lafa tut, ben pastayı kaçırırım.', 'Mumlar cebimde, kibrit sende mi?', 'Dolaba koy, sonra alırız.', 'Sus, sus, sus. Duydu galiba.'],
    hum: ['Bugün günlerden ne acaba... neyse.', 'Kimse bir şey hatırlamıyor mu? Peki.', 'Burnuma krema kokusu mu geldi?', 'Bu gece herkes pek bir kibar.'],
    talk: ['Bana bir şey mi soracaktın? Sor tabii!', 'Kömür santralindeki günlerimi mi? Otur, anlatayım.', 'Bıyık bakımı mı? Sonunda biri sordu!'],
    splat: ['Pasta yere! Krema tavana!', 'Koşma dedik, pasta uçtu.', 'Üstü yamuldu ama altı sağlam.'],
    hidden: ['Pasta saklandı. Poker suratı takının.', 'Tamam, görünmüyor. Doğal davranın.'],
    party: ['İyi ki doğdun Cemal! Üflemeden önce eldiveni çıkar.', 'Bana mı? Gözüme radyasyon kaçtı...', 'Bu gece iki kat çalışacağım, söz!', 'Kaç yaşına bastım? Bıyığa sorun.'],
    cry: ['Pastayı gördüm... sürpriz bozuldu... hüüü!', 'Görmedim de! Gördüm de görmedim... hüüü!', 'Kendi sürprizimi kendim bozdum, bühü!', 'Gözlerim terliyor. Ağlamıyorum. Ağlıyorum.'],
    late: ['Herkes işine döndü. Pasta bayatlamadan yenir artık.', 'Kutlama yetişmedi. Cemal fark etmedi bile. Galiba.'],
  },
};

export class Night {
  constructor({ shift = 0, players = 1, rnd = Math.random, kind = null, at = null } = {}) {
    this.ev = [];
    const seed = (Math.floor(num(rnd(), .5) * 2147483646) || 1) >>> 0;
    this.s = {
      shift: Math.max(0, Math.floor(num(shift))), players: clamp(Math.floor(num(players, 1)), 1, 4), seed, cemalSpeed: 1,
      plan: null, force: Object.hasOwn(EVENTS, kind) ? kind : null, forceAt: Number.isFinite(at) ? at : null, done: false, cur: null,
      w: { t: 0, length: 300, power: true, players: [], items: [], fires: [], leaks: [], cemal: null }, bags: {},
    };
  }
  get current() { return this.s.cur; }
  get cemalSpeed() { return this.s.cemalSpeed; }
  get done() { return this.s.done; }

  rnd() { let a = (this.s.seed = (this.s.seed + 0x6D2B79F5) >>> 0); a = Math.imul(a ^ (a >>> 15), a | 1); a ^= a + Math.imul(a ^ (a >>> 7), a | 61); return ((a ^ (a >>> 14)) >>> 0) / 4294967296; }
  range(a, b) { return a + this.rnd() * (b - a); }
  emit(k, v) { this.ev.push([k, v]); }
  // Lines are drawn without replacement so a pool never repeats until it is used up.
  say(who, kind, group) {
    const key = kind + '.' + group, pool = LINES[kind][group];
    let bag = this.s.bags[key];
    if (!Array.isArray(bag) || !bag.length) bag = this.s.bags[key] = pool.map((_, i) => i);
    const i = bag.splice(Math.floor(this.rnd() * bag.length), 1)[0];
    this.emit('say', { who, text: pool[i] ?? pool[0] });
  }

  snapshot() { return JSON.parse(JSON.stringify(this.s)); }
  restore(snap) {
    if (!snap || typeof snap !== 'object' || !Number.isFinite(snap.seed) || !snap.w || !Array.isArray(snap.w.players)) return false;
    this.s = JSON.parse(JSON.stringify(snap)); this.ev.length = 0; return true;
  }

  // ---- world input
  read(world, dt) {
    const w = this.s.w, o = world && typeof world === 'object' ? world : {}, arr = a => (Array.isArray(a) ? a : []);
    w.t = num(o.t, w.t + dt); w.length = num(o.length, w.length); w.power = o.power !== false;
    const old = w.players;
    w.players = arr(o.players).slice(0, 4).map((p, i) => {
      const x = num(p?.x), z = num(p?.z), q = old[i];
      let sp = q && dt > 0 ? dist(x, z, q.x, q.z) / dt : 0;
      if (sp > 15) sp = 0;                                   // teleport or first frame
      return { x, z, down: !!p?.down, crouch: !!p?.crouch, sp: r2(q ? q.sp + (sp - q.sp) * Math.min(1, dt * 12) : sp) };
    });
    w.items = arr(o.items).slice(0, 64).filter(it => it && Number.isFinite(it.x) && Number.isFinite(it.z)).map(it => ({ kind: String(it.kind).slice(0, 12), x: it.x, z: it.z, id: typeof it.id === 'string' || Number.isFinite(it.id) ? it.id : null, held: !!it.held }));
    const points = (list, table) => arr(list).map((f, i) => {
      if (f && typeof f === 'object') return Number.isFinite(f.x) && Number.isFinite(f.z) ? { x: f.x, z: f.z, id: i } : null;
      return f && table[i] ? { x: table[i][0], z: table[i][1], id: i } : null;
    }).filter(Boolean);
    w.fires = points(o.fires, FIRE_AT); w.leaks = points(o.leaks, LEAK_AT);
    w.cemal = o.cemal && Number.isFinite(o.cemal.x) && Number.isFinite(o.cemal.z) ? { x: o.cemal.x, z: o.cemal.z, down: !!o.cemal.down } : null;
  }

  step(dt, world) {
    dt = clamp(num(dt), 0, 1);
    if (!dt) return;
    this.read(world, dt);
    const n = Math.ceil(dt / .1 - 1e-9), h = dt / n, s = this.s, end = s.w.t;
    for (let i = 0; i < n; i++) this.tick(h, end - dt + h * (i + 1));
  }
  tick(dt, t) {
    const s = this.s, last = s.w.length - LATE;
    if (!s.done && !s.cur) {
      if (!s.plan) this.schedule();
      if (s.plan && t >= s.plan.at) {
        if (t + s.plan.need > last) s.done = true; else this.begin(s.plan.kind, t);
      }
    }
    const c = s.cur;
    if (!c) return;
    c.t += dt;
    if (t >= c.until || t >= last) return this.finish(true);
    this['step_' + c.kind](dt, c);
  }
  // Shortest time an event needs to be worth starting.
  need(kind) { return { inspector: 100, mice: 60, quake: 16, storm: 80, birthday: 90 }[kind]; }
  schedule() {
    const s = this.s, room = s.w.length - LATE - EARLY;
    const ok = Object.keys(EVENTS).filter(k => (s.force ? k === s.force : s.shift >= EVENTS[k].minShift) && this.need(k) <= room);
    if (!ok.length) { s.done = true; return; }
    const kind = ok[Math.floor(this.rnd() * ok.length)];
    const latest = s.w.length - LATE - Math.min(EVENTS[kind].cap, room);
    const at = s.forceAt !== null ? Math.max(EARLY, s.forceAt) : this.range(EARLY, Math.max(EARLY, latest));
    s.plan = { kind, at: r2(at), need: this.need(kind) };
  }
  begin(kind, t) {
    const s = this.s, c = (s.cur = { kind, title: EVENTS[kind].title, t: 0, until: r2(Math.min(t + EVENTS[kind].cap, s.w.length - LATE)), phase: '', progress: 0 });
    this.emit('start', kind);
    this['begin_' + kind](c);
  }
  end(ok, bonus) {
    const s = this.s, kind = s.cur.kind;
    s.cur = null; s.done = true;
    this.emit('end', { kind, ok: !!ok, bonus: Math.round(num(bonus)) });
  }
  finish(forced) { const c = this.s.cur; this['finish_' + c.kind](c, forced); }

  // ---- actions
  // value: player index, or {p, i, id}. `catch` also accepts the mouse index directly.
  act(name, value) {
    const c = this.s.cur;
    if (!c || typeof name !== 'string') return false;
    const v = value && typeof value === 'object' ? value : name === 'catch' ? { i: value } : name === 'tidy' ? { id: value } : { p: value };
    const fn = {
      inspector: { talk: 'stallTalk', tea: 'stallTea', tidy: 'tidy' }, mice: { catch: 'catchMouse' },
      storm: { hold: 'hold', release: 'release' }, birthday: { cake: 'cake', talk: 'distract' },
    }[c.kind];
    return fn && Object.hasOwn(fn, name) ? !!this[fn[name]](c, v) : false;
  }
  // Index of a standing player within r of (x, z); if p is given only that player counts.
  nearBy(p, x, z, r) {
    const P = this.s.w.players, ok = q => q && !q.down && dist(q.x, q.z, x, z) <= r;
    if (Number.isInteger(p)) return ok(P[p]) ? p : -1;
    return p === undefined || p === null ? P.findIndex(ok) : -1;
  }
  // Walk `who` along who.path; returns true when arrived.
  walk(who, speed, dt) {
    let step = speed * dt;
    while (who.path.length && step > 0) {
      const [tx, tz] = who.path[0], d = dist(who.x, who.z, tx, tz);
      if (d <= step) { who.x = tx; who.z = tz; step -= d; who.path.shift(); } else {
        who.yaw = r2(Math.atan2(tx - who.x, tz - who.z)); who.x += (tx - who.x) / d * step; who.z += (tz - who.z) / d * step; step = 0;
      }
    }
    who.x = r2(who.x); who.z = r2(who.z);
    return !who.path.length;
  }

  // ======== inspector
  begin_inspector(c) {
    const stops = { hall: [-4.4, 1.5], pump: [-10.6, -.5], fuse: [13.6, -5], sto: [13.2, 1.6], tea: [13.2, 11.3], sh: [13.2, 6.9], fus: [-4.4, -13] };
    const keys = Object.keys(stops), picked = [];
    while (picked.length < 3) picked.push(keys.splice(Math.floor(this.rnd() * keys.length), 1)[0]);
    const order = [[1.2, 11.5]];
    let [x, z] = order[0];
    while (picked.length) {
      picked.sort((a, b) => dist(x, z, ...stops[a]) - dist(x, z, ...stops[b]));
      [x, z] = stops[picked.shift()]; order.push([x, z]);
    }
    order.push([9.65, 13.5]);
    Object.assign(c, { phase: 'warn', warn: 25, x: 9.65, z: 13.5, yaw: Math.PI, anim: 'idle', stops: order, stop: 0, path: [], look: 0, stall: 0, writing: 0, talks: 0, talkGap: 0, teas: 0, seen: [], notes: [], fine: 0, report: null, left: 0 });
    this.say('Müfettiş', 'inspector', 'ring'); this.say('Cemal', 'inspector', 'panic'); this.emit('ring', 'inspector');
  }
  step_inspector(dt, c) {
    c.talkGap = Math.max(0, c.talkGap - dt);
    if (c.phase === 'warn') {
      const before = c.warn; c.warn = Math.max(0, c.warn - dt); c.progress = 0;
      if (before > 12 && c.warn <= 12) this.say('Cemal', 'inspector', 'panic');
      if (!c.warn) { c.phase = 'walk'; this.say('Müfettiş', 'inspector', 'enter'); }
      return;
    }
    if (c.phase === 'report') { c.left -= dt; if (c.left <= 0) this.end(c.report.ok, c.report.total); return; }
    if (c.stall > 0) { c.stall = Math.max(0, c.stall - dt); c.anim = 'idle'; return; }
    this.observe(c);
    if (c.writing > 0) { c.writing = Math.max(0, c.writing - dt); c.anim = 'idle'; return; }
    if (c.look > 0) { c.look -= dt; c.anim = 'idle'; c.yaw = r2(c.yaw + dt * 2.2); return; }
    if (!c.path.length) {
      if (c.stop >= c.stops.length) return this.report(c);
      c.path = route(c.x, c.z, ...c.stops[c.stop]);
    }
    c.anim = 'walk';
    if (this.walk(c, 1.9, dt)) { c.stop++; c.look = 1.5; }
    c.progress = r2(c.stop / c.stops.length);
  }
  violations() {
    const w = this.s.w, out = [];
    const names = { rod: ['Yerde yakıt çubuğu (yastık değildir)', 40], ext: ['Söndürücü yerinde değil, gezmeye çıkmış', 15], fuse: ['Yerde sigorta (leblebi sanılabilir)', 10], tile: ['Yerde füzyon karosu. Burası banyo mu?', 25], capd: ['Döteryum kapsülü yerlerde sürünüyor', 25], capt: ['Trityum kapsülü yerlerde sürünüyor', 30], crate: ['Koridor ortasında sandık, ayak parmağı düşmanı', 10] };
    w.items.forEach((it, i) => {
      if (it.held) return;
      if (it.kind === 'ext' && EXT_HOMES.some(h => dist(it.x, it.z, ...h) < 1.2)) return;
      if (it.kind === 'rod' && it.x > 11.3 && it.x < 14.1 && it.z > 3.4 && it.z < 4.8) return; // on the rack
      const [text, cost] = names[it.kind] ?? ['Ortada sahipsiz alet', 10];
      out.push({ key: 'item:' + (it.id ?? i), text, cost, x: it.x, z: it.z });
    });
    for (const f of w.fires) out.push({ key: 'fire:' + f.id, text: 'Açık alev. Mangal ruhsatı yok', cost: 50, x: f.x, z: f.z });
    for (const f of w.leaks) out.push({ key: 'leak:' + f.id, text: 'Boru fışkırıyor, süs havuzu onaylı değil', cost: 30, x: f.x, z: f.z });
    w.players.forEach((p, i) => { if (p.down) out.push({ key: 'down:' + i, text: 'Mesai saatinde yerde uyuyan personel', cost: 45, x: p.x, z: p.z }); });
    if (w.cemal?.down) out.push({ key: 'down:cemal', text: 'Cemal yerde. Uyku mu baygınlık mı belirsiz', cost: 45, x: w.cemal.x, z: w.cemal.z });
    return out;
  }
  observe(c) {
    const room = roomOf(c.x, c.z), far = room === 'hall' || room === 'pump' || room === 'fus' ? 6.5 : 4.5;
    for (const v of this.violations()) {
      if (c.seen.includes(v.key) || roomOf(v.x, v.z) !== room || dist(c.x, c.z, v.x, v.z) > far) continue;
      c.seen.push(v.key); c.notes.push({ text: v.text, cost: v.cost, x: r2(v.x), z: r2(v.z) }); c.fine += v.cost; c.writing = 2.2;
      c.yaw = r2(Math.atan2(v.x - c.x, v.z - c.z));
      this.say('Müfettiş', 'inspector', 'note'); this.emit('note', { text: v.text, cost: v.cost });
      return;                                                 // one note at a time
    }
  }
  stallTalk(c, v) {
    if (c.phase !== 'walk' || c.talkGap > 0 || this.nearBy(v.p, c.x, c.z, 2.3) < 0) return false;
    const gain = [7, 5, 3][c.talks] ?? 0;
    c.talkGap = 9; c.talks++;
    if (!gain) { this.say('Müfettiş', 'inspector', 'bored'); return false; }
    c.stall = Math.max(c.stall, gain); this.say('Müfettiş', 'inspector', 'talk');
    return true;
  }
  stallTea(c, v) {
    if (c.phase !== 'walk' || c.teas >= 1 || this.nearBy(v.p, c.x, c.z, 2.3) < 0) return false;
    c.teas++; c.stall = 14; c.writing = 0; this.say('Müfettiş', 'inspector', 'tea');
    return true;
  }
  tidy(c, v) {
    if (c.phase === 'report') return false;
    const it = this.s.w.items.find(i => i.id !== null && i.id === v.id);
    if (!it || c.seen.includes('item:' + it.id) || this.nearBy(v.p, it.x, it.z, 1.7) < 0) return false;
    c.seen.push('item:' + it.id); this.emit('tidied', it.id);  // shoved out of sight: he will not notice it
    return true;
  }
  report(c) {
    const clean = !c.notes.length, lines = c.notes.map(n => ({ text: n.text, amount: -n.cost }));
    let total;
    if (clean) {
      total = 120; lines.push({ text: 'Tertemiz santral primi', amount: 120 });
      if (c.teas) { total += 20; lines.push({ text: 'Demli çay teşekkürü', amount: 20 }); }
    } else {
      total = -c.fine;
      if (c.teas) { const d = Math.round(c.fine * .25); total += d; lines.push({ text: 'Çay indirimi (resmî değil)', amount: d }); }
      if (total < -200) { lines.push({ text: 'Mürekkep bitti, gerisi bizden', amount: -200 - total }); total = -200; }
    }
    c.phase = 'report'; c.left = 7; c.anim = clean ? 'idle' : 'facepalm'; c.progress = 1; c.report = { lines, total, ok: clean };
    this.say('Müfettiş', 'inspector', clean ? 'good' : 'bad'); this.emit('report', c.report);
  }
  finish_inspector(c) { if (c.phase !== 'report') this.report(c); this.end(c.report.ok, c.report.total); }

  // ======== mice
  begin_mice(c) {
    const s = this.s, count = 2 + s.players, rooms = Object.keys(TRACKS);
    const mice = [];
    for (let i = 0; i < count; i++) {
      const room = rooms.splice(Math.floor(this.rnd() * rooms.length), 1)[0];
      const m = { i, room, s: r2(this.rnd() * this.perimeter(room)), dir: this.rnd() < .5 ? -1 : 1, x: 0, z: 0, yaw: 0, anim: 'run', state: 'run', gnaw: r2(this.range(22, 48) + (s.players === 1 ? 10 : 0)), chew: 0, pause: 0, bolt: 0 };
      this.place(m); mice.push(m);
    }
    Object.assign(c, { phase: 'run', mice, caught: 0, left: count, faults: 0, chatter: 9 });
    this.say('Anons', 'mice', 'start'); this.say('Cemal', 'mice', 'tip');
  }
  perimeter(room) { const [a, b, c, d] = TRACKS[room]; return 2 * (c - a + d - b); }
  // Position on the loop at arc length s.
  point(room, s) {
    const [x1, z1, x2, z2] = TRACKS[room], w = x2 - x1, h = z2 - z1, L = 2 * (w + h);
    s = ((s % L) + L) % L;
    if (s < w) return [x1 + s, z1, 1, 0];
    if (s < w + h) return [x2, z1 + s - w, 0, 1];
    if (s < 2 * w + h) return [x2 - (s - w - h), z2, -1, 0];
    return [x1, z2 - (s - 2 * w - h), 0, -1];
  }
  place(m) { const [x, z, dx, dz] = this.point(m.room, m.s); m.x = r2(x); m.z = r2(z); m.yaw = r2(Math.atan2(dx * m.dir, dz * m.dir)); }
  step_mice(dt, c) {
    const P = this.s.w.players;
    for (const m of c.mice) {
      if (m.state === 'caught' || m.state === 'gone') continue;
      // Threats: standing players close by; a runner is heard from farther away.
      let back = false, front = false, scared = 0, away = 0, close = 9;
      for (const p of P) {
        if (p.down) continue;
        const d = dist(p.x, p.z, m.x, m.z), running = p.sp > 4, reach = running ? 4.5 : 2;
        if (d > reach) continue;
        const [, , dx, dz] = this.point(m.room, m.s), ahead = ((p.x - m.x) * dx + (p.z - m.z) * dz) >= 0 ? 1 : -1;
        if (ahead > 0) front = true; else back = true;
        const level = running ? 2 : 1;
        if (level > scared || (level === scared && d < close)) { scared = level; close = d; away = -ahead; }
      }
      const cornered = front && back;
      let speed = .9;
      if (cornered) { m.state = 'cornered'; speed = 0; } else if (scared) {
        m.state = 'flee'; speed = scared === 2 ? 7 : this.s.players === 1 ? 1.7 : 2.5;
        if (m.bolt <= 0 && away) { m.dir = away; m.bolt = .8; }
      } else if (m.chew > 0) { m.state = 'gnaw'; speed = 0; } else {
        m.state = 'run';
        if (m.pause > 0) { m.pause -= dt; speed = 0; } else if (this.rnd() < dt * .25) m.pause = r2(this.range(.5, 1.8));
        else if (this.rnd() < dt * .08) m.dir = -m.dir;
      }
      m.bolt = r2(Math.max(0, m.bolt - dt));
      m.anim = speed ? 'run' : 'idle';
      m.s = r2(m.s + speed * m.dir * dt); this.place(m);
      // Gnawing counts down; a threatened mouse stops chewing.
      m.gnaw = r2(Math.max(0, m.gnaw - dt));
      if (m.gnaw <= 5 && m.chew <= 0 && !scared) m.chew = 5;
      if (m.state === 'gnaw') {
        m.chew = r2(m.chew - dt);
        if (m.chew <= 0) {
          m.state = 'gone'; c.left--; c.faults++; this.say('Cemal', 'mice', 'gnaw'); this.emit('fault', 'fuse'); this.emit('gnawed', m.i);
        }
      } else if (!m.gnaw && m.chew <= 0) m.gnaw = 5;
    }
    if ((c.chatter -= dt) <= 0) { c.chatter = this.range(11, 17); this.say('Cemal', 'mice', 'tip'); }
    c.progress = r2(1 - c.left / c.mice.length);
    if (c.left <= 0) this.finish_mice(c);
  }
  catchMouse(c, v) {
    const m = Number.isInteger(v.i) ? c.mice[v.i] : null;
    if (!m || m.state === 'caught' || m.state === 'gone') return false;
    if (this.nearBy(v.p, m.x, m.z, 1.25) < 0) return false;
    m.state = 'caught'; m.anim = 'idle'; c.caught++; c.left--; this.emit('mouseCaught', m.i); this.say('Cemal', 'mice', 'caught');
    c.progress = r2(1 - c.left / c.mice.length);
    if (c.left <= 0) this.finish_mice(c);
    return true;
  }
  finish_mice(c) {
    // Out of time: every mouse still loose chews its cable on the way out.
    for (const m of c.mice) if (m.state !== 'caught' && m.state !== 'gone') { m.state = 'gone'; c.left--; c.faults++; this.emit('fault', 'fuse'); this.emit('gnawed', m.i); }
    const ok = c.faults === 0;
    this.say('Cemal', 'mice', ok ? 'good' : 'bad');
    this.end(ok, c.caught * 20 + (ok ? 40 : 0));
  }

  // ======== quake
  begin_quake(c) {
    const s = this.s, jolts = s.players === 1 ? 2 : 3;
    Object.assign(c, { phase: 'warn', warn: 4, left: 9, amp: .15, jolts, jolt: 5.5, stumbles: 0, chances: 0, safe: [], doors: DOORS, leaks: 1 + (s.players > 1 && this.rnd() < .5 ? 1 : 0), leakAt: [r2(this.range(1, 3.5)), r2(this.range(5, 8))], slide: 0, rumble: 0 });
    this.say('Cemal', 'quake', 'start'); this.emit('rumble', 4);
  }
  isSafe(p) { return p.crouch || p.down || DOORS.some(([x, z]) => dist(p.x, p.z, x, z) <= .85); }
  step_quake(dt, c) {
    c.safe = this.s.w.players.map(p => this.isSafe(p));
    c.rumble -= dt;
    if (c.rumble <= 0) { c.rumble = .25; this.emit('shake', r2(c.amp)); }
    c.jolt = r2(Math.max(0, c.jolt - dt));
    if (c.phase === 'warn') {
      c.warn = r2(Math.max(0, c.warn - dt));
      if (!c.warn) { c.phase = 'shake'; c.amp = .7; this.say('Cemal', 'quake', 'shout'); }
      return;
    }
    const before = 9 - c.left; c.left = r2(Math.max(0, c.left - dt)); const now = 9 - c.left;
    if ((c.slide -= dt) <= 0) { c.slide = .6; const a = this.rnd() * Math.PI * 2; this.emit('slide', { x: r2(Math.cos(a)), z: r2(Math.sin(a)), amt: r2(this.range(.6, 1.4)) }); }
    for (let i = 0; i < c.leaks; i++) if (before < c.leakAt[i] && now >= c.leakAt[i]) this.emit('fault', 'leak');
    if (!c.jolt && c.jolts > 0) {
      c.jolts--; c.jolt = c.jolts ? 2.6 : 0; this.emit('shake', 1);
      let fell = false;
      this.s.w.players.forEach((p, i) => {
        if (p.down) return;
        c.chances++;
        if (!this.isSafe(p)) { c.stumbles++; fell = true; this.emit('stumble', { p: i }); }
      });
      if (fell) this.say('Cemal', 'quake', 'stumble'); else if (c.jolts) this.say('Cemal', 'quake', 'shout');
    }
    c.progress = r2(now / 9);
    if (!c.left) this.finish_quake(c);
  }
  finish_quake(c) {
    const ok = c.stumbles * 3 <= c.chances;
    this.say('Cemal', 'quake', ok ? 'good' : 'bad');
    this.end(ok, c.chances && !c.stumbles ? 60 : ok ? 20 : 0);
  }

  // ======== storm
  begin_storm(c) {
    const s = this.s, solo = s.players === 1;
    Object.assign(c, { phase: 'warn', strikes: 3 + (s.players > 2 ? 1 : 0), next: 18, prevented: 0, hit: 0, flash: 0, hold: solo ? 6 : 1.5, grip: solo ? 4 : 8, chatter: 8, switch: { x: LIGHTNING_SWITCH.x, z: LIGHTNING_SWITCH.z, held: false, holder: -1, latch: 0, strain: 0, tired: 0 } });
    c.total = c.strikes;
    this.say('Cemal', 'storm', 'start'); this.emit('thunder', 0);
  }
  hold(c, v) {
    const p = this.nearBy(v.p, c.switch.x, c.switch.z, 1.6);
    if (p < 0 || c.switch.tired > 0 || (c.switch.holder >= 0 && c.switch.holder !== p)) return false;
    c.switch.holder = p; c.switch.held = true; c.switch.latch = c.hold;
    return true;
  }
  release(c, v) {
    if (c.switch.holder < 0 || (Number.isInteger(v.p) && v.p !== c.switch.holder)) return false;
    c.switch.holder = -1;
    return true;
  }
  step_storm(dt, c) {
    const sw = c.switch, p = this.s.w.players[sw.holder];
    if (sw.holder >= 0 && (!p || p.down || dist(p.x, p.z, sw.x, sw.z) > 1.8)) sw.holder = -1;
    // A spring handle: nobody can hold it for long, so grab it when the countdown says so.
    sw.tired = r2(Math.max(0, sw.tired - dt));
    sw.strain = r2(clamp(sw.strain + (sw.holder >= 0 ? dt / c.grip : -dt / 3), 0, 1));
    if (sw.holder >= 0 && sw.strain >= 1) { sw.holder = -1; sw.tired = 6; this.emit('letgo', 1); this.say('Cemal', 'storm', 'tired'); }
    // It stays engaged for a moment after letting go (long for a solo player).
    sw.latch = r2(sw.holder >= 0 ? c.hold : Math.max(0, sw.latch - dt));
    sw.held = sw.holder >= 0 || sw.latch > 0;
    c.flash = r2(Math.max(0, c.flash - dt * 3));
    if ((c.chatter -= dt) <= 0) { c.chatter = this.range(10, 15); if (!sw.held) this.say('Cemal', 'storm', 'countdown'); }
    const before = c.next; c.next = r2(Math.max(0, c.next - dt));
    if (before > 7 && c.next <= 7) { this.say('Cemal', 'storm', 'countdown'); this.emit('thunder', 0); }
    if (c.next) return;
    c.phase = 'storm'; c.flash = 1; c.strikes--; this.emit('thunder', 1);
    if (sw.held) { c.prevented++; this.say('Cemal', 'storm', 'saved'); this.emit('grounded', 1); } else { c.hit++; this.say('Cemal', 'storm', 'hit'); this.emit('fault', 'lightning'); }
    c.progress = r2(1 - c.strikes / c.total);
    if (!c.strikes) return this.finish_storm(c);
    c.next = r2(this.range(19, 26)); c.chatter = this.range(8, 12);
  }
  finish_storm(c) {
    const ok = c.prevented > c.hit;
    this.say('Cemal', 'storm', ok ? 'good' : 'bad');
    this.end(ok, c.prevented * 25);
  }

  // ======== birthday
  begin_birthday(c) {
    Object.assign(c, {
      phase: 'hide', left: 90, seen: 0, present: [], chatter: 7, talkGap: 0, talks: 0, warned: false,
      cake: { x: CAKE_START.x, z: CAKE_START.z, holder: -1, hidden: false, spot: -1 }, spots: HIDE_SPOTS, rush: 0, splats: 0,
      cemal: { x: 1.2, z: 11.5, yaw: 0, anim: 'idle', state: 'wander', path: route(1.2, 11.5, 13.2, 1.6), wait: 2 },
    });
    this.say('Anons', 'birthday', 'start'); this.say('Cemal', 'birthday', 'hum');
  }
  cake(c, v) {
    const k = c.cake, P = this.s.w.players;
    if (c.phase !== 'hide') return false;
    if (k.holder >= 0) {
      if (Number.isInteger(v.p) && v.p !== k.holder) return false;
      const p = P[k.holder]; k.holder = -1;
      if (p) { k.x = r2(p.x); k.z = r2(p.z); }
      const i = HIDE_SPOTS.findIndex(h => dist(k.x, k.z, h.x, h.z) <= 1.4);
      if (i >= 0) { k.hidden = true; k.spot = i; k.x = HIDE_SPOTS[i].x; k.z = HIDE_SPOTS[i].z; this.say('Cemal', 'birthday', 'whisper'); this.emit('hidden', i); this.say('Anons', 'birthday', 'hidden'); }
      return true;
    }
    const p = this.nearBy(v.p, k.x, k.z, 1.5);
    if (p < 0) return false;
    k.holder = p; k.hidden = false; k.spot = -1;
    this.emit('pickup', p);
    return true;
  }
  distract(c, v) {
    const m = c.cemal;
    if (c.phase !== 'hide' || c.talkGap > 0 || this.nearBy(v.p, m.x, m.z, 2.3) < 0) return false;
    c.talkGap = 9; const gain = [8, 6, 4, 3][c.talks++] ?? 2;
    m.wait = Math.max(m.wait, gain); m.state = 'chat'; m.path = [];
    this.say('Cemal', 'birthday', 'talk');
    return true;
  }
  moveCemal(c, dt) {
    const m = c.cemal;
    if (m.wait > 0) { m.wait = r2(m.wait - dt); m.anim = m.state === 'chat' ? 'wave' : 'idle'; return; }
    if (!m.path.length) {
      const places = [[-4.4, 1.5], [0, 4.5], [-10.6, -.5], [13.6, -5], [13.2, 1.6], [13.2, 6.9], [13.2, 11.3], [1.2, 11.5], [9.65, 4], [-4.4, -14]];
      m.path = route(m.x, m.z, ...places[Math.floor(this.rnd() * places.length)]); m.state = 'wander';
    }
    m.anim = 'walk';
    if (this.walk(m, 1.25, dt)) m.wait = r2(this.range(3, 7));
  }
  step_birthday(dt, c) {
    const P = this.s.w.players, k = c.cake, m = c.cemal;
    if (c.phase === 'party' || c.phase === 'cry' || c.phase === 'late') {
      c.after = r2(c.after - dt); m.anim = c.phase === 'party' ? 'dance' : c.phase === 'cry' ? 'facepalm' : 'idle';
      if (c.after <= 0) this.closeBirthday(c);
      return;
    }
    c.talkGap = Math.max(0, c.talkGap - dt);
    const holder = P[k.holder];
    if (k.holder >= 0) { if (!holder || holder.down) k.holder = -1; else { k.x = r2(holder.x); k.z = r2(holder.z); } }
    // Running with a cake: half a second of warning, then it lands icing first.
    c.rush = r2(clamp(c.rush + (k.holder >= 0 && holder.sp > 4 ? dt : -dt), 0, 1));
    if (k.holder >= 0 && c.rush >= .6) { k.holder = -1; c.rush = 0; c.splats++; this.emit('splat', { x: k.x, z: k.z }); this.say('Cemal', 'birthday', 'splat'); }
    c.present = P.map(p => !p.down && roomOf(p.x, p.z) === 'tea');
    const gathered = P.length > 0 && P.some(p => !p.down) && P.every((p, i) => p.down || c.present[i]) && roomOf(k.x, k.z) === 'tea';
    if (c.phase === 'surprise') {
      // Cemal has been called; he walks in while everyone waits.
      m.anim = 'walk';
      if (this.walk(m, 2.6, dt)) { c.phase = 'party'; c.after = 7; m.anim = 'dance'; this.say('Cemal', 'birthday', 'party'); this.emit('confetti', { x: m.x, z: m.z }); this.s.cemalSpeed = 2; this.emit('cemalSpeed', 2); }
      return;
    }
    c.left = r2(Math.max(0, c.left - dt));
    if (gathered) {
      c.phase = 'surprise'; k.hidden = false; m.path = route(m.x, m.z, 13, 11.2); m.wait = 0; m.state = 'called'; c.seen = 0;
      this.emit('surprise', 1);
      return;
    }
    this.moveCemal(c, dt);
    // Can he see the cake? Same room, close enough, and not put away. It takes a moment to register.
    const sees = !k.hidden && roomOf(m.x, m.z) === roomOf(k.x, k.z) && dist(m.x, m.z, k.x, k.z) <= 5;
    c.seen = r2(clamp(c.seen + (sees ? dt / 1.3 : -dt), 0, 1));
    if (sees && !c.warned && c.seen > .25) { c.warned = true; this.say('Cemal', 'birthday', 'hum'); this.say('Anons', 'birthday', 'whisper'); }
    if (!sees && !c.seen) c.warned = false;
    if (c.seen >= 1) {
      c.phase = 'cry'; c.after = 7; m.path = []; this.say('Cemal', 'birthday', 'cry'); this.s.cemalSpeed = .6; this.emit('cemalSpeed', .6); this.emit('cry', 1);
      return;
    }
    if ((c.chatter -= dt) <= 0) { c.chatter = this.range(9, 14); this.say('Cemal', 'birthday', this.rnd() < .5 ? 'hum' : 'whisper'); }
    c.progress = r2(1 - c.left / 90);
    if (!c.left) { c.phase = 'late'; c.after = 3; this.say('Anons', 'birthday', 'late'); }
  }
  closeBirthday(c) { this.end(c.phase === 'party', c.phase === 'party' ? Math.max(20, 80 - c.splats * 20) : 0); }
  finish_birthday(c) {
    if (c.phase === 'surprise') { c.phase = 'party'; this.s.cemalSpeed = 2; this.emit('cemalSpeed', 2); this.say('Cemal', 'birthday', 'party'); }
    this.closeBirthday(c);
  }
}
