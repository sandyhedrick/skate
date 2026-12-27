// Riding model. A carve is balanced like a real one: the more you lean, the harder the
// board pulls round, and the faster you go the wider that same lean becomes.
// If the turn asks for more grip than the snow has, the board skids.
import { centre, crack, FINISH, groomCentre, height, HIDDEN, hiddenCentre, kickers, normalAt, rails, surface, type Rail, type Surf } from '../world/mountain';
import { clamp, lerp, smooth } from '../world/noise';
import { nearSolids, type Solid } from '../world/props';
import { nameTrick, type Grab, type Trick } from './tricks';

/** `jump` = the button is held: crouch on the snow, grab in the air. */
export interface Controls { steer: number; tuck: number; brake: number; jump: number }
interface Feel { grip: number; glide: number; lean: number; quick: number; carveDrag: number; soft: number }
export const FEEL: Record<'powder' | 'groom' | 'ice', Feel> = {
  powder: { grip: 1.30, glide: 0.052, lean: 0.92, quick: 6.8, carveDrag: 0.55, soft: 15 },  // floaty, slower edge to edge, forgiving
  groom:  { grip: 1.95, glide: 0.028, lean: 1.06, quick: 9.5, carveDrag: 0.25, soft: 14 },  // locks in, deep lean
  ice:    { grip: 0.42, glide: 0.010, lean: 0.80, quick: 9.0, carveDrag: 0.05, soft: 10 },  // fast, slides out
};
export const G = 9.81;
export const DT = 1 / 120;
const PI = Math.PI, TAU = PI * 2, SPIN = 6.4, FLIP = 5.0;
export type Ev =
  | { type: 'jump'; hang: number } | { type: 'land'; quality: 'clean' | 'ok' | 'sketchy'; trick: Trick; impact: number }
  | { type: 'rail'; kind: Rail['kind'] } | { type: 'railEnd'; metres: number; style: string } | { type: 'near'; kind: Solid['kind'] } | { type: 'bump' }
  | { type: 'crash'; why: string; spin: { x: number; y: number; z: number } };

export class Physics {
  p = { x: 0, y: 0, z: -3 }; v = { x: 0, y: 0, z: 0 }; n = { x: 0, y: 1, z: 0 };
  yaw = 0; yawRate = 0; lean = 0; leanVel = 0; slip = 0;
  steer = 0; tuck = 0; brake = 0; skidSide = 1;
  speed = 0; load = 1; skid = 0; grounded = true; air = 0; landing = 0;
  surf: Surf = { groom: 0, ice: 0, across: 0, rock: 0 };
  feel: Feel = { ...FEEL.powder };
  charge = 0; sw = false; wobble = 0; crashed = false; finished = false; hitBy: Solid | null = null;
  spun = 0; flip = 0; flipRate = 0; axis = 0;           // turned so far this jump; axis = heading the flip rolls over
  hang = 0; left = 0;                                    // expected length of this jump and time still to go
  grab: Grab | null = null; grabHold = 0; grabbing = false;
  rail: Rail | null = null; railS = 0; railYaw = 0; private railFrom = 0; private railTurn = 0; private railWait = 0;
  events: Ev[] = [];
  private held = false; private popped = false; private lastPop = 9; private spinRate = 0; private free = { s: false, f: false }; private hinted = 0; private nearSeen: Solid | null = null; private firstGrab: Grab | null = null;

