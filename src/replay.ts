// Remembers the best jump of the run and plays it back with moving cameras.
import * as THREE from 'three';
import { Physics } from './rider/physics';
import { height } from './world/mountain';
import { clamp, lerp, smooth } from './world/noise';
import { nearSolids } from './world/props';

const NUM = ['yaw', 'yawRate', 'lean', 'leanVel', 'slip', 'steer', 'tuck', 'brake', 'speed', 'load', 'skid', 'air', 'landing', 'charge', 'wobble', 'flip', 'flipRate', 'axis', 'hang', 'left'] as const;
const REST = ['grounded', 'sw', 'grab', 'grabbing', 'rail'] as const, VEC = ['p', 'v', 'n', 'surf'] as const;
type Snap = Record<string, any>;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Replay {
  ghost = new Physics(); pos = new THREE.Vector3(); best = 0; name = ''; pace = 1; fresh = true;
  private live: Snap[] = []; private clip: Snap[] = []; private from = 0; private wait = -1; private value = 0; private label = ''; private odd = false;
  private t = 0; private angle = -1; private spot = new THREE.Vector3(); private look = new THREE.Vector3(); private side = 1; private seen = new THREE.Vector3();
  clear() { this.live = []; this.clip = []; this.best = 0; this.wait = -1; this.name = ''; }
  get ready() { return this.clip.length > 40; }
  /** Called 120 times a second while riding; keeps every other moment. */
  record(p: Physics) {
    this.odd = !this.odd; if (this.odd) return;
    const s: Snap = {}; for (const k of NUM) s[k] = p[k]; for (const k of REST) s[k] = p[k]; for (const k of VEC) s[k] = { ...p[k] };
    this.live.push(s); if (this.live.length > 1100) { this.live.splice(0, 300); this.from -= 300; }
    if (this.wait >= 0 && --this.wait < 0) this.keep();
  }
  private keep() { this.wait = -1; this.clip = this.live.slice(Math.max(0, this.from)); this.best = this.value; this.name = this.label; }
  /** The run is over: keep a jump that has only just landed. */
  close() { if (this.wait >= 0) this.keep(); }
  jump() { if (this.wait < 0) this.from = this.live.length - 95; }
  land(value: number, name: string) { if (value > Math.max(this.best, this.wait >= 0 ? this.value : 0)) { this.value = value; this.label = name; this.wait = 78; } }
  /** A fall right after landing spoils the clip. */
  spoil() { this.wait = -1; this.live = []; this.from = 0; }
  begin() { this.t = 0; this.angle = -1; }
  /** Moves the ghost rider on. Returns true when the clip starts again. */
  play(dt: number): boolean {
    const n = this.clip.length - 1; let again = this.angle < 0; this.t += dt * 60; if (this.t >= n) { this.t = 0; again = true; } this.fresh = again; if (again) this.angle++;
    const i = Math.floor(this.t), f = this.t - i, a = this.clip[i], b = this.clip[Math.min(n, i + 1)], g = this.ghost as any;
    for (const k of NUM) g[k] = k === 'yaw' || k === 'axis' ? wrap(a[k] + wrap(b[k] - a[k]) * f) : Math.abs(b[k] - a[k]) > 2 ? a[k] : lerp(a[k], b[k], f);
    // The board changes ends at a landing; do not blend across that.
    if (a.sw !== b.sw) g.yaw = a.yaw;
    for (const k of REST) g[k] = a[k]; for (const k of VEC) for (const q in a[k]) g[k][q] = lerp(a[k][q], b[k][q], f);
    this.pos.set(g.p.x, g.p.y, g.p.z); const k = !a.grounded && !a.rail && a.hang > 0.8 ? a.air / a.hang : 0; this.pace = lerp(0.85, 0.38, smooth(0.12, 0.3, k) * (1 - smooth(0.62, 0.85, k))); return again;
  }
  camera(cam: THREE.PerspectiveCamera, dt: number, fresh: boolean) {
    const c = this.clip, p = this.pos, v = this.ghost.v, l = Math.hypot(v.x, v.z) || 1, fx = v.x / l, fz = v.z / l, rx = -fz, rz = fx, way = this.angle % 3, want = new THREE.Vector3();
    if (fresh) { this.side = this.angle % 2 ? 1 : -1; const s = c[Math.floor(c.length * 0.60)].p; this.spot.set(s.x + rx * 6.5 * this.side, 0, s.z + rz * 6.5 * this.side); this.spot.y = height(this.spot.x, this.spot.z) + 1.0; }
    if (way === 0) want.set(p.x + rx * 5.6 * this.side + fx * 1.6, p.y + 0.55, p.z + rz * 5.6 * this.side + fz * 1.6);         // alongside
    else if (way === 1) want.copy(this.spot);                                                                                       // waiting by the landing
    else want.set(p.x + fx * 5.2 + rx * 2.2 * this.side, p.y + 0.2, p.z + fz * 5.2 + rz * 2.2 * this.side);                       // in front, looking back
    if (way !== 1) want.y = Math.max(want.y, height(want.x, want.z) + 0.7);
    nearSolids(want.z, s => { const dx = want.x - s.x, dz = want.z - s.z, d = Math.hypot(dx, dz), R = s.wide + 0.8; if (d < R && d > 1e-3) { want.x += dx / d * (R - d); want.z += dz / d * (R - d); } });
    // Travel with the rider first, then ease: fast riders stay in frame, even on a narrow phone.
    const go = fresh ? want.clone().set(0, 0, 0) : p.clone().sub(this.seen); this.seen.copy(p); this.look.add(go); if (way !== 1) cam.position.add(go);
    if (fresh) cam.position.copy(want); else cam.position.lerp(want, 1 - Math.exp(-dt * 9));
    const at = want.set(p.x, p.y + 0.75, p.z); if (fresh) this.look.copy(at); else this.look.lerp(at, 1 - Math.exp(-dt * 16)); cam.lookAt(this.look);
    const fov = way === 1 ? clamp(2 * Math.atan(3.4 / cam.position.distanceTo(p)) * 57.3, 12, 58) : 50, f = fov + (cam.aspect < 1 ? 14 : 0); cam.fov = fresh ? f : lerp(cam.fov, f, 1 - Math.exp(-dt * 6)); cam.updateProjectionMatrix();
  }
}
