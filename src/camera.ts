import * as THREE from 'three';
import type { Physics } from './rider/physics';
import { clamp, lerp, noise } from './world/noise';
import { height } from './world/mountain';
import { nearSolids } from './world/props';

/** Low chase camera: sits behind the direction of travel, so carves swing across the frame. */
export class ChaseCamera {
  private dir = 0; private roll = 0; private fast = 0; private y = 0; private lift = 0; private side = 0; private slope = 0.3; private fly = 0; private cut = 0; private down = 0; private px = 0; private pz = 0; private from = new THREE.Vector3(); shaky = 1;
  private look = new THREE.Vector3();
  constructor(private cam: THREE.PerspectiveCamera) {}
  snap() { this.dir = 0; this.roll = this.fast = this.lift = this.side = this.fly = this.cut = this.down = 0; this.y = NaN; }
  /** After a fall: swing quickly to the new spot instead of blinking there. */
  swing(dir: number) { this.from.copy(this.cam.position); this.cut = 1; this.dir = dir; this.fast = this.roll = this.fly = 0; this.y = NaN; }
  update(p: Physics, pos: THREE.Vector3, dt: number, t: number) {
    const flat = Math.hypot(p.v.x, p.v.z), up = !p.grounded && !p.rail && !p.crashed;
    const travel = flat > (p.crashed ? 5 : 1.5) ? Math.atan2(p.v.x, -p.v.z) : this.dir;
    let d = travel - this.dir; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.dir += d * (1 - Math.exp(-dt * lerp(1.2, 4.2, clamp(flat / 12, 0, 1))));
    const s = clamp((p.speed - 5) / 25, 0, 1);
    this.fast += (s - this.fast) * (1 - Math.exp(-dt * 2.2));
    this.roll += ((p.crashed ? 0 : p.lean * 0.13) - this.roll) * (1 - Math.exp(-dt * 4));
    this.side += (p.crashed ? 0 : Math.sin(p.lean) * 0.55 - this.side) * (1 - Math.exp(-dt * 3));
    const f = this.fast, sx = Math.sin(this.dir), sz = -Math.cos(this.dir);
    // In big air the camera hangs back and rises a little, so the landing stays in view.
    const big = up ? clamp((p.hang - 0.7) / 1.2, 0, 1) * clamp(Math.min(p.air, p.left) * 3, 0, 1) : 0; this.fly += (big - this.fly) * (1 - Math.exp(-dt * 3.5));
    if (!up && !p.crashed && !p.rail) this.slope += (Math.hypot(p.n.x, p.n.z) / p.n.y - this.slope) * (1 - Math.exp(-dt * 12)); else this.slope += (0.3 - this.slope) * (1 - Math.exp(-dt * 2));
    const slope = this.slope, back = lerp(3.7, 4.5, f) + this.fly * 1.5 + (p.crashed ? 1.2 : 0);
    // After hitting something, step out to the clear side and look down at the rider.
    const h = p.crashed ? p.hitBy : null, clear = h ? ((pos.x - h.x) * -sz + (pos.z - h.z) * sx < 0 ? -1 : 1) * (h.wide + 1.6) : 0; this.side += (clear - this.side) * (h ? 1 - Math.exp(-dt * 2.5) : 0);
    const x = pos.x - sx * back + -sz * this.side, z = pos.z - sz * back + sx * this.side;
    // Height follows softly, so bumps are felt in the rider and not in the frame.
    const target = pos.y + lerp(1.45, 1.15, f) + slope * back * 0.72 + this.fly * 0.55 + (h ? 0.9 : 0);
    if (Number.isNaN(this.y)) this.y = target;
    this.y += (target - this.y) * (1 - Math.exp(-dt * 11));
    const floor = Math.max(height(x, z), height(x + sx, z + sz)) + 0.75;
    this.lift += (Math.max(0, floor - this.y) - this.lift) * (1 - Math.exp(-dt * 14));
    const shake = (f * f * 0.03 + p.landing * 0.05 + p.skid * 0.008) * this.shaky;
    this.cam.position.set(x + noise(t * 9, 1.5) * shake, Math.max(this.y + this.lift, floor - 0.35) + noise(t * 11, 7.5) * shake, z);
    this.look.set(pos.x + sx * 6, pos.y + 1.0 - slope * 6 * 0.55 - this.fly * 0.9, pos.z + sz * 6);
    // A fallen rider stays in the middle of the frame.
    this.down += ((p.crashed ? 1 : 0) - this.down) * (1 - Math.exp(-dt * (p.crashed ? 5 : 12))); this.look.lerp(new THREE.Vector3(pos.x, pos.y + 0.5, pos.z), this.down);
    // Step round branches and rocks instead of looking through them.
    let ox = 0, oz = 0; const cx = this.cam.position.x, cz = this.cam.position.z;
    nearSolids(cz, s => { for (const k of [0, 0.35]) { const qx = cx + (pos.x - cx) * k, qz = cz + (pos.z - cz) * k, dx = qx - s.x, dz = qz - s.z, d = Math.hypot(dx, dz) || 1e-3, up01 = clamp((this.cam.position.y - height(s.x, s.z)) / (s.top || 1), 0, 1), R = s.wide * (s.kind === 'tree' ? 1.1 - up01 : 1) + 0.5; if (up01 < 1 && d < R) { const m = (R - d) / d / (1 - k); if (Math.abs(dx * m) + Math.abs(dz * m) > Math.abs(ox) + Math.abs(oz)) { ox = dx * m; oz = dz * m; } } } });
    this.px += (ox - this.px) * (1 - Math.exp(-dt * 10)); this.pz += (oz - this.pz) * (1 - Math.exp(-dt * 10)); this.cam.position.x += this.px; this.cam.position.z += this.pz;
    this.cam.position.y = Math.max(this.cam.position.y, height(this.cam.position.x, this.cam.position.z) + 0.5);
    if (this.cut > 0) { this.cut = Math.max(0, this.cut - dt / 0.45); const k = this.cut ** 3; this.cam.position.lerp(this.from, k); if (this.cut > 0) this.cam.position.y = Math.max(this.cam.position.y, height(this.cam.position.x, this.cam.position.z) + 0.8); }
    this.cam.lookAt(this.look);
    this.cam.rotateZ(-this.roll + noise(t * 7, 3.5) * shake * 0.25);
    const portrait = clamp(1.25 - this.cam.aspect, 0, 0.8);
    const fov = lerp(56, 82, f) + portrait * 22;
    if (Math.abs(this.cam.fov - fov) > 0.01) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
  }
}
