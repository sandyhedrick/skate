// The mountain as pure functions: rendering, shadows and physics all read from here.
// The run goes along -Z. d = distance down the run (= -z), u = metres right of the run centre.
import { clamp, lerp, noise, ridged, smooth } from './noise';

export const RUN = 5800;              // length of the rideable run
export const FINISH = RUN - 80;
export const ZONE = { bowl: 260, forest: 900, gully: 1500, cliffs: 2110, park: 2500, glades: 3150, gorge: 3800, ridge: 4500, chute: 5000, runout: 5350, village: 5550 };
const D0 = -500, D1 = 6800;           // range covered by the profile table
/** Direction towards the sun (or moon). Set before shadows are worked out. */
export const SUN: [number, number, number] = [-0.652, 0.225, -0.724];
export function setSun(x: number, y: number, z: number) { SUN[0] = x; SUN[1] = y; SUN[2] = z; }

// ---- long profile -------------------------------------------------------
const STEEP: [number, number][] = [[150, .37], [300, .36], [500, .40], [700, .35], [900, .31], [1100, .33], [1300, .29], [1500, .28], [1800, .25], [2050, .27],
  [2130, .27], [2225, .30], [2250, .46], [2320, .44], [2400, .33], [2490, .26], [2600, .255], [3000, .265], [3120, .26],
  [3210, .31], [3350, .40], [3600, .42], [3780, .35], [3860, .28], [4150, .25], [4440, .29], [4560, .27], [4800, .31], [4970, .35], [5040, .50], [5170, .60], [5290, .52], [5370, .33], [5450, .29], [5520, .26],
  [5620, .15], [5720, .03], [5800, 0], [5840, -.05], [5900, 0]];
function grade(d: number): number {
  if (d < 2) return -0.42 * smooth(-6, -60, d) * (1 - smooth(-200, -420, d)) + 0.04 * smooth(-6, 2, d);
  if (d < 150) return lerp(0.04, 0.37, smooth(2, 22, d)) + 0.17 * smooth(4, 28, d) * (1 - smooth(60, 150, d));
  for (let i = 1; i < STEEP.length; i++) if (d < STEEP[i][0]) return lerp(STEEP[i - 1][1], STEEP[i][1], smooth(STEEP[i - 1][0], STEEP[i][0], d));
  return 0;
}
const N = D1 - D0;
const T = new Float64Array(N + 1);
for (let i = 1; i <= N; i++) T[i] = T[i - 1] - (grade(D0 + i - 1) + grade(D0 + i)) / 2;
{ const zero = T[-D0]; for (let i = 0; i <= N; i++) T[i] -= zero; }
export function profile(d: number): number {
  const f = clamp(d, D0, D1 - 1.001) - D0, i = Math.floor(f), t = f - i;
  const m0 = T[Math.max(0, i - 1)], m1 = T[i], m2 = T[i + 1], m3 = T[Math.min(N, i + 2)], a = (m2 - m0) / 2, b = (m3 - m1) / 2, t2 = t * t, t3 = t2 * t;
  return m1 * (2 * t3 - 3 * t2 + 1) + a * (t3 - 2 * t2 + t) + m2 * (3 * t2 - 2 * t3) + b * (t3 - t2);
}
export const BOTTOM = profile(RUN + 20);

