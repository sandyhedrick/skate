// Turns riding state into a body pose. Pure maths, so the same solver gives the sculpting
// pose (neutral stance) and every frame of movement.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../world/noise';
import type { Grab } from './tricks';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const THIGH = 0.45, SHIN = 0.44, UPPER = 0.30, FORE = 0.27;
export const BONES = ['hips', 'torso', 'head', 'upf', 'foref', 'handf', 'upb', 'foreb', 'handb', 'thighf', 'shinf', 'thighb', 'shinb'] as const;
export type BoneName = (typeof BONES)[number];
export interface Frame { p: THREE.Vector3; q: THREE.Quaternion }
export type Frames = Record<BoneName, Frame>;

export interface PoseIn {
  crouch: number; lean: number; edge: number; tuck: number; look: number; sway: number; swayUp: number;
  skid: number; air: number; landing: number; speed: number; time: number; idle: number;
  grab: number; kind: Grab; flail: number; grind: number;
}
export const NEUTRAL: PoseIn = { crouch: 0.42, lean: 0, edge: 0, tuck: 0, look: 0, sway: 0, swayUp: 0.25, skid: 0, air: 0, landing: 0, speed: 0, time: 0, idle: 0, grab: 0, kind: 'Indy', flail: 0, grind: 0 };

/** Which hand reaches where on the board (body frame), and how the upper body helps: extra bend, lean over the toes, towards the nose. */
const GRABS: Record<Grab, { front: boolean; at: [number, number, number]; bend: number; over: number; nose: number }> = {
  Indy: { front: false, at: [0.155, 0.06, 0.03], bend: 0.42, over: 0.05, nose: 0.10 }, Melon: { front: true, at: [-0.15, 0.06, -0.02], bend: 0.10, over: -0.30, nose: 0.02 },
  Stalefish: { front: false, at: [-0.15, 0.06, 0.09], bend: 0.12, over: -0.26, nose: 0.28 }, Nose: { front: true, at: [0.06, 0.10, -0.60], bend: 0.36, over: 0, nose: 0.42 }, Tail: { front: false, at: [0.03, 0.11, 0.57], bend: 0.16, over: 0, nose: -0.78 },
};
const M = new THREE.Matrix4();
/** Frame with Y along `y` and X as close to `x` as possible. */
function frame(p: THREE.Vector3, y: THREE.Vector3, x: THREE.Vector3): Frame {
  const Y = y.clone().normalize(), X = x.clone().addScaledVector(Y, -x.dot(Y)).normalize();
  return { p, q: new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(X, Y, X.clone().cross(Y))) };
}
/** Middle joint of a two-part limb bending towards `pole`; pulls `b` in if out of reach. */
function joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  const ab = b.clone().sub(a), len = clamp(ab.length(), 0.12, (l1 + l2) * 0.995); ab.normalize();
  b.copy(a).addScaledVector(ab, len);
  const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = pole.clone().addScaledVector(ab, -pole.dot(ab)).normalize();
  return { mid: a.clone().addScaledVector(ab, x).addScaledVector(side, h), side };
}

