// A loose body made of points and links. Takes over from the poses when the rider falls,
// so every tumble comes from the real speed, spin and slope.
import { height, normalAt } from '../world/mountain';
import { clamp } from '../world/noise';

export const JOINTS = ['hips', 'chest', 'head', 'shf', 'shb', 'elf', 'elb', 'haf', 'hab', 'hif', 'hib', 'knf', 'knb', 'anf', 'anb', 'toe'] as const;
export type Joint = (typeof JOINTS)[number];
export type Points = Record<Joint, { x: number; y: number; z: number }>;
const I = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<Joint, number>;
const RAD = [0.13, 0.15, 0.15, 0.09, 0.09, 0.06, 0.06, 0.06, 0.06, 0.11, 0.11, 0.09, 0.09, 0.12, 0.12, 0.05];
const HEAVY: Partial<Record<Joint, number>> = { hips: 0.6, chest: 0.6, hif: 0.7, hib: 0.7, anf: 0.8, anb: 0.8, haf: 1.6, hab: 1.6, elf: 1.3, elb: 1.3 };   // inverse mass
/** [a, b, shortest, longest] in metres */
const LINKS: [Joint, Joint, number, number][] = [
  ['hips', 'hif', .10, .10], ['hips', 'hib', .10, .10], ['hif', 'hib', .185, .185],
  ['chest', 'shf', .172, .172], ['chest', 'shb', .172, .172], ['shf', 'shb', .344, .344],
  ['hips', 'chest', .41, .43], ['hif', 'shf', .33, .47], ['hib', 'shb', .33, .47], ['hif', 'shb', .38, .52], ['hib', 'shf', .38, .52],
  ['chest', 'head', .20, .22], ['shf', 'head', .20, .33], ['shb', 'head', .20, .33], ['hips', 'head', .52, .64],
  ['shf', 'elf', .30, .30], ['elf', 'haf', .27, .27], ['shb', 'elb', .30, .30], ['elb', 'hab', .27, .27], ['shf', 'haf', .22, .565], ['shb', 'hab', .22, .565],
  ['hif', 'knf', .45, .45], ['knf', 'anf', .44, .44], ['hib', 'knb', .45, .45], ['knb', 'anb', .44, .44], ['hif', 'anf', .42, .87], ['hib', 'anb', .42, .87],
  ['anf', 'anb', .524, .524], ['anf', 'toe', .35, .35], ['anb', 'toe', .35, .35], ['knf', 'toe', .32, .60], ['knb', 'toe', .32, .60], ['knf', 'knb', .24, .80],
  ['chest', 'knf', .30, .77], ['chest', 'knb', .30, .77], ['haf', 'hab', .12, 9], ['haf', 'head', .20, 9], ['hab', 'head', .20, 9], ['head', 'knf', .30, 9], ['head', 'knb', .30, 9], ['haf', 'hips', .20, 9], ['hab', 'hips', .20, 9], ['head', 'anf', .55, 9], ['head', 'anb', .55, 9],
];
const LINK = LINKS.map(([a, b, lo, hi]) => ({ a: I[a], b: I[b], lo, hi, wa: HEAVY[a] ?? 1, wb: HEAVY[b] ?? 1 }));
const N = JOINTS.length;