// ---- layout -------------------------------------------------------------
export function centre(d: number): number {
  const e = smooth(0, 320, d) * (1 - 0.75 * smooth(5320, 5620, d)), calm = 1 - 0.8 * smooth(2330, 2540, d) * (1 - smooth(3120, 3320, d));
  // Further down the mountain the valley twists more tightly.
  const twist = d > 3150 && d < 5400 ? smooth(3150, 3400, d) * (1 - smooth(5150, 5400, d)) * 13 * Math.sin(d * 0.0171 + 1.2) : 0;
  return e * (38 * Math.sin(d * 0.0041 + 0.6) + 20 * calm * Math.sin(d * 0.0093 + 2.1) + twist);
}
/** 1 inside a zone, easing in and out over `soft` metres. */
const zone = (d: number, a: number, b: number, soft: number) => (d < a || d > b ? 0 : smooth(a, a + soft, d) * (1 - smooth(b - soft, b, d)));
/** The safe line: always groomed, always avoids the big drops. */
export function groomCentre(d: number): number {
  const wide = 1 - smooth(1440, 1540, d), wood = zone(d, 860, 1520, 90);
  if (d > 3130) return centre(d) + 9 * Math.sin(d * 0.021) * zone(d, 3150, 3830, 90) - 9.5 * Math.sin(d * 0.017) * zone(d, 3790, 4510, 60);
  return centre(d) + wide * 15 * Math.sin(d * 0.0077) + wood * 9 * Math.sin(d * 0.019) - 31 * zone(d, 2100, 2470, 100);
}
export function groomHalf(d: number): number {
  if (d > 3110) return 31 - 23.5 * smooth(3130, 3230, d) - 1.5 * zone(d, 3780, 4520, 50) - 2 * zone(d, 4500, 5010, 50) + 23.5 * smooth(5480, 5590, d);
  return 14 - 5 * zone(d, 880, 1540, 60) - 4 * zone(d, 2090, 2460, 60) + 17 * smooth(2470, 2560, d);
}
/** The hidden line: slips out of the forest and runs behind the gully's right-hand ridge. */
/** The frozen river winds through the gorge, crossing the safe line now and then. */
export const riverCentre = (d: number) => centre(d) + 9.5 * Math.sin(d * 0.017) * zone(d, 3790, 4510, 60);
// ---- rock walls of the gorge and the chute
interface Wall { start: number; high: number; run: number }
const W0: Wall = { start: 0, high: 0, run: 1 };
function wallAt(d: number, u: number): Wall | null {
  if (d < 3800 || d > 5360) return null;
  const s = u > 0 ? 1.7 : 8.3, g = zone(d, 3800, 4510, 100);
  if (g > 0) { W0.start = 27 + 8 * noise(d * 0.022, s) + 4.5 * noise(d * 0.075, s); W0.high = g * (24 + 15 * noise(d * 0.013, s + 4) + 9 * noise(d * 0.05, s + 9)); W0.run = 14; return W0; }
  const c = zone(d, 4985, 5360, 70); if (c <= 0) return null;
  W0.start = 17 + 3.5 * noise(d * 0.03, s) + 1.5 * noise(d * 0.13, s) + 30 * (1 - c); W0.high = c * (30 + 14 * noise(d * 0.018, s + 4) + 9 * noise(d * 0.06, s + 9)); W0.run = 17; return W0;
}
function walls(d: number, u: number) {
  const w = wallAt(d, u); if (!w) return 0; const au = Math.abs(u), t = clamp((au - w.start) / w.run, 0, 1.4); if (t <= 0) return 0;
  // Ledges, buttresses and gullies, so the wall looks split by frost and not poured.
  const cut = ridged(d * 0.021 + (u > 0 ? 5 : 0), u * 0.02, 3), on = smooth(0.05, 0.3, t) * (1 - smooth(0.85, 1.3, t));
  return w.high * (smooth(0, 1, t) - 0.30 * on * (1 - cut) + 0.09 * smooth(0, 0.25, t) * noise(d * 0.11, u * 0.16) + 0.05 * Math.sin(t * 17 + 4 * noise(d * 0.05, 2.2)) * smooth(0.05, 0.2, t) * (1 - smooth(0.9, 1, t)));
}

// ---- open cracks in the gorge's ice. The safe line crosses each one on a snow bridge.
export const CRACKS = [{ d: 3925, w: 3.2 }, { d: 3992, w: 3.8 }, { d: 4146, w: 3.6 }, { d: 4206, w: 4.4 }, { d: 4338, w: 4.0 }, { d: 4398, w: 5.0 }];
/** Below zero inside a crack, slightly raised at its edge: enough lip to fly across at speed. */
export function crack(x: number, d: number): number {
  if (d < 3900 || d > 4420) return 0;
  for (const c of CRACKS) {
    if (d < c.d - 16 || d > c.d + 16) continue;
    const u = x - centre(d), e = d - (c.d + 0.10 * u + 2.4 * noise(u * 0.13, c.d)); if (e < -11 || e > c.w + 1) continue;
    const half = groomHalf(d), m = smooth(half + 1.6, half + 4.6, Math.abs(x - groomCentre(d))) * (1 - smooth(20, 25, Math.abs(u))); if (m <= 0) return 0;
    return m * (e < 0 ? 0.85 * (1 + e / 11) ** 2 : 0.85 * (1 - smooth(0, 0.6, e)) - 7.5 * smooth(0, 0.8, e) * (1 - smooth(c.w - 0.5, c.w + 0.5, e)));
  }
  return 0;
}
export const HIDDEN = { from: 1370, to: 2228 };
export function hiddenCentre(d: number): number { return centre(d) + lerp(27, 55, smooth(1370, 1490, d)) + 2.5 * Math.sin(d * 0.021) * smooth(1480, 1540, d); }
const gullyAt = (d: number) => zone(d, 1490, 2110, 85);