/** Body frame: X = towards the toes, Y = up through the body, -Z = nose of the board. */
export function solve(s: PoseIn): Frames {
  const c = clamp(s.crouch, 0, 1.05), sl = Math.sin(s.lean), heel = Math.max(0, -sl), toe = Math.max(0, sl), t = s.time;
  const rel = -(s.edge - s.lean * 0.9), Z = V(0, 0, 1);
  const ankle = (z: number) => V(-0.05, 0.145, z).applyAxisAngle(Z, rel);
  const breath = Math.sin(t * 1.5) * 0.004 * (1 - s.speed);

  // Hips: over the board, sitting back on heels or driving forward over the toes.
  const gr = GRABS[s.kind], g = s.grab, shift = s.idle * Math.sin(t * 0.55) * 0.035;
  const hip = V(-0.055 - 0.13 * c - 0.05 * heel + 0.15 * toe, lerp(lerp(0.985, 0.53, Math.min(1, c)) + breath, 0.44, g), 0.025 - 0.05 * s.tuck + 0.03 * s.air + shift - g * gr.nose * 0.24);
  // Legs have a fixed length: when a foot would lift off the board, the hips come down to it instead.
  const hq0 = frame(V(), V(-s.lean * 0.05 + 0.18 * c, 1, 0), V(1, 0, -0.35)).q;
  for (let i = 0; i < 5; i++) for (const z of [-1, 1]) { const to = ankle(z * 0.262).sub(V(0, -0.02, z * 0.092).applyQuaternion(hq0).add(hip)), over = to.length() - (THIGH + SHIN) * 0.975; if (over > 0) hip.addScaledVector(to.normalize(), over); }
  // Chest opens towards the nose and stays quieter than the board.
  const twist = 0.60 + 0.28 * s.tuck + s.look * 0.42 + 0.10 * heel;
  const bend = 0.16 + 0.60 * c - 0.20 * toe + 0.24 * heel + 0.18 * s.tuck + g * gr.bend + 0.10 * s.flail * Math.sin(t * 13);
  const chestF = V(Math.cos(twist), 0, -Math.sin(twist));
  const up = V(0, Math.cos(bend), 0).addScaledVector(chestF, Math.sin(bend))
    .add(V(-s.lean * 0.30 - s.sway * 0.10 + g * gr.over + 0.22 * s.flail * Math.sin(t * 9.5), 0, -0.07 - 0.14 * s.tuck + 0.05 * s.skid - g * gr.nose)).normalize();
  const torso = frame(hip.clone(), up, chestF);
  const at = (x: number, y: number, z: number) => V(x, y, z).applyQuaternion(torso.q).add(hip);

  const head = at(0.025, 0.565, 0);
  const hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05 - 0.16 * s.tuck + 0.10 * s.landing + s.idle * 0.04 * Math.sin(t * 0.8), -0.16 - s.look * 0.75 - s.idle * 0.45 * smooth(0.3, 0.9, Math.sin(t * 0.37)), s.lean * 0.50, 'YXZ'));
  const f = { hips: frame(hip.clone(), V(-s.lean * 0.05, 1, 0).addScaledVector(V(1, 0, 0), 0.18 * c), V(1, 0, -0.35)), torso, head: { p: head, q: hq } } as Frames;

  for (const [k, z] of [['f', -1], ['b', 1]] as const) {
    // Legs: knees track over the toes, front and back leg slightly apart.
    const h = V(0, -0.02, z * 0.092).applyQuaternion(f.hips.q).add(hip), an = ankle(z * 0.262);
    const leg = joint(h, an, THIGH, SHIN, V(1, 0.1, z * lerp(0.30, 0.46, c)));
    f[`thigh${k}`] = frame(h, leg.mid.clone().sub(h), leg.side); f[`shin${k}`] = frame(leg.mid, an.clone().sub(leg.mid), leg.side);

    // Arms: loose and wide for balance, pulled in for the tuck.
    const front = z < 0, sh = at(0.0, 0.43, z * 0.172);
    const buzz = Math.sin(t * (9 + z * 2)) * 0.006 * s.speed;
    const open = front ? V(0.22, -0.30, -0.33) : V(0.02, -0.31, 0.32);
    open.x += 0.10 * toe - 0.10 * heel * z - s.sway * 0.55;
    open.y += buzz + breath * 2 + 0.10 * s.skid + 0.30 * s.air + 0.16 * s.landing + 0.07 * (heel + toe) - z * s.sway * 0.36 + s.swayUp * 0.16;
    open.z += z * (0.08 * s.skid + 0.10 * s.air + 0.05 * (heel + toe));
    open.y += s.grind * 0.24 + s.flail * (0.30 + 0.30 * Math.sin(t * 15 + z * 1.4)); open.x += s.flail * 0.30 * Math.sin(t * 12 + z * 2); open.z += z * (0.06 * s.grind + 0.10 * s.flail);
    if (g > 0 && gr.front !== front) open.add(V(0.02, 0.42 * g, z * 0.10 * g));
    const tuck = front ? V(0.34, -0.20, -0.16) : V(0.02, -0.20, 0.10);
    const hand = sh.clone().add(open.lerp(tuck, s.tuck * 0.9));
    // Very deep toe-side carve: the leading hand brushes the snow.
    const touch = front ? smooth(0.72, 1.02, s.lean) * (1 - s.tuck) * (1 - s.air) : 0;
    if (touch > 0) hand.lerp(V(1.0, 0.09, -0.42).applyAxisAngle(Z, s.lean * 0.9), touch * 0.9);
    if (g > 0 && gr.front === front) hand.lerp(V(...gr.at), smooth(0, 1, g));
    // Hands rest beside the body, never inside it.
    if (g < 0.5 || gr.front !== front) for (let i = 0; i < 2; i++) { const r = hand.clone().sub(hip), a = clamp(r.dot(up), -0.12, 0.45), v = r.addScaledVector(up, -a), l = v.length(), R = 0.29 - 0.03 * smooth(0.15, 0.4, a); if (l < R) { if (l < 0.10) v.addScaledVector(V(0.25, 0, z), 0.12); hand.addScaledVector(v.normalize(), R - l); } }
    const arm = joint(sh, hand, UPPER, FORE, V(-0.5 + 0.2 * toe, -0.55, z * 0.62));
    f[`up${k}`] = frame(sh, arm.mid.clone().sub(sh), arm.side); f[`fore${k}`] = frame(arm.mid, hand.clone().sub(arm.mid), arm.side);
    const palm = hand.clone().sub(arm.mid).normalize().add(V(0.05, -0.10 + 0.30 * smooth(0, 1, touch), 0));
    // Back of the hand up, palm to the snow, thumb towards the chest side.
    f[`hand${k}`] = frame(hand, palm, V(0.12 - 0.5 * s.tuck, 1, z * (0.42 - 0.3 * s.tuck)));
  }
  return f;
}