  constructor() { this.reset(); }
  reset() { this.place(0, -3, 0, 0); this.finished = false; this.p.y = height(0, -3); }
  private place(x: number, z: number, yaw: number, speed: number) {
    const { p, v } = this; p.x = x; p.z = z; p.y = height(x, z); normalAt(x, z, this.n);
    this.yaw = yaw; v.x = Math.sin(yaw) * speed; v.z = -Math.cos(yaw) * speed; v.y = -(this.n.x * v.x + this.n.z * v.z) / this.n.y;
    this.yawRate = this.lean = this.leanVel = this.slip = this.steer = this.tuck = this.brake = this.skid = this.air = this.landing = this.charge = this.wobble = this.spun = this.flip = this.flipRate = this.hang = this.left = this.grabHold = this.railWait = this.spinRate = 0;
    this.speed = speed; this.load = 1; this.grounded = true; this.sw = this.crashed = this.held = this.popped = this.grabbing = false; this.rail = null; this.hitBy = null; this.grab = null; this.lastPop = 9; this.events.length = 0;
  }
  /** Back on the board after a fall, on the nearest clear bit of the safe line. */
  recover() {
    let d = clamp(-this.p.z, 4, FINISH + 30); const done = this.finished, off = d > HIDDEN.from + 60 && d < HIDDEN.to - 12 && Math.abs(this.p.x - hiddenCentre(d)) < 16;
    const line = off ? hiddenCentre : (q: number) => (q < 240 ? centre(q) : groomCentre(q));
    for (let i = 0; i < 40 && kickers.some(k => { const x = line(d) - k.x, e = d - k.d, a = x * k.sin + e * k.cos; return a > -k.len - 22 && a < k.flat + 4 && Math.abs(x * k.cos - e * k.sin) < k.w + 3; }); i++) d += 2;
    const x = line(d), x2 = line(d + 8);
    this.place(x, -d, Math.atan2(x2 - x, 8), 5); this.finished = done;
  }