export interface Surf { groom: number; ice: number; across: number; rock: number }
/** Snow type at a point. What is neither groomed nor ice is powder. */
export function surface(x: number, z: number, out: Surf): Surf {
  const d = -z, a = x - groomCentre(d), aa = Math.abs(a), half = groomHalf(d), g = smooth(230, 262, d) * (1 - smooth(half - 1.6, half + 1.6, aa));
  let ice = 0, rock = 0;
  const range = zone(d, 640, 765, 30), gul = zone(d, 1530, 2080, 50);
  // In the open, ice covers one side of the strip, so there is always a way round it.
  if (range > 0) { const wob = noise(x * 0.13, z * 0.09) * 4; ice = g * range * smooth(-13.5, -10.5, a + wob * 0.4) * (1 - smooth(-1.5, 1.5, a + wob)); }
  if (gul > 0) {
    const wob = noise(x * 0.11, z * 0.05) * 5;
    ice = gul * (1 - smooth(5.5, 8, aa + wob));                                             // frozen stream bed
    const fall = noise(d * 0.045 + 3, a > 0 ? 1.5 : 9.5);                                   // frozen falls on the walls
    ice = Math.max(ice, gul * smooth(0.12, 0.3, fall) * smooth(9, 13, aa + wob * .4) * (1 - smooth(21, 26, aa + wob * .4)) * smooth(-0.25, 0.05, noise(x * 0.35, z * 0.35)));
  }
  if (d > 3790 && d < 5370) {
    const u = x - centre(d), w = wallAt(d, u), river = zone(d, 3850, 4470, 50);
    if (river > 0) {
      const wob = noise(x * 0.12, z * 0.06) * 3.5;
      ice = river * (1 - smooth(4.4, 6.4, Math.abs(x - riverCentre(d)) + wob)) * (1 - g);
      if (crack(x, d) < -0.8) ice = 1;
      const fall = noise(d * 0.05 + 7, u > 0 ? 3.5 : 6.5); if (w) ice = Math.max(ice, river * smooth(0.14, 0.3, fall) * smooth(w.start - 1, w.start + 3, Math.abs(u)) * (1 - smooth(w.start + 12, w.start + 17, Math.abs(u))) * smooth(-0.3, 0, noise(x * 0.3, z * 0.3)));   // frozen falls
    }
    if (w && w.high > 3) rock = smooth(w.start + 1, w.start + 4.5, Math.abs(u)) * (1 - smooth(w.start + w.run, w.start + w.run + 7, Math.abs(u))) * (1 - ice);
    if (d > 4980) { const open = zone(d, 5010, 5350, 30); return out.groom = g * (1 - open) * (1 - rock), out.ice = 0, out.across = a, out.rock = rock, out; }   // no machine can climb the chute
  }
  out.groom = g * (1 - ice) * (1 - rock); out.ice = ice; out.across = a; out.rock = rock;
  return out;
}

