import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sound } from './audio';
import { ChaseCamera } from './camera';
import { Input } from './input';
import { clock, fmt, Menu } from './menu';
import { Replay } from './replay';
import { landPoints, Score } from './score';
import { save, saved } from './store';
import { DT, Physics, type Ev } from './rider/physics';
import { Ragdoll } from './rider/ragdoll';
import { riderLamp, riderSun } from './rider/materials';
import { Rider } from './rider/rider';
import { aimSun, Sky } from './world/day';
import { Snowfall } from './world/snowfall';
import { lampHere, Spray } from './world/spray';
import { Tracks } from './world/tracks';
import { height, sunAt } from './world/mountain';
import { clamp, lerp, smooth } from './world/noise';
import { LAMP_H, lampAt, lamps, nearSolids } from './world/props';
import { sunDir, SUN_COLOR, worldUniforms } from './world/sky';
import { buildWorld } from './world/world';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('#view'), antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.7;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(56, 1, 0.3, 16000);

const sun = new THREE.DirectionalLight(SUN_COLOR, 4.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 2.5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 90 });
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1), sky = new Sky(sun, hemi, renderer);
scene.add(sun, sun.target, hemi);
aimSun(saved.day); sky.set(saved.day, saved.weather, true);
/** Phones get a lighter mountain, a smaller snow map and fewer flakes. */
const phone = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 820;

const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.6, 1.25);
composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());
// Built-in graphics chips start lighter, so the first seconds are smooth too.
const chip = (() => { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : ''; })();
let lite = false, scale = 1, cap = 1.5;
function resize() {
  const w = innerWidth, h = innerHeight; if (!w || !h) return;
  cam.aspect = w / h; cam.updateProjectionMatrix();
  const pr = Math.min(devicePixelRatio, cap) * scale;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h);
}
addEventListener('resize', resize); resize();

type State = 'load' | 'menu' | 'ride' | 'pause' | 'done';
let state: State = 'load', mode: 'score' | 'free' = 'score';
const phys = new Physics(), rider = new Rider(), chase = new ChaseCamera(cam), input = new Input($('#ring'), renderer.domElement);
const tracks = new Tracks(renderer, phone ? 1024 : 2048), spray = new Spray(phone ? 3500 : 8000), flakes = new Snowfall(phone ? 2600 : 6500), score = new Score(), replay = new Replay();
scene.add(rider.root, spray.mesh, flakes.mesh);
if (matchMedia('(prefers-reduced-motion:reduce)').matches) chase.shaky = 0;
const hint = $('#hint'), num = $('#speed b'), kind = $('#snow'), trickEl = $('#trick'), pointsEl = $('#points b'), clockEl = $('#clock'), comboEl = $('#combo'), body = new Ragdoll();
let world: Awaited<ReturnType<typeof buildWorld>> | null = null;
let pace = 1, fallenFor = 0, runTime = 0, topSpeed = 0;
let ready = false, riding = false, acc = 0, time = 0, sunVis = 1;
const prev = new THREE.Vector3(), now = new THREE.Vector3(), pos = new THREE.Vector3(), posts = lamps();

// ---- sound: starts with the first touch or key, as browsers require ---------
let sound: Sound | null = null;
function wake() {
  if (sound) { const c = sound.ctx as AudioContext; if (c.state === 'suspended' && !document.hidden) void c.resume(); return; }
  try { sound = new Sound(new AudioContext({ latencyHint: 'interactive' })); sound.volumes(saved.sound / 10, saved.music / 10); sound.play(); } catch { sound = null; }
}
for (const e of ['pointerup', 'touchend', 'keydown', 'click']) addEventListener(e, wake);
document.addEventListener('visibilitychange', () => { const c = sound?.ctx as AudioContext | undefined; if (document.hidden) { if (state === 'ride') setState('pause'); void c?.suspend(); } else void c?.resume(); });
const buzz = (ms: number) => { if (input.device === 'touch') navigator.vibrate?.(ms); };