  step(c: Controls) {
    if (this.crashed) return;
    if (-this.p.z > FINISH + 8) this.finished = true;
    if (this.finished) c = { steer: c.steer * 0.3, tuck: 0, brake: 1, jump: 0 };          // a stylish stop after the line
    const { p, v, n } = this, dt = DT;
    // Keys become a smooth press: a tap is a small lean, a hold is a deep one.
    const back = Math.abs(c.steer) < Math.abs(this.steer) || c.steer * this.steer < 0;
    const rate = (back ? 10 : 7) * dt;
    this.steer += clamp(c.steer - this.steer, -rate, rate);
    this.tuck += clamp(c.tuck * (this.grounded || this.rail ? 1 : 0) - this.tuck, -5 * dt, 4 * dt);
    this.brake += clamp((this.grounded ? c.brake : 0) - this.brake, -6 * dt, 5 * dt);
    this.wobble = Math.max(0, this.wobble - dt * 1.1); this.railWait -= dt; this.lastPop += dt;
    this.jumpButton(c);
    if (this.rail) return this.grind(c);

    const s = surface(p.x, p.z, this.surf), pw = Math.max(0, 1 - s.groom - s.ice), f = this.feel;
    for (const k of ['grip', 'glide', 'lean', 'quick', 'carveDrag', 'soft'] as const)
      f[k] = FEEL.powder[k] * pw + FEEL.groom[k] * s.groom + FEEL.ice[k] * s.ice;

    const speed = this.speed = Math.hypot(v.x, v.y, v.z);
    const flat = Math.hypot(v.x, v.z), travel = Math.atan2(v.x, -v.z);
    this.slip = flat > 0.4 ? wrap(this.yaw - travel) : this.slip * (1 - 3 * dt);

    // --- lean -------------------------------------------------------------
    const slow = clamp(speed / 9, 0, 1), grip = f.grip * (1 - 0.35 * this.wobble);
    let want = this.steer * f.lean * lerp(0.35, 1, slow) * (1 - 0.18 * this.tuck);
    if (Math.abs(this.steer) > 0.15) this.skidSide = Math.sign(this.steer);
    else if (Math.abs(this.slip) > 0.25) this.skidSide = Math.sign(this.slip);
    if (this.brake > 0.01) want = lerp(want, this.skidSide * lerp(0.12, 0.5, slow), this.brake);
    want += Math.sin(this.wobble * 17) * 0.34 * this.wobble;
    if (!this.grounded) want *= 0.3;
    const w = this.grounded ? f.quick : 3;
    this.leanVel += ((want - this.lean) * w * w - 2 * 0.86 * w * this.leanVel) * dt;
    this.lean += this.leanVel * dt;

    // The outer banks lead you gently back to the run.
    const d = -p.z, u = p.x - centre(d), out = smooth(92, 150, Math.abs(u));

    // --- turning ----------------------------------------------------------
    let rate2: number;
    if (this.grounded) {
      const vv = Math.max(speed, 4.5);
      rate2 = clamp((G * Math.tan(this.lean)) / vv, -2.3, 2.3) * lerp(0.75, 1, slow);
      // The tail washes out instead of spinning past the limit.
      const room = clamp(1 - (this.slip * Math.sign(this.lean)) / 0.62, 0, 1);
      if (this.slip * this.lean > 0) rate2 *= room;
      // Loose snow under a flat base lets the board swing back in line with its travel.
      const flatBase = 1 - Math.min(1, Math.abs(this.lean) * 1.6);
      rate2 -= this.slip * (1.1 * Math.min(1, grip) + 3.2 * flatBase) * (1 - this.brake) * clamp(speed / 3, 0, 1);
      // Gravity pulls a flat board towards the fall line.
      const fall = wrap(this.yaw - Math.atan2(n.x, -n.z)), slope = Math.hypot(n.x, n.z);
      rate2 -= Math.sin(fall) * slope * (1.0 + 2.6 * (1 - slow)) * flatBase * (1 - this.brake);
      if (this.brake > 0.01) {
        const target = this.skidSide * lerp(1.38, 1.0, Math.abs(this.steer));
        rate2 = lerp(rate2, clamp((target - this.slip) * 6.5, -4.6, 4.6), this.brake);
      }
      if (out > 0) rate2 += wrap(Math.atan2(centre(d + 60) - p.x, 60) - this.yaw) * out * 2.4;
      this.yawRate += (rate2 - this.yawRate) * Math.min(1, 14 * dt);
      this.yaw = wrap(this.yaw + this.yawRate * dt);
    } else this.airControl(c, travel);

    // --- forces -----------------------------------------------------------
    const drag = this.grounded ? lerp(0.0056, 0.0031, this.tuck) * speed : 0.0030 * speed;
    let ax = -drag * v.x, ay = -G - drag * v.y, az = -drag * v.z;
    if (out > 0) ax -= Math.sign(u) * out * (6 + 0.5 * Math.max(0, v.x * Math.sign(u)));
    if (this.grounded) {
      const sx = Math.sin(this.yaw), sz = -Math.cos(this.yaw), dn = sx * n.x + sz * n.z;
      let fx = sx - dn * n.x, fy = -dn * n.y, fz = sz - dn * n.z;
      const fl = 1 / Math.hypot(fx, fy, fz); fx *= fl; fy *= fl; fz *= fl;
      const rx = fy * n.z - fz * n.y, ry = fz * n.x - fx * n.z, rz = fx * n.y - fy * n.x;
      const press = G * clamp(this.load, 0, 2.2);
      // Glide friction plus the small price of a deep carve.
      const vf = v.x * fx + v.y * fy + v.z * fz, vr = v.x * rx + v.y * ry + v.z * rz;
      const roll = f.glide * press + f.carveDrag * Math.sin(this.lean) ** 2 * slow;
      const df = -clamp(vf / dt, -roll, roll);
      // Edge grip: removes sideways motion, up to what the snow can hold.
      const edge = lerp(0.42, 1, Math.min(1, Math.abs(this.lean) * 2.2));
      const maxG = grip * edge * press * lerp(1, 0.62, this.brake);
      const gSide = -G * ry;                      // gravity along the board's side
      const need = -vr / dt - gSide, dr = clamp(need, -maxG, maxG);
      this.skid += (clamp(Math.abs(vr) / 5, 0, 1) - this.skid) * Math.min(1, 12 * dt);
      ax += fx * df + rx * dr; ay += fy * df + ry * dr; az += fz * df + rz * dr;
      // A few skating pushes to get going from slow.
      if (c.tuck > 0.1 && speed < 5 && this.brake < 0.1) { const a = 2.6 * (1 - speed / 5); ax += fx * a; ay += fy * a; az += fz * a; }
    }
    v.x += ax * dt; v.y += ay * dt; v.z += az * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
    if (this.railWait <= 0) this.catchRail();
    if (this.rail) return;

    // --- ground -----------------------------------------------------------
    const h = height(p.x, p.z);
    this.landing *= 1 - 5 * dt;
    if (this.grounded || p.y <= h) {
      normalAt(p.x, p.z, n);
      const vn = v.x * n.x + v.y * n.y + v.z * n.z;
      if (!this.grounded) { p.y = h; this.touchDown(-vn); if (this.crashed) return; if (vn < 0) this.push(-vn); }
      else {
        const support = -vn / dt;                 // what the snow must push back with
        // Legs can reach down a little before the board really leaves the snow.
        if (support < -3.5 && speed > 6) { this.takeOff(); if (p.y < h) p.y = h; }
        else { p.y = h; this.push(-vn); this.load += (clamp(support / G, 0, 3) - this.load) * Math.min(1, 18 * dt); }
      }
      if (this.grounded && !this.crashed) {
        if (crack(p.x, -p.z) < -2.2) return this.crash('crevasse', { x: -4, y: 0, z: 2 });
        // Bare rock stops an edge dead: a scrape at walking pace, a fall at speed.
        if (this.surf.rock > 0.6 && n.y < 0.86 && this.speed > 3.5) { const k = 1 - 2.2 * dt; v.x *= k; v.y *= k; v.z *= k; this.wobble = Math.max(this.wobble, 0.7); if (this.speed > 13) return this.crash('rock', { x: -5, y: 2, z: 3 }); }
      }
    } else { this.air += dt; this.left -= dt; this.load *= 1 - 8 * dt; }
    if (this.grounded && this.brake > 0.5 && speed < 0.5) { v.x = v.y = v.z = 0; }
    this.collide();
  }