// ---- jumps and rails ----------------------------------------------------
/** h = lip height, len = run-up, flat = tabletop, land = landing slope, w = half width. soft = shaped by wind, not by machine. */
interface KickerDef { d: number; u: number; w: number; len: number; h: number; flat: number; land: number; soft?: boolean; g?: boolean }
export interface Kicker extends KickerDef { x: number; sin: number; cos: number }
const ramp = (d: number, u: number, h = 0.5, g = false): KickerDef => ({ d, u, w: 0.9, len: 6, h, flat: 0, land: 0.6, g });
/** Snow-covered natural jump, placed from the safe line (`g`). */
const hit = (d: number, u: number, h: number, w = 4): KickerDef => ({ d, u, w, h, len: 8 + h * 4, flat: 2 + h, land: 12 + h * 7, soft: true, g: true });
const KICKERS: KickerDef[] = [
  { d: 395, u: -24, w: 8, len: 20, h: 1.9, flat: 5, land: 26, soft: true }, { d: 560, u: 14, w: 9, len: 24, h: 2.5, flat: 6, land: 32, soft: true }, { d: 735, u: -14, w: 9, len: 24, h: 2.8, flat: 6, land: 34, soft: true },
  { d: 1010, u: -20, w: 4, len: 14, h: 1.4, flat: 3, land: 16, soft: true }, { d: 1262, u: 16, w: 4, len: 14, h: 1.5, flat: 3, land: 18, soft: true },
  { d: 1690, u: 55, w: 5, len: 16, h: 1.9, flat: 5, land: 22, soft: true }, { d: 1960, u: 55, w: 5, len: 18, h: 2.3, flat: 5, land: 28, soft: true },
  ramp(1130, 4), ramp(1391, -12), ramp(1830, 55),
  { d: 2590, u: -15, w: 3.4, len: 9, h: 1.3, flat: 5, land: 15 }, { d: 2590, u: 5, w: 4.2, len: 13, h: 2.4, flat: 9, land: 26 }, ramp(2580, 21),
  ramp(2700, -18), { d: 2716, u: 2, w: 5, len: 15, h: 2.9, flat: 12, land: 40 }, ramp(2704, 20, 0.45),
  { d: 2846, u: -15, w: 4.2, len: 13, h: 2.4, flat: 9, land: 26 }, ramp(2832, 4, 0.6), { d: 2846, u: 20, w: 3.4, len: 9, h: 1.3, flat: 5, land: 15 },
  // More to jump on the upper mountain.
  { d: 470, u: -36, w: 6, len: 18, h: 2.2, flat: 5, land: 28, soft: true }, { d: 655, u: 34, w: 6, len: 18, h: 2.4, flat: 5, land: 30, soft: true }, { d: 838, u: 27, w: 5, len: 16, h: 2.0, flat: 4, land: 24, soft: true },
  { d: 1185, u: -25, w: 4, len: 14, h: 1.6, flat: 3, land: 18, soft: true }, { d: 1590, u: 55, w: 4, len: 14, h: 1.5, flat: 3, land: 18, soft: true }, ramp(1078, 22),
  // Glades: hits between the trees.
  hit(3236, 19, 1.6), hit(3300, -20, 2.1), ramp(3385, 15, 0.5, true), hit(3462, -20, 2.0), ramp(3548, -15, 0.5, true), hit(3604, 20, 2.5), hit(3732, -20, 2.4),
  // Ridge: the crest itself and the gullies on both sides of it.
  hit(4600, 38, 2.4, 5), hit(4668, -38, 2.4, 5), ramp(4735, 38, 0.5, true), hit(4792, -38, 2.9, 5), hit(4868, 38, 2.9, 5), ramp(4920, -38, 0.5, true),
  // Out of the chute: the biggest jump on the mountain.
  { d: 5442, u: 21, w: 6, len: 24, h: 4.6, flat: 16, land: 58, g: true }, { d: 5452, u: -21, w: 4.5, len: 15, h: 2.6, flat: 9, land: 30, g: true }, ramp(5545, 14, 0.5, true),
  ramp(2966, -19), { d: 2990, u: 0, w: 5.6, len: 17, h: 3.6, flat: 14, land: 50 }, ramp(2966, 19, 0.45),
];
export const kickers: Kicker[] = KICKERS.map(k => {
  const c = k.u === 55 ? hiddenCentre : (d: number) => (k.g ? groomCentre(d) : centre(d)) + k.u, a = Math.atan2(c(k.d + 8) - c(k.d - 8), 16);
  return { ...k, x: c(k.d), sin: Math.sin(a), cos: Math.cos(a) };
});
const CELL = 40, bucket: Kicker[][] = Array.from({ length: Math.ceil(RUN / CELL) + 1 }, () => []);
for (const k of kickers) for (let b = Math.floor((k.d - k.len - 12) / CELL); b <= Math.floor((k.d + k.flat + k.land + 12) / CELL); b++) bucket[b]?.push(k);
function shaped(x: number, d: number): number {
  let y = 0;
  for (const k of bucket[Math.floor(d / CELL)] ?? []) {
    const dx = x - k.x, dd = d - k.d, a = dx * k.sin + dd * k.cos, b = Math.abs(dx * k.cos - dd * k.sin);
    if (a < -k.len || a > k.flat + k.land) continue;
    const side = 1 - smooth(k.w, k.w + (k.soft ? 6 : k.flat ? 1.8 : 0.7), b); if (side <= 0) continue;
    let h: number;
    if (a <= 0) h = k.h * (1 + a / k.len) ** 2;
    else if (!k.flat) h = k.h * (1 - smooth(0, k.land, a));
    else { const top = k.h * 0.72; h = a < k.flat ? lerp(k.h, top, smooth(0, k.soft ? 3 : 0.7, a)) : top * (1 - smooth(k.flat, k.flat + k.land, a)); }
    y = Math.max(y, h * side);
  }
  return y;
}

