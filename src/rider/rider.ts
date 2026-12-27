import * as THREE from 'three';
import { clamp, lerp, smooth } from '../world/noise';
import type { Physics } from './physics';
import { drape, gear, jacketShadow, restFrame, wind } from './materials';
import { BONES, FORE, NEUTRAL, SHIN, solve, THIGH, UPPER, V, type BoneName, type Frame, type Frames, type PoseIn } from './pose';
import type { Points, Ragdoll, Joint } from './ragdoll';
import type { Grab } from './tricks';
import type { Part, SculptJob } from './sculpt.worker';

type Raw = { pos: Float32Array; nor: Float32Array; idx: Uint32Array; ao: Float32Array; deep?: Float32Array; si?: Uint16Array; sw?: Float32Array };
function geo(r: Raw) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3));
  g.setAttribute('aAo', new THREE.BufferAttribute(r.ao, 1)); g.setIndex(new THREE.BufferAttribute(r.idx, 1));
  if (r.deep) g.setAttribute('aDeep', new THREE.BufferAttribute(r.deep, 1));
  if (r.si && r.sw) { g.setAttribute('skinIndex', new THREE.BufferAttribute(r.si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(r.sw, 4)); }
  return g;
}
const lit = (g: THREE.BufferGeometry, ao = 0.85) => { g.setAttribute('aAo', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(ao), 1)); return g; };

/** Outline with sidecut, rounded and raised nose and tail. */
function boardGeo() {
  const L = 0.78, nx = 12, nz = 90, pos: number[] = [], idx: number[] = [];
  for (const top of [1, 0]) for (let j = 0; j <= nz; j++) {
    const t = Math.sin(((j / nz) * 2 - 1) * Math.PI / 2), z = t * L, a = Math.abs(t);
    const tip = a > 0.76 ? Math.sqrt(Math.max(0, 1 - ((a - 0.76) / 0.24) ** 2.2)) : 1, w = (0.124 + 0.024 * Math.min(1, a / 0.76) ** 2) * tip;
    const up = a > 0.72 ? ((a - 0.72) / 0.28) ** 1.8 * 0.085 : 0;
    for (let i = 0; i <= nx; i++) { const s = (i / nx) * 2 - 1; pos.push(s * w, up + (top ? 0.013 - 0.004 * s ** 8 : 0), z); }
  }
  const row = nx + 1, half = row * (nz + 1);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) { const a = j * row + i, b = a + 1, c = a + row, d = c + 1; idx.push(a, c, b, b, c, d, a + half, b + half, c + half, b + half, d + half, c + half); }
    for (const i of [0, nx]) { const a = j * row + i, c = a + row; i ? idx.push(a, c, a + half, c, c + half, a + half) : idx.push(a, a + half, c, c, a + half, c + half); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return lit(g, 1);
}
/** Flat strap following a curve over the boot. */
function strap(pts: number[][], width: number) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => V(p[0], p[1], p[2]))), n = 28, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const p = c.getPoint(i / n), t = c.getTangent(i / n), out = V(0, p.y - 0.06, p.z).normalize(), w = V().crossVectors(t, out).normalize();
    for (const [a, b] of [[-1, 0], [-0.8, 1], [0.8, 1], [1, 0]]) { const q = p.clone().addScaledVector(w, a * width / 2).addScaledVector(out, b * 0.006); pos.push(q.x, q.y, q.z); }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return lit(g);
}
function highback() {
  const n = 14, m = 10, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    const v = j / m, a = ((i / n) * 2 - 1) * lerp(1.25, 0.8, v), r = 0.074 + 0.012 * v; pos.push(-0.045 - Math.cos(a) * r - 0.012 * v, 0.03 + v * (0.215 + 0.02 * Math.cos(a * 2)), Math.sin(a) * r);
  }
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return lit(g);
}

export class Rider {
  root = new THREE.Group(); board = new THREE.Group(); body = new THREE.Group();
  private bones = {} as Record<BoneName, THREE.Bone>; private waist = new THREE.Bone();
  private crouch = 0.35; private crouchV = 0; private sway = 0; private swayV = 0; private swayUp = 0; private swayUpV = 0;
  private bodyLean = 0; private leanV = 0; private look = 0; private idle = 1; private tuck = 0; private air = 0; private sink = 0;
  private q = new THREE.Quaternion(); private up = V(0, 1, 0); private grab = 0; private kind: Grab = 'Indy'; private grind = 0; private mir = 0; private flipV = 0; private now: Frames | null = null;