// ---- what is on screen ------------------------------------------------------
const shift = new THREE.Vector2(), from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 50, k: 0 };
function setState(s: State) {
  state = s; document.body.dataset.state = s; document.body.dataset.mode = mode; input.active = s === 'ride'; input.release(); acc = 0;
  menu.show(s === 'menu' ? 'menu' : s === 'pause' ? 'paused' : s === 'done' ? 'done' : ''); if (s === 'pause') sound?.quiet();
}
/** The camera glides from wherever it is now into the ride, instead of cutting. */
const glide = () => { from.p.copy(cam.position); from.q.copy(cam.quaternion); from.fov = cam.fov; from.k = 1; };
function reset() {
  phys.reset(); rider.reset(); score.reset(); replay.clear(); riding = false; acc = 0; pace = 1; runTime = topSpeed = 0; trickEl.className = ''; tip(''); chase.snap(); $('#tag').className = '';
  now.set(phys.p.x, phys.p.y, phys.p.z); prev.copy(now); pos.copy(now); tracks.reset(now.x, now.z); spray.reset(); spray.start(now);
}
/** A small push so the first metres flow. */
const push = () => { riding = true; phys.v.z = -5.5; };
function begin(m: 'score' | 'free') { if (!ready) return; const near = state === 'menu'; mode = m; if (near) glide(); reset(); push(); setState('ride'); saved.runs++; save(); }
function finish() {
  score.bank(); const best = mode === 'score' && score.total > saved.best; if (best) { saved.best = score.total; save(); }
  const facts: [string, string][] = []; if (mode === 'score' && score.best.name) facts.push(['Best trick', score.best.name]); facts.push(['Top speed', `${Math.round(topSpeed * 3.6)} km/h`]); if (mode === 'score') facts.push(['Time', clock(runTime)]);
  menu.results(mode === 'score' ? score.total : null, best, facts); trickEl.className = ''; if (best) sound?.chime(1);
  replay.close(); if (replay.ready) { replay.begin(); $('#tag').textContent = replay.name; $('#tag').className = 'on'; } setState('done');
}
let relightAt: ReturnType<typeof setTimeout> | undefined;
const menu = new Menu({
  start: begin, again: () => begin(mode), menu: () => { reset(); setState('menu'); }, resume: () => setState('ride'), quality: () => setQuality(), volume: () => sound?.volumes(saved.sound / 10, saved.music / 10), click: () => sound?.click(),
  light() { sky.set(saved.day, saved.weather); clearTimeout(relightAt); relightAt = setTimeout(() => { aimSun(saved.day); void world?.relight(); }, 260); },
}, input);
input.onRestart = () => begin(mode); input.onPause = () => setState('pause'); $('#pauseBtn').onclick = () => { if (state === 'ride') setState('pause'); };

// ---- short tips, only on the first two runs ----------------------------------
const TIPS = {
  keys: ['<span><kbd>←</kbd><kbd>→</kbd> carve</span><span><kbd>↑</kbd> tuck</span><span><kbd>↓</kbd> brake</span>', 'Hold <kbd>Space</kbd> to crouch, let go to jump', '<span><kbd>←</kbd><kbd>→</kbd> spin</span><span><kbd>↑</kbd><kbd>↓</kbd> flip</span><span><kbd>Space</kbd> grab</span>', '<kbd>Space</kbd> get up'],
  pad: ['<span>Stick to carve</span><span><kbd>RT</kbd> tuck</span><span><kbd>LT</kbd> brake</span>', 'Hold <kbd>A</kbd> to crouch, let go to jump', '<span>Stick to spin and flip</span><span><kbd>A</kbd> grab</span>', '<kbd>A</kbd> get up'],
  touch: ['<span>Left thumb steers</span><span>Up to tuck, down to brake</span>', '<span>Right thumb: hold to crouch,</span><span>let go to jump</span>', '<span>Left thumb spins and flips</span><span>Right thumb grabs</span>', 'Tap to get up'],
};
let tipNow = '';
function tip(html: string) { if (html === tipNow) return; tipNow = html; if (html) hint.innerHTML = html; hint.classList.toggle('on', !!html); }
function tips() {
  const T = TIPS[input.device]; if (phys.crashed) return tip(fallenFor > 0.55 ? T[3] : ''); if (saved.runs > 2) return tip('');
  if (!phys.grounded && !phys.rail && phys.hang > 1.0) return tip(T[2]);
  tip(runTime > 0.6 && runTime < 7 ? T[0] : runTime > 9 && runTime < 15 ? T[1] : '');
}