// ---- cliffs -------------------------------------------------------------
/** Height of the main drop: none on the left (safe way round), medium in the middle, big on the right. */
export function cliffDrop(u: number) { return (6.5 * smooth(-20, -13, u) + 5 * smooth(15, 23, u)) * (1 - smooth(82, 115, u)); }
export function cliffLine(u: number) { return 2230 + 9 * noise(u * 0.05, 3.3) + 2.5 * noise(u * 0.23, 8.1); }
function step(d: number, at: number, A: number, wall: number, soft: number) {
  if (A <= 0) return 0;
  // Ground builds up to the edge, falls away, then meets the slope again further down.
  const up = 0.5 * smooth(at - 130, at - 12, d), fall = 0.66 * smooth(at, at + wall, d) + 0.34 * smooth(at + wall * 0.4, at + soft, d), back = 0.5 * smooth(at + soft, at + soft + 130, d);
  return A * (up - fall + back);
}
/** Rock bands in the glades and frozen steps in the gorge. The safe line always finds the gap. */
export const BANDS = [{ d: 3352, h: 2.4, far: 70 }, { d: 3508, h: 3.0, far: 70 }, { d: 3668, h: 3.8, far: 70 }, { d: 4062, h: 2.6, far: 26 }, { d: 4272, h: 3.4, far: 26 }];
function bands(u: number, d: number) {
  let y = 0;
  for (const b of BANDS) {
    if (d < b.d - 75 || d > b.d + 90) continue; const half = groomHalf(d), aa = Math.abs(u + centre(d) - groomCentre(d)), A = b.h * smooth(half + 3, half + 12, aa) * (1 - smooth(b.far - 12, b.far, Math.abs(u))); if (A <= 0) continue;
    const at = b.d + 6 * noise(u * 0.06, b.d) + 1.5 * noise(u * 0.27, b.d + 3), up = 0.5 * smooth(at - 60, at - 6, d), fall = 0.7 * smooth(at, at + 1.6, d) + 0.3 * smooth(at + 1, at + 14, d), back = 0.5 * smooth(at + 14, at + 76, d);
    y += A * (up - fall + back);
  }
  return y;
}
function drops(u: number, d: number) {
  let y = 0;
  if (d > 2090 && d < 2440) y += step(d, cliffLine(u), cliffDrop(u), 1.7, 38);
  if (d > 2220 && d < 2560) y += step(d, 2372 + 5 * noise(u * 0.07, 12.2), 3.2 * smooth(-17, -11, u) * (1 - smooth(40, 60, u)), 1.4, 18);
  if (d > 170 && d < 500) y += step(d, 318 + 12 * noise(u * 0.03, 5.5), 3.0 * smooth(-14, -26, u) * (1 - smooth(-62, -80, u)), 2.6, 22);   // wind-loaded cornice
  return y;
}