  /** Sculpts all parts in the background and assembles them. `fine` > 1 gives a lighter mesh. */
  async build(fine = 1) {
    const rest = solve(NEUTRAL), frames: SculptJob['frames'] = {}, m4 = new THREE.Matrix4();
    for (const b of BONES) { const e = m4.makeRotationFromQuaternion(rest[b].q).elements; frames[b] = { o: rest[b].p.toArray(), r: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]] }; }
    restFrame.o.value.copy(rest.torso.p); restFrame.r.value.fromArray(frames.torso.r).transpose();
    drape.ho.value.copy(rest.hips.p); drape.hr.value.fromArray(frames.hips.r).transpose();
    const raws: Record<string, Raw> = {}, parts: Part[] = ['jacket', 'pants', 'head', 'glove', 'boot'];
    await Promise.all([0, 1, 2].map(() => new Promise<void>((ok, bad) => {
      const w = new Worker(new URL('./sculpt.worker.ts', import.meta.url), { type: 'module' });
      const feed = () => { const part = parts.shift(); if (!part) { w.terminate(); return ok(); } w.postMessage({ part, frames, len: { THIGH, SHIN, UPPER, FORE }, order: [...BONES, 'waist'], fine } satisfies SculptJob); };
      w.onmessage = e => { Object.assign(raws, e.data); feed(); }; w.onerror = e => bad(new Error(e.message || 'Rider could not be built')); feed();
    })));

    for (const b of BONES) { const o = new THREE.Bone(); o.position.copy(rest[b].p); o.quaternion.copy(rest[b].q); this.bones[b] = o; this.body.add(o); }
    const inv = BONES.map(b => new THREE.Matrix4().compose(rest[b].p, rest[b].q, V(1, 1, 1)).invert());
    // Half way between hips and chest, so the jacket bends and twists over its whole length.
    this.bend(); this.body.add(this.waist); inv.push(new THREE.Matrix4().compose(this.waist.position, this.waist.quaternion, V(1, 1, 1)).invert());
    const skeleton = new THREE.Skeleton([...BONES.map(b => this.bones[b]), this.waist], inv);
    for (const k of ['jacket', 'pants'] as const) {
      const s = new THREE.SkinnedMesh(geo(raws[k]), gear(k, { cloth: true })); s.bind(skeleton, new THREE.Matrix4()); s.castShadow = s.receiveShadow = true; s.frustumCulled = false; if (k === 'jacket') s.customDepthMaterial = jacketShadow(); this.body.add(s);
    }
    const add = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.castShadow = to !== this.bones.head || g === big; o.receiveShadow = true; to.add(o); return o; };
    const big = geo(raws.helmet); add(geo(raws.face), gear('knit'), this.bones.head); add(big, gear('helmet'), this.bones.head);
    add(geo(raws.frame), gear('plain', { color: 0x0d0f12, roughness: 0.5 }), this.bones.head); add(geo(raws.lens), gear('lens'), this.bones.head);
    const gl = geo(raws.glove), gm = gear('glove'); add(gl, gm, this.bones.handf); add(gl, gm, this.bones.handb).scale.z = -1;

    add(boardGeo(), gear('board'), this.board);
    const plastic = gear('plain', { color: 0x15171b, roughness: 0.42 }); plastic.side = THREE.DoubleSide;
    const accent = gear('plain', { color: 0xb84a1c, roughness: 0.5 }); accent.side = THREE.DoubleSide;
    const bg = geo(raws.boot), bm = gear('boot'), hb = highback(), base = lit(new THREE.BoxGeometry(0.245, 0.018, 0.105)), side = lit(new THREE.BoxGeometry(0.17, 0.035, 0.008));
    const ankle = strap([[-.055, .055, -.068], [-.005, .118, -.062], [.012, .150, 0], [-.005, .118, .062], [-.055, .055, .068]], 0.042), toe = strap([[.085, .040, -.060], [.105, .085, -.046], [.112, .104, 0], [.105, .085, .046], [.085, .040, .060]], 0.030);
    for (const [z, a] of [[-0.262, 0.26], [0.262, -0.16]]) {
      const g = new THREE.Group(); g.position.set(0, 0.013, z); g.rotation.y = a; this.board.add(g);
      add(base, plastic, g).position.y = 0.009; add(hb, plastic, g); add(ankle, accent, g); add(toe, plastic, g);
      for (const s of [-1, 1]) add(side, plastic, g).position.set(-0.01, 0.034, s * 0.062);
      add(bg, bm, g).position.y = 0.014;
    }
    this.root.add(this.board, this.body);
  }
  reset() { this.crouchV = this.swayV = this.sway = this.leanV = this.bodyLean = this.look = this.tuck = this.air = this.sink = this.grab = this.grind = this.mir = this.flipV = 0; this.crouch = 0.3; this.idle = 1; this.up.set(0, 1, 0); }

  update(p: Physics, pos: THREE.Vector3, dt: number, time: number) {
    const spd = clamp(p.speed / 14, 0, 1), s = Math.sin(p.lean), ease = (r: number) => 1 - Math.exp(-r * dt);
    this.tuck += (p.tuck * (1 - 0.45 * Math.abs(s)) - this.tuck) * ease(6); this.air += ((p.grounded || p.rail ? 0 : 1) - this.air) * ease(8);
    if (p.grab) this.kind = p.grab; this.grab += ((p.grabbing ? 1 : 0) - this.grab) * ease(p.grabbing ? 11 : 9); this.grind += ((p.rail ? 1 : 0) - this.grind) * ease(9);
    const flying = !p.grounded && !p.rail, reach = flying ? smooth(0.42, 0.12, p.left) : 0;   // legs stretch out for the landing
    this.idle += ((p.speed < 0.3 ? 1 : 0) - this.idle) * ease(3);
    // Knees are springs: they sink into a turn, soak up bumps, and rise light between turns.
    const unweight = clamp(Math.abs(p.leanVel) * 0.045, 0, 0.16);
    const want = clamp(0.15 + 0.13 * spd + 0.46 * this.tuck + 0.20 * p.brake * spd + 0.20 * Math.abs(s) - unweight + 0.17 * (p.load - 1) + 0.7 * p.landing + this.air * (0.30 + 0.48 * clamp(Math.abs(p.flipRate) / 4, 0, 1)) * (1 - reach) - 0.05 * reach + 0.24 * this.grind + 0.5 * p.charge * (p.grounded || p.rail ? 1 : 0), 0.05, 1);
    this.crouchV += ((want - this.crouch) * 120 - 16 * this.crouchV) * dt; this.crouch = clamp(this.crouch + this.crouchV * dt, 0, 1.05);
    // Arms lag behind the body, like weights on soft springs.
    this.swayV += ((p.leanVel * 0.15 - this.sway) * 52 - 8.5 * this.swayV) * dt; this.sway = clamp(this.sway + this.swayV * dt, -0.7, 0.7);
    this.swayUpV += ((clamp(1 - p.load, -1, 1) * 0.6 - this.swayUp) * 45 - 8 * this.swayUpV) * dt; this.swayUp = clamp(this.swayUp + this.swayUpV * dt, -0.6, 1);
    // The board tips first and the body follows.
    this.leanV += ((p.lean - this.bodyLean) * 420 - 34 * this.leanV) * dt; this.bodyLean += this.leanV * dt;
    // Eyes go to where the turn is heading.
    this.look += (clamp(p.yawRate * 0.42 + p.steer * 0.18 - p.slip * 0.75, -1.25, 1.25) - this.look) * ease(6.5);
    wind.value = clamp(p.speed / 24, 0, 1.3);

    const L = this.bodyLean, n = V(p.n.x, p.n.y, p.n.z);
    this.up.lerp(p.grounded ? n : V(0, 1, 0), ease(p.grounded ? 22 : 1.5)).normalize();
    // Riding switch: the body faces the other way, so sides swap over.
    const m = p.sw ? -1 : 1, yaw = p.yaw + (p.sw ? Math.PI : 0), f = V(Math.sin(yaw), 0, -Math.cos(yaw)); f.addScaledVector(this.up, -f.dot(this.up)).normalize();
    this.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.clone().cross(this.up), this.up, f.clone().negate()));
    const pw = 1 - p.surf.groom - p.surf.ice;
    this.sink += ((p.grounded ? 0.018 * pw * smooth(0, 3, p.speed) + 0.004 : 0) - this.sink) * ease(10);
    this.root.position.copy(pos).addScaledVector(this.up, -this.sink);
    // Flips turn about the middle of the body, not the board.
    if (flying) this.flipV = p.flip; else { this.flipV = Math.atan2(Math.sin(this.flipV), Math.cos(this.flipV)) * Math.exp(-9 * dt); }
    if (Math.abs(this.flipV) > 1e-3) { const F = new THREE.Quaternion().setFromAxisAngle(V(Math.cos(p.axis), 0, Math.sin(p.axis)), this.flipV), c = this.up.clone().multiplyScalar(0.62); this.root.position.add(c); this.root.position.sub(c.applyQuaternion(F)); this.q.premultiply(F); }
    this.root.quaternion.copy(this.q);
    const edge = m * clamp(p.lean * 0.95 + Math.sign(p.lean) * p.brake * 0.14 * spd, -1.1, 1.1);
    this.board.rotation.set(m * pw * 0.035 * spd * (p.grounded ? 1 : 0), 0, -edge); this.board.position.set(0, Math.abs(Math.sin(edge)) * 0.125 + 0.022, 0);
    this.body.rotation.z = -m * L * 0.9; this.body.position.set(0, this.board.position.y, 0);

    const inp: PoseIn = { crouch: this.crouch, lean: m * L, edge, tuck: this.tuck, look: m * this.look, sway: m * this.sway, swayUp: this.swayUp, skid: p.skid * p.brake, air: this.air, landing: p.landing, speed: spd, time, idle: this.idle, grab: smooth(0, 1, this.grab), kind: this.kind, flail: p.wobble, grind: this.grind };
    this.mir += ((p.sw ? 1 : 0) - this.mir) * ease(9); if (Math.abs(this.mir - (p.sw ? 1 : 0)) < 0.01) this.mir = p.sw ? 1 : 0;
    const a = solve(inp); let fr = a;
    if (this.mir > 0) { fr = mirrored(a); if (this.mir < 1) for (const b of BONES) { fr[b].p.lerp(a[b].p, 1 - this.mir); fr[b].q.slerp(a[b].q, 1 - this.mir); } }
    this.now = fr; for (const b of BONES) { this.bones[b].position.copy(fr[b].p); this.bones[b].quaternion.copy(fr[b].q); }
    drape.swing.value.set(-m * this.sway * 0.10 - 0.012 * spd, 0.05 * clamp(this.swayUp, -0.2, 1) + 0.05 * this.air * clamp(-p.v.y / 8, -0.3, 1), 0.035 * spd * m); this.lay();
  }
  private bend() { const { hips: h, torso: t } = this.bones; this.waist.position.lerpVectors(h.position, t.position, 0.5); this.waist.quaternion.slerpQuaternions(h.quaternion, t.quaternion, 0.5); }
  private lay() { this.bend(); drape.up.value.set(0, 1, 0).applyQuaternion(this.bones.hips.quaternion); (['f', 'b'] as const).forEach((k, i) => { const b = this.bones[`thigh${k}`], [a, e] = [drape.legs.value[i * 2], drape.legs.value[i * 2 + 1]]; a.copy(b.position); e.set(0, THIGH, 0).applyQuaternion(b.quaternion).add(b.position); }); }
  /** Where every joint is right now, for handing over to the falling body. */
  points(): Points {
    this.root.updateMatrixWorld(true); const f = this.now!, M = this.body.matrixWorld, B = this.board.matrixWorld, at = (fr: Frame, x = 0, y = 0, z = 0) => V(x, y, z).applyQuaternion(fr.q).add(fr.p).applyMatrix4(M);
    return { hips: at(f.torso), chest: at(f.torso, 0, 0.43, 0), head: at(f.torso, 0.02, 0.63, 0), shf: at(f.upf), shb: at(f.upb), elf: at(f.foref), elb: at(f.foreb), haf: at(f.handf), hab: at(f.handb), hif: at(f.thighf), hib: at(f.thighb), knf: at(f.shinf), knb: at(f.shinb),
      anf: V(-0.05, 0.145, -0.262).applyMatrix4(B), anb: V(-0.05, 0.145, 0.262).applyMatrix4(B), toe: V(0.145, 0.02, 0).applyMatrix4(B) };
  }
  /** Dresses the falling body: bones follow the loose joints. */
  fall(r: Ragdoll) {
    const P = (j: Joint) => r.at(j, V()) as THREE.Vector3, o = P('hips'), g = (j: Joint) => P(j).sub(o); wind.value = clamp(r.speed / 24, 0, 1);
    this.root.position.copy(o); this.root.quaternion.identity(); this.body.position.set(0, 0, 0); this.body.rotation.set(0, 0, 0);
    const set = (b: BoneName, p: THREE.Vector3, y: THREE.Vector3, x: THREE.Vector3) => { const Y = y.clone().normalize(), X = x.clone().addScaledVector(Y, -x.dot(Y)).normalize(); this.bones[b].position.copy(p); this.bones[b].quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, X.clone().cross(Y))); };
    const chest = g('chest'), acr = g('shb').sub(g('shf')), hipAcr = g('hib').sub(g('hif')), tx = chest.clone().cross(acr), hx = chest.clone().cross(hipAcr), hip = V();
    set('torso', hip, chest, tx); set('hips', hip, chest.clone().normalize().add(V().crossVectors(hipAcr, hx).normalize()), hx);
    const td = chest.clone().normalize(); set('head', chest.clone().addScaledVector(td, 0.13), g('head').sub(chest).add(td.multiplyScalar(0.1)), tx.clone().multiplyScalar(0.45).addScaledVector(acr.clone().normalize(), -tx.length() * 0.75));
    // The head bone looks along the board (-Z); turn the chest frame to match.
    { const h = this.bones.head, Y = V(0, 1, 0).applyQuaternion(h.quaternion), F = V(1, 0, 0).applyQuaternion(h.quaternion); h.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(F.clone().cross(Y), Y, F.clone().negate())); }
    const toe = g('toe').sub(g('anf').add(g('anb')).multiplyScalar(0.5));
    for (const k of ['f', 'b'] as const) {
      const limb = (a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3, spare: THREE.Vector3) => { const ab = b.clone().sub(a).normalize(), s = m.clone().sub(a); s.addScaledVector(ab, -s.dot(ab)); return s.lengthSq() > 4e-4 ? s : spare; };
      const sh = g(`sh${k}`), el = g(`el${k}`), ha = g(`ha${k}`), as = limb(sh, el, ha, tx.clone().negate()); set(`up${k}`, sh, el.clone().sub(sh), as); set(`fore${k}`, el, ha.clone().sub(el), as); set(`hand${k}`, ha, ha.clone().sub(el), as);
      const hi = g(`hi${k}`), kn = g(`kn${k}`), an = g(`an${k}`), ls = limb(hi, kn, an, toe); set(`thigh${k}`, hi, kn.clone().sub(hi), ls); set(`shin${k}`, kn, an.clone().sub(kn), ls);
    }
    drape.swing.value.set(0, 0, 0); this.lay();
    const Z = g('anb').sub(g('anf')).normalize(), T = toe.clone().addScaledVector(Z, -toe.dot(Z)).normalize(), Q = Z.clone().cross(T), al = Math.atan2(0.125, 0.195), X = T.multiplyScalar(Math.cos(al)).addScaledVector(Q, Math.sin(al)), Y = Z.clone().cross(X);
    this.board.position.copy(g('anf').add(g('anb')).multiplyScalar(0.5)).addScaledVector(X, 0.05).addScaledVector(Y, -0.145); this.board.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  }
}

/** The same pose seen in a mirror across the board: front and back limbs trade places. */
function mirrored(f: Frames): Frames {
  const flip = (a: Frame): Frame => ({ p: V(a.p.x, a.p.y, -a.p.z), q: new THREE.Quaternion(-a.q.x, -a.q.y, a.q.z, a.q.w) }), o = {} as Frames;
  for (const b of BONES) { const from = (b === 'hips' || b === 'torso' || b === 'head' ? b : b.slice(0, -1) + (b.endsWith('f') ? 'b' : 'f')) as BoneName; o[b] = flip(f[from]); }
  // The head bone looks along -Z, so mirroring it also turns it round.
  o.head.q.multiply(new THREE.Quaternion(0, 1, 0, 0)); return o;
}