  // ---- jumping ----------------------------------------------------------
  private jumpButton(c: Controls) {
    const held = c.jump > 0.5, on = this.grounded || !!this.rail;
    if (held && on) this.charge = Math.min(1, this.charge + DT / 0.45);
    if (!held && this.held && this.charge > 0.02 && (on || this.air < 0.13)) {
      const pop = 2.3 + 3.1 * this.charge, k = this.rail ? 0.85 : 1, up = this.n; this.popped = true; this.lastPop = 0;
      const wind = c.steer * (0.4 + 0.6 * this.charge);
      if (this.rail) this.leaveRail();
      this.v.x += up.x * pop * k * 0.6; this.v.y += up.y * pop * k; this.v.z += up.z * pop * k * 0.6;
      if (this.grounded) this.takeOff(); else this.forecast();
      this.popped = true; this.charge = 0; this.free.s = true; this.spinRate = wind * 3.4;                     // shoulders wound up before the jump
    }
    if (!held || (!on && this.air > 0.13)) this.charge = Math.max(0, this.charge - DT * 5);
    // A fresh press in the air grabs the board. So does simply keeping hold after riding off an edge.
    if (!on && held && !this.grabbing && this.left > 0.25 && (!this.held || (this.air > 0.16 && !this.grab))) { this.grabbing = true; this.grab = c.steer < -0.4 ? 'Melon' : c.steer > 0.4 ? 'Stalefish' : c.tuck > 0.4 ? 'Nose' : c.brake > 0.4 ? 'Tail' : 'Indy'; this.firstGrab ??= this.grab; }
    if (!held || on || (this.air > 0.2 && this.left < 0.12)) this.grabbing = false;
    if (this.grabbing) this.grabHold += DT;
    this.held = held;
  }
  private takeOff() {
    const wound = this.popped && this.lastPop < 0.05;
    this.grounded = false; this.air = 0; this.spun = this.flip = this.flipRate = this.grabHold = 0; this.grab = null; this.firstGrab = null;
    this.axis = Math.atan2(this.v.x, -this.v.z); if (!wound) { this.spinRate = this.yawRate * 0.5; this.popped = false; }
    // Keys already held on the way in are for riding. They only count as tricks once pressed again.
    this.free.s = wound; this.free.f = false; this.forecast(); this.hang = this.left; this.hinted = 0;
    if (this.hang > 0.45) this.events.push({ type: 'jump', hang: this.hang });
  }
  /** Works out where this jump comes down. */
  private forecast() {
    let { x, y, z } = this.p, vy = this.v.y, t = 0; const h = 0.05;
    for (; t < 5; t += h) { x += this.v.x * h; z += this.v.z * h; vy -= G * h; y += vy * h; if (y <= height(x, z)) break; }
    this.left = t; if (this.air + t > this.hang) this.hang = this.air + t;
  }
  private airControl(c: Controls, travel: number) {
    const dt = DT; this.hinted -= dt; if (this.hinted < 0) { this.hinted = 0.1; this.forecast(); }
    if (Math.abs(c.steer) < 0.2) this.free.s = true; if (c.tuck < 0.2 && c.brake < 0.2) this.free.f = true;
    const tight = this.grabbing ? 1.22 : 1, late = this.left < 0.16, big = this.hang > 0.7;
    // Spin: hold to turn. Let go and the rider eases towards the nearest clean landing.
    // Carving over a bump is not a spin: it takes a real jump, or a fresh press with time to use it.
    const st = this.free.s && (this.popped || this.hang > 0.85) && this.left > (Math.abs(this.spinRate) < 1.5 ? 0.35 : 0.14) ? c.steer : 0;
    if (Math.abs(st) > 0.12 && this.hang > 0.45) this.spinRate += clamp(st * SPIN * tight - this.spinRate, -17 * dt, 17 * dt);
    else { const e = wrap(this.yaw - travel), goal = Math.round((e + this.spinRate * 0.22) / PI) * PI, r = clamp((goal - e) * (late ? 9 : 5), -4.2, 4.2); this.spinRate += (r - this.spinRate) * Math.min(1, (late ? 14 : 6) * dt); }
    this.yawRate = this.spinRate; this.yaw = wrap(this.yaw + this.spinRate * dt); this.spun += this.spinRate * dt;
    // Flips: only on jumps with enough air, so a hop never turns into an accident.
    const turning = Math.abs(this.flip) > 0.3, fl = this.free.f && big && (turning ? this.left > 0.2 : this.left > 0.8) ? c.brake - c.tuck : 0;
    if (Math.abs(fl) > 0.2 && !(this.grabbing && this.grabHold < 0.12)) this.flipRate += clamp(fl * FLIP * tight - this.flipRate, -20 * dt, 20 * dt);
    else { const goal = Math.round((this.flip + this.flipRate * 0.30) / TAU) * TAU, r = clamp((goal - this.flip) * 5, -4.6, 4.6); this.flipRate += (r - this.flipRate) * Math.min(1, 8 * dt); }
    this.flip += this.flipRate * dt;
  }
  private touchDown(impact: number) {
    const { v } = this, travel = Math.atan2(v.x, -v.z), e = wrap(this.yaw - travel), rev = Math.abs(e) > PI / 2, off = Math.abs(rev ? wrap(e - PI) : e), tilt = Math.abs(wrap(this.flip));
    const air = this.air, flat = Math.hypot(v.x, v.z), hard = this.feel.soft + 2.2 * this.charge + (this.held ? 1 : 0), real = air > 0.3;
    const settle = () => { this.grounded = true; this.landing = clamp(impact / 6, 0, 1.4); this.flip = this.flipRate = this.spinRate = 0; this.air = 0; this.hang = this.left = 0; };
    if (real && flat > 3) {
      const why = tilt > 0.95 ? 'flip' : off > 1.05 && impact > 1.5 && Math.abs(this.spun) > 1.9 ? 'spin' : impact > hard ? 'impact' : '';
      if (why) return this.crash(why, { x: Math.cos(travel) * (this.flipRate - 3 - flat * 0.22), y: -this.spinRate, z: Math.sin(travel) * (this.flipRate - 3 - flat * 0.22) });
    }
    if (rev) { this.yaw = wrap(this.yaw - PI); this.sw = !this.sw; }
    const trick = nameTrick(this.spun, this.flip, this.firstGrab, this.grabHold, air, rev ? !this.sw : this.sw);
    const bad = real && (off > 0.5 || tilt > 0.5 || impact > hard * 0.74), clean = !bad && off < 0.26 && tilt < 0.3 && impact < hard * 0.55;
    settle();
    if (bad) { this.wobble = 1; v.x *= 0.84; v.y *= 0.84; v.z *= 0.84; }
    else if (clean && (trick.spin || trick.flips || trick.grab || air > 0.9)) {
      const k = 1 + Math.min(3.4, 0.5 + trick.spin / 360 * 0.8 + trick.flips * 1.1 + (trick.grab ? 0.5 : 0) + air * 0.4) / Math.max(8, flat); v.x *= k; v.z *= k;
    }
    this.yawRate = 0; this.popped = false;
    if (air > 0.45) this.events.push({ type: 'land', quality: bad ? 'sketchy' : clean ? 'clean' : 'ok', trick, impact });
  }
  crash(why: string, spin: { x: number; y: number; z: number }) {
    if (this.crashed) return; this.crashed = true; this.rail = null; this.grabbing = false; this.events.push({ type: 'crash', why, spin });
  }

