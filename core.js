// Shared state, renderer and the command bus every module talks through.
import * as T from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { dyn, U } from './world.js';
export const $ = i => document.getElementById(i), V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), pick = a => a[Math.random() * a.length | 0], r2 = x => Math.round(x * 100) / 100, r3 = x => Math.round(x * 1000) / 1000;
export const BOT = location.search.includes('bot');
// id: my player number (0 = host). players: id -> {id,name,look,p,yaw,pitch,...}. Everyone draws from here.
export const G = { state: 'menu', id: 0, room: null, players: new Map(), items: [], plant: null, tok: null, night: null, shift: 0, up: {}, bank: 0, crew: 1, t: 0, solidsDirty: false };
export const isHost = () => !G.room || G.room.isHost;
// ---- Commands: a player asks, the host does. Effects: the host tells, everybody shows.
export const cmds = {}, fx = {};
export function cmd(name, ...a) { if (isHost()) run(G.id, name, a); else G.room.sendEvent('cmd', [name, ...a]); }
export function run(who, name, a) { if (Object.hasOwn(cmds, name) && G.players.has(who)) cmds[name](who, ...a); }
export function cast(name, ...a) { fx[name]?.(...a); if (G.room?.isHost) G.room.sendEvent('fx', [name, ...a]); } // host only
export const tellOne = (who, name, ...a) => who === G.id ? fx[name]?.(...a) : G.room?.sendEvent('fx', [name, ...a], who);
// ---- Renderer
export const R = new T.WebGLRenderer({ canvas: $('gl'), powerPreference: 'high-performance' }); R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.25; R.shadowMap.enabled = true;
export const S = new T.Scene(); S.background = new T.Color(0x050706); export const cam = new T.PerspectiveCamera(72, 1, .05, 60); cam.rotation.order = 'YXZ'; S.add(cam);
const comp = new EffectComposer(R, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 })); comp.addPass(new RenderPass(S, cam)); const bloom = new UnrealBloomPass(new T.Vector2(4, 4), .38, .6, .95); { const m = bloom.materialHighPassFilter; m.fragmentShader = m.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', 'vec4 texel = texture2D( tDiffuse, vUv ); if (!(dot(texel.rgb, vec3(1.)) < 1e4) || !(dot(texel.rgb, vec3(1.)) > -1e4)) texel = vec4(0.);'); m.needsUpdate = true; } comp.addPass(bloom); // one invalid pixel must not black out the screen
 comp.addPass(new OutputPass());
export const grade = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: { value: 0 }, rad: { value: 0 }, faint: { value: 0 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 v;uniform sampler2D tDiffuse;uniform float t,rad,faint;void main(){vec2 d=v-.5;float r=dot(d,d);vec2 o=d*(r*.008+faint*.03*sin(t*3.));vec3 c=vec3(texture2D(tDiffuse,v-o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v+o).b);c=pow(c,vec3(1.04,.98,1.06));c*=1.-r*(.95+faint*2.4);c*=1.-faint*.45;float g=fract(sin(dot(floor(gl_FragCoord.xy)+fract(t*7.)*91.,vec2(12.9,78.2)))*43758.5);c+=(g-.5)*(.035+rad*.16);c+=step(.9994-rad*.004,g)*rad*.8;if(!(dot(c,vec3(1.))<1e4))c=vec3(0.);gl_FragColor=vec4(max(c,0.),1.);}' }); comp.addPass(grade);
export const view = { pr: Math.min(devicePixelRatio, 1.25), slow: 0, auto: true, shadow: true };
export const size = () => { R.setPixelRatio(view.pr); R.setSize(innerWidth, innerHeight, false); comp.setPixelRatio(view.pr); comp.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }; addEventListener('resize', size); size();
const QUALITY = { auto: [1.25, 1, 1], low: [.7, 0, 0], mid: [1, 1, 1], high: [2, 1, 1] }; export function quality(q) { const [pr, glow, shadow] = QUALITY[q] ?? QUALITY.auto; view.pr = Math.min(devicePixelRatio, pr); view.auto = q === 'auto'; view.slow = 0; view.shadow = !!shadow; bloom.enabled = !!glow; size(); }
export function render(raw) { if (view.auto && raw < 200) { view.slow = raw > 27 ? view.slow + 1 : Math.max(0, view.slow - .5); if (view.slow > 50 && view.pr > .6) { view.pr -= .12; view.slow = 0; size(); } } comp.render(); }
export const blast = new T.PointLight(0xff8a30, 0, 14, 1.4); S.add(blast);
// ---- Small modelling helpers for moving objects. Each group has one light probe.
export const group = (parent = S) => { const g = new T.Group(); g.pv = { value: V(.5, 0, 1) }; parent.add(g); return g; };
export const part = (g, geo, c, x = 0, y = 0, z = 0, o = {}) => { const m = new T.Mesh(geo, dyn(c, o.r ?? .5, o.m ?? 0, g.pv, o.e)); m.position.set(x, y, z); m.castShadow = o.s ?? true; g.add(m); return m; };
export const cyl = (r, h, q = r, n = 20) => new T.CylinderGeometry(q, r, h, n), box = (w, h, d, r = .02) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 3, h / 3, d / 3)), ball = (r, a = 20, b = 14) => new T.SphereGeometry(r, a, b), tor = (R0, r, a = 8, b = 18, arc = 6.2832) => new T.TorusGeometry(R0, r, a, b, arc), pill = (r, l) => new T.CapsuleGeometry(r, l, 4, 12);
// ---- Particles
const PN = 900, pg = new T.BufferGeometry(), pp = new Float32Array(PN * 3), pc = new Float32Array(PN * 4), P = Array.from({ length: PN }, () => ({ t: 1, l: 0, p: V(), v: V(), s: 0, c: [0, 0, 0], g: 0 })); let pi = 0; pg.setAttribute('position', new T.BufferAttribute(pp, 3)); pg.setAttribute('c', new T.BufferAttribute(pc, 4));
const pts = new T.Points(pg, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, uniforms: { px: { value: 700 }, ...U }, vertexShader: 'attribute vec4 c;uniform float px;varying vec3 q;void main(){q=c.rgb;vec4 m=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(500.,c.a*px/max(.2,-m.z));}', fragmentShader: 'varying vec3 q;uniform float uMain;void main(){float r=length(gl_PointCoord*2.-1.),a=pow(max(0.,1.-r),1.4);float hot=step(1.01,q.r);gl_FragColor=vec4(q*a*mix(.12+.88*uMain,1.,hot)*mix(.45,1.,hot),a*mix(.3,.05,hot));}' })); pts.frustumCulled = false; S.add(pts);
export const puff = (p, v, l, s, c, g = 0) => { const q = P[pi = (pi + 1) % PN]; q.p.copy(p); q.v.copy(v); q.l = l; q.t = 0; q.s = s; q.c = c; q.g = g; };
export function particles(dt) { P.forEach((q, i) => { const k = q.t / (q.l || 1); if (k >= 1) { pc[i * 4 + 3] = 0; return; } q.t += dt; q.v.y -= q.g * dt; q.v.multiplyScalar(1 - dt * 1.2); q.p.addScaledVector(q.v, dt); if (q.p.y < .03) q.v.y = 0; const f = 1 - k; pp.set([q.p.x, q.p.y, q.p.z], i * 3); pc.set([q.c[0] * f, q.c[1] * f, q.c[2] * f, q.s * (q.g ? 1 : .6 + k * 1.4)], i * 4); }); pg.attributes.position.needsUpdate = pg.attributes.c.needsUpdate = true; pts.material.uniforms.px.value = innerHeight * view.pr * .7; }
