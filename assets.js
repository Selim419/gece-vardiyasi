// Blender models. The game starts with simple shapes and swaps these in when they arrive.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { group, S } from './core.js';
import { dyn, probeAt, TOK } from './world.js';
import { custom } from './items.js';
import { PHONE } from './build.js';
import { tokG, tiles, horns, spin, cartG } from './machines.js';
import { SUITS } from './cosmetics.js';
import { models, setFactory } from './avatar.js';
const L = new GLTFLoader(), raw = {};
export const load = n => raw[n] ??= L.loadAsync(`./models/${n}.glb`).then(g => { const c = {}; for (const a of g.animations) c[a.name] = a; return models[n] = { scene: g.scene, clips: c, mesh: (pv, colors) => dress(clone(g.scene), pv, colors), make: () => animated(n, null) }; }).catch(e => { console.warn('model', n, e.message); return null; });
// Same light as everything else in the building
function dress(root, pv, colors = {}) { const seen = new Map(); root.traverse(o => { if (!o.isMesh) return; o.userData.shared = true; o.castShadow = true; o.frustumCulled = !o.isSkinnedMesh; const m = o.material; let d = seen.get(m); if (!d) { d = dyn(colors[m.name] ?? '#' + m.color.getHexString(), m.roughness, m.metalness, pv, m.emissive.getHex() ? '#' + m.emissive.getHexString() : 0); d.name = m.name; d.side = m.side; if (m.vertexColors) d.vertexColors = true; if (m.emissiveIntensity > 1) d.emissiveIntensity = m.emissiveIntensity; seen.set(m, d); } o.material = d; }); return root; }
function animated(n, look) { const M = models[n], g = group(), body = dress(clone(M.scene), g.pv, look && !look.inspector ? (SUITS.find(s => s.id === look.suit) || SUITS[0]).colors : {}); g.add(body); const mix = new T.AnimationMixer(body), act = {}; for (const k in M.clips) act[k] = mix.clipAction(M.clips[k]); for (const k of ['down']) if (act[k]) { act[k].setLoop(T.LoopOnce); act[k].clampWhenFinished = true; }
  let cur = null; const to = (k, sp = 1) => { if (!act[k]) k = act.idle ? 'idle' : Object.keys(act)[0]; if (!k) return; act[k].timeScale = sp; if (cur === k) return; act[k].reset().play(); if (cur) { act[cur].crossFadeTo(act[k], .18, false); } cur = k; };
  if (look && !look.inspector) for (const [file, at] of [[look.hat !== 'none' && 'hat_' + look.hat, 'hat'], [look.stache !== 'none' && 'stache_' + look.stache, 'face']]) if (file) load(file).then(m => { const b = body.getObjectByName(at); if (m && b) b.add(m.mesh(g.pv)); }); const head = body.getObjectByName('head'); const limbs = look && !look.inspector ? ['thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'upperarm_l', 'upperarm_r'].map(n => body.getObjectByName(n)).filter(Boolean).map(b => [b, b.quaternion.clone(), new T.Quaternion()]) : []; let wide = 0;
  return { g, body, to, update(st, dt) { if (typeof dt === 'string' || typeof st === 'number') { to(dt === 'idle' ? 'idle' : 'run'); mix.update(st); return; } const v = st.speed || 0; if (st.down) to('down'); else if (st.emote) to(st.emote); else if (st.push) to('push', Math.max(.2, v / 1.6)); else if (st.carry) v > .25 ? to('carry_walk', v / 1.2) : to('carry_idle'); else if (v > 3.9) to('run', v / 2.7); else if (v > .25) to('walk', v / 1.25); else if (st.work) to('work'); else to('idle'); mix.update(dt); wide += ((v > .25 && !st.down ? 1 : 0) - wide) * Math.min(1, dt * 8); if (wide > .02) for (const [b, rest, q] of limbs) { if (st.carry && b.name[0] === 'u') continue; q.copy(b.quaternion); b.quaternion.copy(rest).slerp(q, 1 + wide * .65); } if (head && st.pitch && !st.down) head.rotateX(-st.pitch * .45); body.scale.y = st.duck ? .72 : 1; } }; }
export const loadPeople = () => Promise.all(['worker', 'inspector', 'mouse', 'cake'].map(load)).then(() => { if (models.worker) setFactory(look => animated(look.inspector && models.inspector ? 'inspector' : 'worker', look)); });
// Furniture and tools. Item models are centred between the item's two end points.
const swap = (g, m) => { g.clear(); g.add(m); };
export async function furnish() { const [tok, pump, desk, cart, phone, box, cake, crate, cap, tile] = await Promise.all(['tokamak', 'pump', 'desk', 'cart', 'phone', 'boombox', 'cake', 'crate', 'capsule', 'tile'].map(load));
  if (tok) { probeAt({ x: TOK[0], y: 2, z: TOK[2] + 4 }, tokG.pv.value); tokG.add(tok.mesh(tokG.pv)); for (let i = 0; i < 12; i++) { const n = tokG.getObjectByName('tile_' + i); if (!n) continue; n.traverse(o => { if (o.isMesh) { const m = o.material; o.material = dyn('#' + m.color.getHexString(), .7, .1, tokG.pv, '#000001'); o.material.vertexColors = m.vertexColors; tiles[i] ??= o; } }); } }
  if (pump) for (const z of [1.4, 5]) { const g = group(), m = pump.mesh(g.pv); m.scale.setScalar(2.05); g.position.set(-14.2, .18, z); g.add(m); probeAt({ x: -12.4, y: 1.6, z }, g.pv.value); const w = m.getObjectByName('wheel'); if (w) spin.push(w); }
  if (desk) { const g = group(); g.position.set(4.2, 0, 13.32); g.rotation.y = Math.PI; g.add(desk.mesh(g.pv)); probeAt({ x: 4.2, y: 1.3, z: 12.2 }, g.pv.value); }
  if (cart) { const m = cart.mesh(cartG.pv); m.rotation.y = Math.PI; swap(cartG, m); }
  if (phone) horns.forEach((h, i) => { const g = h.parent, m = phone.mesh(g.pv); g.clear(); g.add(m); horns[i] = m.getObjectByName('handset') ?? m; const [x, y, z] = PHONE[i]; probeAt({ x: x * .97, y: y + .2, z: z + (i ? 0 : .5) }, g.pv.value); });
  const prop = (k, M, y, f) => { if (M) custom[k] = g => { const m = M.mesh(g.pv, f?.col); m.position.y = y; f?.fit?.(m); g.add(m); }; };
  prop('box', box, -.17); prop('cake', cake, -.08, { fit: m => m.scale.setScalar(.8) }); prop('crate', crate, -.27, { fit: m => { m.rotation.y = Math.PI / 2; m.scale.set(1.6, 1.2, 1.15); } }); prop('tile', tile, -.17); prop('capd', cap, -.17, { col: { accent: '#2f8fa8', glow: '#2f8fa8' }, fit: m => m.scale.setScalar(.88) }); prop('capt', cap, -.17, { col: { accent: '#c9571c', glow: '#c9571c' }, fit: m => m.scale.setScalar(.88) }); }