  // ---- rails ------------------------------------------------------------
  private catchRail() {
    const { p, v } = this;
    for (const r of rails) {
      if (Math.abs(r.a[2] - p.z) > 40) continue;
      const dx = p.x - r.a[0], dy = p.y - r.a[1], dz = p.z - r.a[2], hl = Math.hypot(r.dir[0], r.dir[2]), s = (dx * r.dir[0] + dz * r.dir[2]) / hl / hl;
      if (s < -0.35 || s > r.len - 0.5) continue;
      const side = (dx * r.dir[2] - dz * r.dir[0]) / hl, over = dy - r.dir[1] * s;
      // Riding into one from the side: it stops you like a fence, with a wobble.
      const vs = (v.x * r.dir[2] - v.z * r.dir[0]) / hl; if (over < -0.32 && over > -2.2 && Math.abs(side) < 0.34 && s > 0.2 && side * vs < 0) { const k = vs * 1.25 / hl; v.x -= k * r.dir[2]; v.z += k * r.dir[0]; if (Math.abs(vs) > 1.5) { this.wobble = Math.min(1, Math.abs(vs) / 6); this.events.push({ type: 'bump' }); } continue; }
      if (Math.abs(side) > 0.62 || over > 0.28 || over < -0.32) continue;
      const along = v.x * r.dir[0] + v.y * r.dir[1] + v.z * r.dir[2]; if (along < 2.5 || v.y - along * r.dir[1] > 1.2) continue;
      this.rail = r; this.railS = Math.max(0, s); this.railFrom = this.railS; this.speed = along; this.railTurn = 0;
      this.railYaw = wrap(this.yaw - Math.atan2(r.dir[0], -r.dir[2])); if (!this.grounded && this.air > 0.3 && Math.abs(wrap(this.flip)) > 0.95) return this.crash('flip', { x: 4, y: 0, z: 2 });
      this.grounded = false; this.flip = this.flipRate = 0; this.landing = 0.35; this.lean *= 0.3; this.events.push({ type: 'rail', kind: r.kind }); return;
    }
  }
  private grind(c: Controls) {
    const r = this.rail!, dt = DT, [dx, dy, dz] = r.dir, head = Math.atan2(dx, -dz);
    this.speed += (-G * dy - 0.05 * G - 0.003 * this.speed ** 2) * dt; if (this.speed < 1.5) return this.leaveRail();
    this.railS += this.speed * dt; this.air = 0; this.landing *= 1 - 5 * dt; this.load += (1 - this.load) * 10 * dt; this.skid *= 1 - 6 * dt;
    // Steer turns the board across the rail; let go and it stays there.
    const w = clamp(c.steer * 5.2, -5.2, 5.2); this.railTurn += (w - this.railTurn) * Math.min(1, 12 * dt); this.railYaw = clamp(this.railYaw + this.railTurn * dt, -1.62, 1.62);
    this.yaw = wrap(head + this.railYaw); this.yawRate = this.railTurn; this.lean += (0 - this.lean) * 8 * dt; this.leanVel = 0;
    const { p, v } = this, k = Math.min(1, 14 * dt), tx = r.a[0] + dx * this.railS, ty = r.a[1] + dy * this.railS, tz = r.a[2] + dz * this.railS;
    p.x += v.x * dt; p.z += v.z * dt; p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; p.y = ty;
    v.x = dx * this.speed; v.y = dy * this.speed; v.z = dz * this.speed; this.n.x = 0; this.n.z = 0; this.n.y = 1; this.slip = this.railYaw;
    if (this.railS >= r.len) this.leaveRail();
  }
  private leaveRail() {
    const r = this.rail; if (!r) return; const m = this.railS - this.railFrom; this.rail = null; this.railWait = 0.5; this.grounded = true; this.takeOff(); this.free.s = true;
    if (m > 2) this.events.push({ type: 'railEnd', metres: m, style: Math.abs(this.railYaw) > 0.8 ? 'Boardslide' : '50-50' });
  }