function tick() {
  prev.copy(now);
  if (phys.crashed) tumble();
  else if (riding) {
    phys.step(input); replay.record(phys); topSpeed = Math.max(topSpeed, phys.speed); if (!phys.finished) runTime += DT;
    if (phys.events.length) for (const e of phys.events.splice(0)) happened(e);
    if (mode === 'score') { const b = score.tick(DT, phys.grounded); if (b > 0) { pointsEl.style.setProperty('--n', '1'); sound?.chime(b / 4000); } }
  }
  now.set(phys.p.x, phys.p.y, phys.p.z);
}
let thudAt = 0;
function tumble() {
  const pw = 1 - phys.surf.groom - phys.surf.ice; body.step(DT, pw); fallenFor += DT;
  nearSolids(phys.p.z, s => { if (Math.hypot(s.x - body.p[0], s.z - body.p[2]) < s.wide + 2) body.block(s.x, s.z, s.kind === 'tree' ? s.r + (s.wide * 0.6 - s.r) * Math.min(1, fallenFor * 2) : s.r, height(s.x, s.z) + s.top); });
  if (body.hit > 1.6 && time - thudAt > 0.12) { thudAt = time; sound?.thud(body.hit); }
  if (body.hit > 1.6) spray.burst(body.hitAt, body.v, Math.min(1.6, body.hit / 7), pw, time);
  phys.p.x = body.p[0]; phys.p.y = body.p[1] - 0.45; phys.p.z = body.p[2]; Object.assign(phys.v, body.v); phys.speed = body.speed; phys.grounded = false;
  if (body.rest > 0.8 || fallenFor > 5) getUp();
}
/** Straight back on the board. The run goes on from the nearest clear bit of the safe line. */
function getUp() {
  phys.recover(); rider.reset(); now.set(phys.p.x, phys.p.y, phys.p.z); prev.copy(now); pos.copy(now); chase.swing(phys.yaw); spray.start(now);
}
input.onPress = () => { if (phys.crashed && fallenFor > 0.55) getUp(); };
function say(name: string, note = '', tone = '') { trickEl.innerHTML = `<b>${name}</b>${note ? `<span>${note}</span>` : ''}`; trickEl.className = ''; void trickEl.offsetWidth; trickEl.className = `on ${tone}`; saidAt = time; }
let saidAt = 0;
const events: Ev[] = [];
function happened(e: Ev) {
  if (import.meta.env.DEV) events.push(e);
  const count = mode === 'score', plus = (p: number) => (count && p ? `+${fmt(p)}` : '');
  if (e.type === 'jump') { replay.jump(); sound?.pop(); }
  else if (e.type === 'crash') {
    rider.update(phys, now, DT, time); body.start(rider.points(), phys.v, e.spin, DT); fallenFor = 0; trickEl.className = ''; replay.spoil(); sound?.thud(phys.speed * 0.5); if (phys.hitBy) sound?.knock(); buzz(60);
    spray.burst(now, phys.v, 1.4, 1, time); if (score.drop() && count) say('Combo lost');
  } else if (e.type === 'land') {
    const raw = landPoints(e.trick, e.quality), name = e.trick.name || (e.trick.air > 1.1 ? `${e.trick.air.toFixed(1)} s air` : ''); sound?.land(e.impact + 1.5, 1 - phys.surf.groom - phys.surf.ice); buzz(Math.min(40, e.impact * 4));
    replay.land(raw + e.trick.air * 60, e.trick.name || 'Big air'); if (!name) return;
    const got = count ? score.add(e.trick.name || 'Air', raw, !!e.trick.name || e.trick.air > 1.1) : 0; say(name, [e.quality === 'clean' ? 'Clean' : e.quality === 'sketchy' ? 'Sketchy' : '', plus(got)].filter(Boolean).join(' '), e.quality); if (e.quality === 'clean') sound?.chime(raw / 1500);
  } else if (e.type === 'rail') { sound?.knock(); replay.jump(); }
  else if (e.type === 'railEnd') { const got = count ? score.add(e.style, 60 + e.metres * (e.style === 'Boardslide' ? 22 : 15)) : 0; say(e.style, `${Math.round(e.metres)} m ${plus(got)}`, 'clean'); replay.land(120 + e.metres * 14, e.style); }
  else if (e.type === 'near') { sound?.near(); const got = count ? score.add('Near miss', 60, false) : 0; if (time - saidAt > 1.2) say('Near miss', plus(got)); }
  else if (e.type === 'bump') { sound?.knock(); buzz(20); }
}
/** Slow, floating view of the rider at the peak. */
function orbit(at: THREE.Vector3, cut: boolean) {
  const a = 2.02 + Math.sin(time * 0.11) * 0.26, r = cam.aspect < 1 ? 5.6 : 4.3, want = new THREE.Vector3(at.x + Math.sin(a) * r, 0, at.z - Math.cos(a) * r); want.y = Math.max(at.y + 0.75 + Math.sin(time * 0.17) * 0.12, height(want.x, want.z) + 0.6);
  cam.position.copy(want); cam.lookAt(at.x, at.y + 1.0, at.z); const fov = cam.aspect < 1 ? 50 : 38; if (cut || Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
}
function present(dt: number, alpha: number) {
  time += dt; if (time - saidAt > 2.2 && trickEl.className) trickEl.className = '';
  const again = state === 'done' && replay.ready, who = again ? replay.ghost : phys;
  worldUniforms.uTime.value = time;
  if (again) {
    const fresh = replay.play(dt * replay.pace); pos.copy(replay.pos); if (fresh) { rider.reset(); tracks.reset(pos.x, pos.z); spray.reset(); spray.start(pos); } dt *= replay.pace;
  } else pos.lerpVectors(prev, now, alpha);
  worldUniforms.uFocus.value.set(pos.x, pos.y + 0.5, pos.z);
  if (who.crashed) rider.fall(body); else rider.update(who, pos, dt, time);
  if (again) replay.camera(cam, dt, replay.fresh); else if (state === 'menu' || state === 'load') orbit(pos, false); else chase.update(phys, pos, dt, time);
  if (from.k > 0) { from.k = Math.max(0, from.k - dt / 1.25); const k = from.k * from.k * (3 - 2 * from.k); cam.position.lerp(from.p, k); cam.position.y = Math.max(cam.position.y, height(cam.position.x, cam.position.z) + 0.5); cam.quaternion.slerp(from.q, k); cam.fov = lerp(cam.fov, from.fov, k); cam.updateProjectionMatrix(); }
  aside(dt);
  tracks.update(who, pos, phys.crashed && phys.p.y + 0.45 - height(pos.x, pos.z) < 0.45); spray.update(who, pos, dt, time);
  sunVis += (sunAt(pos.x, pos.y + 0.9, pos.z) * (world?.shade(pos.x, pos.z) ?? 1) - sunVis) * Math.min(1, dt * 14); riderSun.value = sunVis;
  sky.update(dt); flakes.update(cam.position, dt, sky.fall, lite);
  const night = worldUniforms.uNight.value; lampHere.value = night > 0.01 ? lampAt(pos.x, pos.z) * night : 0;
  if (night > 0.01) { let b = posts[0], bd = 1e9; for (const l of posts) { const e = (l.x - pos.x) ** 2 + (l.z - pos.z) ** 2; if (e < bd) { bd = e; b = l; } } riderLamp.value.set(b.x - b.side * 1.2, height(b.x, b.z) + LAMP_H, b.z, night * (1 - smooth(500, 900, bd))); } else riderLamp.value.w = 0;
  world?.detailAt(-pos.z, lite); world?.poles.update(pos.x, pos.y, pos.z, who.v.x, who.v.z, dt);
  sun.target.position.copy(pos); sun.position.copy(pos).addScaledVector(sunDir, 45);
}
/** Moves the picture aside so the rider is never behind a menu. */
function aside(dt: number) {
  const open = state === 'menu' || state === 'done' || state === 'load', tall = cam.aspect < 1, x = open && !tall ? 0.17 : 0, y = open && tall ? 0.24 : 0, k = 1 - Math.exp(-dt * 4); shift.x += (x - shift.x) * k; shift.y += (y - shift.y) * k;
  if (Math.abs(shift.x) + Math.abs(shift.y) > 0.002) cam.setViewOffset(innerWidth, innerHeight, -shift.x * innerWidth, shift.y * innerHeight, innerWidth, innerHeight); else if (cam.view?.enabled) cam.clearViewOffset();
}
function hear() {
  if (!sound) return; const again = state === 'done' && replay.ready, p = again ? replay.ghost : phys, moving = state === 'ride' || again;
  sound.ride({ speed: moving ? p.speed : 0, lean: p.lean, skid: p.skid, powder: Math.max(0, 1 - p.surf.groom - p.surf.ice), groom: p.surf.groom, ice: p.surf.ice, ground: p.grounded && !p.crashed, rail: p.rail?.kind ?? '', air: p.air, height: 1 - smooth(200, 1700, -pos.z) * 0.75, storm: worldUniforms.uStorm.value, night: worldUniforms.uNight.value, riding: state === 'ride', pace: again ? replay.pace : pace });
}
let hudAt = 0, shown = 0;
function updateHud() {
  if (time - hudAt < 0.06) return; hudAt = time;
  num.textContent = String(Math.round(phys.speed * 3.6));
  kind.textContent = !phys.grounded ? '' : phys.surf.ice > 0.5 ? 'Ice' : phys.surf.groom > 0.5 ? 'Groomed' : 'Powder';
  if (mode === 'score') {
    shown = score.total < shown ? score.total : Math.abs(score.total - shown) < 8 ? score.total : lerp(shown, score.total, 0.35); pointsEl.textContent = fmt(shown); clockEl.textContent = clock(runTime);
    comboEl.classList.toggle('on', score.pot > 0); if (score.pot) { (comboEl.firstElementChild as HTMLElement).textContent = `${fmt(score.pot)}${score.times > 1 ? ` × ${score.times}` : ''}`; (comboEl.lastElementChild as HTMLElement).style.transform = `scaleX(${clamp(score.hold, 0, 1)})`; }
  }
  tips();
}
/** Fewer triangles, a smaller shadow map and lighter edge smoothing. */
function setLite(v: boolean) {
  if (lite === v) return; lite = v; const s = v ? 1024 : 2048; sun.shadow.mapSize.set(s, s); sun.shadow.map?.dispose(); sun.shadow.map = null;
  for (const t of [composer.renderTarget1, composer.renderTarget2]) { t.samples = v ? 2 : 4; t.dispose(); }
}
const modest = phone || (/Intel|UHD|Iris|Mali|Adreno|PowerVR|Apple GPU|SwiftShader|Basic Render/i.test(chip) && !/Arc/i.test(chip) && !/Mac/.test(navigator.platform));
function setQuality() {
  const q = saved.quality; slowMs = count = 0;
  if (q === 'auto') { cap = 1.5; scale = modest ? 0.72 : 1; setLite(modest); } else if (q === 'low') { cap = 1; scale = 0.75; setLite(true); } else if (q === 'medium') { cap = 1.25; scale = 0.9; setLite(true); } else { cap = 2; scale = 1; setLite(false); }
  resize();
}
/** Auto quality: drops resolution in small steps if the machine cannot hold 60 fps. */
let slowMs = 0, count = 0;
function adapt(ms: number) {
  if (ms > 100 || saved.quality !== 'auto' || state === 'pause') return;   // hidden tab, loading, or the player chose
  slowMs += ms; if (++count < 50) return;
  const avg = slowMs / count; slowMs = count = 0;
  if (avg > 18.5 && scale > 0.56) { scale = Math.max(0.55, scale * (avg > 24 ? 0.8 : 0.9)); if (scale < 0.82) setLite(true); resize(); }
}
// If the graphics driver resets, wait for it and carry on from the same spot.
let lost = false;
renderer.domElement.addEventListener('webglcontextlost', () => { lost = true; });
renderer.domElement.addEventListener('webglcontextrestored', () => { lost = false; resize(); tracks.reset(now.x, now.z); });
let last = 0;
function frame(t: number) {
  requestAnimationFrame(frame);
  const ms = t - last, dt = Math.min(0.05, Math.max(0.0001, ms / 1000)); last = t;
  if (!ready || paused || lost) return;
  adapt(ms);
  input.poll();
  if (state === 'pause') { time += 0; sky.update(dt); composer.render(); return; }
  if (state === 'ride') {
    // A breath of slow motion at the top of big jumps.
    const k = phys.air / phys.hang, slow = !phys.grounded && !phys.rail && !phys.crashed && phys.hang > 1.35 && k > 0.30 && k < 0.50;
    pace += ((slow ? 0.40 : 1) - pace) * (1 - Math.exp(-dt * 8)); const step = dt * pace; acc += step;
    while (acc >= DT) { tick(); acc -= DT; }
    present(step, acc / DT); updateHud(); if (phys.finished && phys.speed < 3 && !phys.crashed) finish();
  } else present(dt, 1);
  hear(); composer.render();
}
let paused = false;
setQuality();
const t0 = performance.now(), phases: Record<string, number> = {};
const mark = (k: string) => { phases[k] = Math.round(performance.now() - t0); };
Promise.all([buildWorld(scene, f => { $('#load i').style.transform = `scaleX(${f * 0.92})`; }, renderer.capabilities.maxTextureSize, phone, o => renderer.compileAsync(o, cam, scene)).then(l => { mark('world'); return l; }), rider.build(phone ? 1.4 : 1).then(() => mark('rider'))]).then(async ([w]) => {
  world = w; w.ready.catch(e => console.error('The lower mountain could not be finished', e));
  reset(); shift.set(cam.aspect < 1 ? 0 : 0.17, cam.aspect < 1 ? 0.24 : 0); present(0.016, 1);
  await renderer.compileAsync(scene, cam); mark('shaders');
  composer.render(); ready = true; setState('menu'); $('#load i').style.transform = 'none'; $('#load').classList.add('off');
  if (import.meta.env.DEV) Object.assign((window as any).game, { phases, loadMs: Math.round(performance.now() - t0) });
}).catch(e => { console.error(e); $('#load div').remove(); const p = document.createElement('p'); p.textContent = 'The mountain could not be built. Please reload the page.'; $('#load').append(p); });

if (import.meta.env.DEV) {
  // Test hook: drive the game by script, without waiting for real time.
  (window as any).game = {
    phys, cam, body, score, replay, sky, saved, menu, input, begin, finish, setState, setQuality, get state() { return state; }, get sound() { return sound; }, get world() { return world; }, wake, get time() { return time; },
    async light(d: any, w: any) { saved.day = d; saved.weather = w; menu.paint(); sky.set(d, w, true); aimSun(d); const t = performance.now(); await world!.relight(); return Math.round(performance.now() - t); }, events, getUp, renderer, scene, composer, sun, rider, tracks, spray,
    run(seconds: number, drive: (p: Physics, t: number) => { steer?: number; tuck?: number; brake?: number; jump?: number }) {
      paused = true; if (state !== 'ride') setState('ride'); if (!riding) push();
      for (let i = 0; i < seconds * 60; i++) {
        const c = drive(phys, i / 60); input.steer = c.steer ?? 0; input.tuck = c.tuck ?? 0; input.brake = c.brake ?? 0; input.jump = c.jump ?? 0;
        tick(); tick(); present(1 / 60, 1);
      }
      updateHud(); composer.render();
    },
    setScale(v: number) { scale = v; resize(); }, get scale() { return scale; }, get lite() { return lite; },
    /** Close-up: camera placed around the rider in degrees, metres and height. */
    shot(az: number, dist: number, h = 1, fov = 40, look = 0.85) {
      paused = true; cam.clearViewOffset(); const a = phys.yaw + az * Math.PI / 180;
      cam.position.set(pos.x + Math.sin(a) * dist, pos.y + h, pos.z - Math.cos(a) * dist); cam.lookAt(pos.x, pos.y + look, pos.z); cam.fov = fov; cam.updateProjectionMatrix(); composer.render();
    },
    pause(v: boolean) { paused = v; }, restart() { from.k = 0; shift.set(0, 0); reset(); setState('ride'); }, snap() { now.set(phys.p.x, phys.p.y, phys.p.z); prev.copy(now); chase.snap(); spray.start(now); tracks.reset(now.x, now.z); }, lod(d: number) { world?.detailAt(d, lite); },
  };
  import('./dev').then(m => { m.devTools((window as any).game, THREE); });
}
requestAnimationFrame(frame);