export class Ragdoll {
  p = new Float64Array(N * 3); private o = new Float64Array(N * 3); private n = { x: 0, y: 1, z: 0 };
  t = 0; rest = 0; speed = 0; hit = 0; hitAt = { x: 0, y: 0, z: 0 }; v = { x: 0, y: 0, z: 0 };
  /** `spin` is the body's turning speed as an axis vector, radians per second. */
  start(from: Points, v: { x: number; y: number; z: number }, spin: { x: number; y: number; z: number }, dt: number) {
    const c = from.hips; this.t = this.rest = this.hit = 0;
    JOINTS.forEach((j, i) => {
      const q = from[j], rx = q.x - c.x, ry = q.y - c.y, rz = q.z - c.z, k = i * 3;
      this.p[k] = q.x; this.p[k + 1] = q.y; this.p[k + 2] = q.z;
      this.o[k] = q.x - (v.x + spin.y * rz - spin.z * ry) * dt; this.o[k + 1] = q.y - (v.y + spin.z * rx - spin.x * rz) * dt; this.o[k + 2] = q.z - (v.z + spin.x * ry - spin.y * rx) * dt;
    });
    this.speed = Math.hypot(v.x, v.y, v.z);
  }
  at(j: Joint, out: { x: number; y: number; z: number }) { const k = I[j] * 3; out.x = this.p[k]; out.y = this.p[k + 1]; out.z = this.p[k + 2]; return out; }
  step(dt: number, soft: number) {
    const { p, o, n } = this; this.t += dt; this.hit = 0;
    // Muscles and clothes soak up the flailing: each part drifts back to the motion of the whole.
    const tired = clamp((this.t - 1.1) / 1.6, 0, 1), calm = (0.5 + 5 * tired) * dt; let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < N; i++) { const k = i * 3; mx += p[k] - o[k]; my += p[k + 1] - o[k + 1]; mz += p[k + 2] - o[k + 2]; } mx /= N; my /= N; mz /= N;
    for (let i = 0; i < N; i++) { const k = i * 3; o[k] += (p[k] - o[k] - mx) * calm; o[k + 1] += (p[k + 1] - o[k + 1] - my) * calm; o[k + 2] += (p[k + 2] - o[k + 2] - mz) * calm; }
    for (let i = 0; i < N; i++) { const k = i * 3; for (let a = 0; a < 3; a++) { const v = clamp((p[k + a] - o[k + a]) * 0.9995, -0.35, 0.35); o[k + a] = p[k + a]; p[k + a] += v; } p[k + 1] -= 9.81 * dt * dt; }
    for (let it = 0; it < 7; it++) for (const L of LINK) {
      const a = L.a * 3, b = L.b * 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.hypot(dx, dy, dz) || 1e-6, want = d < L.lo ? L.lo : d > L.hi ? L.hi : d; if (want === d) continue;
      const f = (d - want) / d / (L.wa + L.wb), fa = f * L.wa, fb = f * L.wb; p[a] += dx * fa; p[a + 1] += dy * fa; p[a + 2] += dz * fa; p[b] -= dx * fb; p[b + 1] -= dy * fb; p[b + 2] -= dz * fb;
    }
    // Knees only bend towards the toes.
    for (const [h, kn, an] of [[I.hif, I.knf, I.anf], [I.hib, I.knb, I.anb]]) {
      const H = h * 3, K = kn * 3, A = an * 3, T = I.toe * 3; let tx = p[T] - (p[I.anf * 3] + p[I.anb * 3]) / 2, ty = p[T + 1] - (p[I.anf * 3 + 1] + p[I.anb * 3 + 1]) / 2, tz = p[T + 2] - (p[I.anf * 3 + 2] + p[I.anb * 3 + 2]) / 2; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      const b = (p[K] - (p[H] + p[A]) / 2) * tx + (p[K + 1] - (p[H + 1] + p[A + 1]) / 2) * ty + (p[K + 2] - (p[H + 2] + p[A + 2]) / 2) * tz;
      if (b < 0.03) { const m = (0.03 - b) * 0.5; p[K] += tx * m; p[K + 1] += ty * m; p[K + 2] += tz * m; }
    }
    for (let i = 0; i < N; i++) {
      const k = i * 3, h = height(p[k], p[k + 2]) - 0.05 * soft, r = RAD[i], g = p[k + 1] - r - h; if (g >= 0) continue;
      normalAt(p[k], p[k + 2], n, 0.25);
      const push = -g * n.y; let vx = p[k] - o[k], vy = p[k + 1] - o[k + 1], vz = p[k + 2] - o[k + 2]; const vn = vx * n.x + vy * n.y + vz * n.z;
      if (-vn / dt > this.hit) { this.hit = -vn / dt; this.hitAt.x = p[k]; this.hitAt.y = p[k + 1]; this.hitAt.z = p[k + 2]; }
      p[k] += n.x * push; p[k + 1] += n.y * push; p[k + 2] += n.z * push;
      // Snow grips limbs that dig in, and hardly bounces.
      vx -= vn * n.x; vy -= vn * n.y; vz -= vn * n.z; const vt = Math.hypot(vx, vy, vz), grip = 0.018 + 0.034 * soft + 0.0012 * Math.max(0, -vn / dt) + 0.10 * tired , keep = vt > 1e-9 ? Math.max(0, 1 - grip - ((0.5 + 0.8 * tired) * 9.81 * dt * dt) / vt) : 0, back = vn < 0 ? 0 : vn * 0.8;
      o[k] = p[k] - vx * keep - n.x * back; o[k + 1] = p[k + 1] - vy * keep - n.y * back; o[k + 2] = p[k + 2] - vz * keep - n.z * back;
    }
    const v = this.v; v.x = (p[0] - o[0]) / dt; v.y = (p[1] - o[1]) / dt; v.z = (p[2] - o[2]) / dt;
    this.speed = Math.hypot(v.x, v.y, v.z); this.rest = this.speed < 0.9 ? this.rest + dt : 0;
  }
  /** Pushes the body out of a tree or rock. */
  block(x: number, z: number, r: number, top: number) {
    const { p, o } = this;
    for (let i = 0; i < N; i++) { const k = i * 3, dx = p[k] - x, dz = p[k + 2] - z, d = Math.hypot(dx, dz), R = r + RAD[i] * 0.8; if (d >= R || p[k + 1] > top || d < 1e-6) continue; const m = (R - d) / d; p[k] += dx * m; p[k + 2] += dz * m; o[k] = p[k] - (p[k] - o[k]) * 0.35; o[k + 2] = p[k + 2] - (p[k + 2] - o[k + 2]) * 0.35; }
  }
}