  // ---- trees and rocks ----------------------------------------------------
  private collide() {
    const { p, v } = this; let best: Solid | null = null, bd = 9;
    nearSolids(p.z, s => {
      const dx = p.x - s.x, dz = p.z - s.z, d2 = dx * dx + dz * dz, R = s.r + 0.24; if (d2 > (R + 1.3) ** 2) return; const d = Math.sqrt(d2) || 1e-3;
      if (p.y > height(s.x, s.z) + s.top) return; if (d - R < bd) { bd = d - R; best = s; }
      if (d >= R) return;
      const nx = dx / d, nz = dz / d, vn = v.x * nx + v.z * nz; p.x += nx * (R - d); p.z += nz * (R - d);
      if (vn < -5) { const a = Math.atan2(v.x, -v.z), sp = this.speed; v.x -= nx * vn * 1.35; v.z -= nz * vn * 1.35; v.x *= 0.7; v.z *= 0.7; this.hitBy = s; this.crash(s.kind, { x: -Math.cos(a) * sp * 0.3, y: (nx * v.z - nz * v.x) * 0.35, z: -Math.sin(a) * sp * 0.3 }); }
      else if (vn < 0) { v.x -= nx * vn; v.z -= nz * vn; if (vn < -2) this.wobble = 0.8; }
    });
    if (best && best !== this.nearSeen && bd < 0.95 && this.speed > 10 && !this.crashed) { this.nearSeen = best; this.events.push({ type: 'near', kind: (best as Solid).kind }); }
  }
  private push(a: number) { this.v.x += this.n.x * a; this.v.y += this.n.y * a; this.v.z += this.n.z * a; }
}
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