// ---- height -------------------------------------------------------------
const S: Surf = { groom: 0, ice: 0, across: 0, rock: 0 };
const bankStart = (d: number) => lerp(95, 62, smooth(780, 960, d)) + 14 * zone(d, 1400, 2480, 120) - 14 * zone(d, 2500, 3180, 80) + 24 * smooth(5540, 5660, d);
/** Broad shapes only: enough for far scenery and large shadows. */
function broad(x: number, d: number): number {
  const u = x - centre(d), au = Math.abs(u);
  let near = profile(d);
  const start = bankStart(d), b = smooth(start, start + 90, au);
  near += b * lerp(11, 25, smooth(200, 500, d)) * (1 + 0.5 * noise(x * 0.012, d * 0.012)) * (1 - 0.45 * smooth(5550, 5700, d));
  const bowl = zone(d, 240, 900, 150); if (bowl > 0) near += bowl * 8 * Math.min(1.4, (au / 80) ** 2);
  const gul = gullyAt(d);
  if (gul > 0) {
    // Natural half-pipe. The right-hand ridge hides a second, quieter channel.
    const wall = 10.5 * clamp((au - 7) / 23, 0, 1) ** 1.75, lane = u > 0 ? 7.5 * smooth(37, 48, u) * (1 - smooth(62, 78, u)) : 0;
    near += gul * (Math.min(wall, 10.5) - lane + (au > 28 ? 1.4 * noise(x * 0.06, d * 0.06) : 0));
  }
  near += drops(u, d);
  if (d > 3270) near += walls(d, u) + bands(u, d) + 2.6 * zone(d, 4990, 5360, 60) * Math.min(1.4, au / 13) ** 2;
  // The ridge: a narrow crest under the safe line with a gully on either side.
  const crest = zone(d, 4480, 5010, 110);
  if (crest > 0) near -= crest * 9 * (smooth(8, 33, au) - smooth(44, 74, au));
  // Beyond the banks the flank falls away and turns into its own ridges.
  if (au > 130) near += smooth(130, 420, au) * (52 * ridged(x * 0.0045, d * 0.0045, 4) - 24);
  const away = Math.hypot(Math.max(0, au - 120), Math.max(0, d - RUN - 190, -d - 60));
  if (away < 240) return near;
  const k = smooth(240, 3000, away);
  const floor = BOTTOM - 60 + 40 * noise(x * 0.0011, d * 0.0011);
  const peaks = smooth(1700, 6200, away) * 2150 * Math.pow(ridged(x * 0.00031 + 3.7, d * 0.00031 + 9.1, 8), 1.25);
  return lerp(near, floor, k) + peaks + 90 * k * (1 - k) * ridged(x * 0.0018, d * 0.0018, 5);
}
const cell = (a: number, b: number, c: number) => { let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Glades: snow pillows on buried rocks, and a field of moguls beside the smooth lane. */
function lumps(x: number, d: number): number {
  const z = zone(d, 3190, 3810, 50); if (z <= 0) return 0;
  const a = x - groomCentre(d), aa = Math.abs(a), clear = smooth(groomHalf(d) + 2.5, groomHalf(d) + 8, aa); if (clear <= 0) return 0;
  for (const k of bucket[Math.floor(d / CELL)] ?? []) { const dx = x - k.x, dd = d - k.d, s = dx * k.sin + dd * k.cos; if (s > -k.len - 14 && s < k.flat + k.land + 6 && Math.abs(dx * k.cos - dd * k.sin) < k.w + 5) return 0; }
  const mog = zone(d, 3400, 3600, 30) * (a > 0 ? 1 : 0) * (1 - smooth(34, 40, aa)); let y = mog * 0.40 * (Math.sin(a * 0.86) * Math.sin(d * 0.66) + 0.35 * Math.sin(a * 0.41 + d * 0.33));
  const S = 13, i = Math.floor(x / S), j = Math.floor(d / S), h = cell(i, j, 3);
  if (h < 0.30 * (1 - mog)) { const r = 3 + 2.4 * cell(i, j, 4), e = Math.hypot(x - (i + 0.42 + 0.16 * cell(i, j, 5)) * S, (d - (j + 0.42 + 0.16 * cell(i, j, 6)) * S) * 0.85) / r; if (e < 1) y += (0.7 + 1.0 * cell(i, j, 7)) * (1 - smooth(0.25, 1, e)); }
  return y * z * clear;
}
export function height(x: number, z: number): number {
  const d = -z;
  let h = broad(x, d);
  const u = x - centre(d), au = Math.abs(u);
  if (au < 300 && d > -200 && d < RUN + 300) {
    surface(x, z, S);
    const firm = S.groom + S.ice;
    const live = smooth(20, 90, d) * (1 - smooth(2060, 2140, d)) * (1 - 0.65 * gullyAt(d)) + 0.55 * zone(d, 3200, 3790, 80) + 0.8 * zone(d, 4530, 4980, 80);
    // Long rollers to pump through, everywhere above the cliffs.
    if (live > 0) h += live * 0.75 * Math.sin(d * 0.083 + 0.018 * u + 1.5 * Math.sin(d * 0.011));
    // Soft wind-shaped lumps, in the powder only.
    h += (1 - firm) * (0.34 * noise(x * 0.041, z * 0.035) * (0.4 + live) + 0.9 * live * noise(x * 0.017 + 5, z * 0.015));
    h += (1 - firm) * 0.22;           // powder sits above the pressed snow
    if (d > 0) h += shaped(x, d);
    if (d > 3190 && d < 4420) h += lumps(x, d) + crack(x, d) - 0.5 * zone(d, 3850, 4470, 60) * (1 - smooth(3.5, 7.5, Math.abs(x - riverCentre(d)))) * (1 - S.groom);
  }
  return h;
}
export function normalAt(x: number, z: number, out: { x: number; y: number; z: number }, e = 0.35) {
  const hx = (height(x + e, z) - height(x - e, z)) / (2 * e), hz = (height(x, z + e) - height(x, z - e)) / (2 * e);
  const l = 1 / Math.sqrt(hx * hx + hz * hz + 1);
  out.x = -hx * l; out.y = l; out.z = -hz * l;
  return out;
}
/** How much of the sun a point sees (0..1), by walking towards the sun over the terrain. */
export function sunAt(x: number, y: number, z: number, steps = 22): number {
  let t = 4, vis = 1;
  for (let i = 0; i < steps; i++) {
    const c = y + SUN[1] * t - broad(x + SUN[0] * t, -(z + SUN[2] * t));
    vis = Math.min(vis, 0.5 + (c * 16) / t);
    if (vis <= 0) return 0;
    t *= 1.36;
  }
  return smooth(0, 1, vis);
}

// ---- rails --------------------------------------------------------------
export interface Rail { a: [number, number, number]; b: [number, number, number]; dir: [number, number, number]; len: number; kind: 'rail' | 'box' | 'log' }
const RAILS: { d: number; u: number; len: number; h: number; kind: Rail['kind'] }[] = [
  { d: 1130, u: 4, len: 13, h: .62, kind: 'log' }, { d: 1391, u: -12, len: 15, h: .62, kind: 'log' }, { d: 1830, u: 55, len: 17, h: .62, kind: 'log' },
  { d: 2580, u: 21, len: 14, h: .62, kind: 'box' }, { d: 2700, u: -18, len: 15, h: .62, kind: 'rail' }, { d: 2704, u: 20, len: 11, h: .55, kind: 'box' },
  { d: 2832, u: 4, len: 22, h: .72, kind: 'rail' }, { d: 2966, u: -19, len: 17, h: .62, kind: 'rail' }, { d: 2966, u: 19, len: 15, h: .55, kind: 'box' },
  { d: 1078, u: 22, len: 12, h: .62, kind: 'log' }, { d: 3385, u: 15, len: 16, h: .62, kind: 'log' }, { d: 3548, u: -15, len: 14, h: .62, kind: 'log' }, { d: 4735, u: 38, len: 19, h: .62, kind: 'log' }, { d: 4920, u: -38, len: 17, h: .62, kind: 'log' }, { d: 5545, u: 14, len: 18, h: .62, kind: 'rail' },
];
export const rails: Rail[] = RAILS.map(r => {
  const k = kickers.find(q => q.d === r.d && q.u === r.u)!, at = (a: number): [number, number, number] => { const x = k.x + k.sin * a, d = k.d + k.cos * a; return [x, height(x, -d) + r.h, -d]; };
  const a = at(0.9), b = at(0.9 + r.len), len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return { a, b, len, kind: r.kind, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len] };
});
