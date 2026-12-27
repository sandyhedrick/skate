// Where trees, rocks and houses stand. Seeded, so workers (shadows), physics and drawing agree.
import { BANDS, centre, CRACKS, cliffDrop, cliffLine, groomCentre, groomHalf, hiddenCentre, HIDDEN, kickers, RUN, SUN, height, ZONE } from './mountain';
import { clamp, lerp, noise, smooth } from './noise';

export interface Tree { x: number; z: number; h: number; r: number; seed: number }
export interface Rock { x: number; z: number; s: number; seed: number; tall: number }
export interface House { x: number; z: number; w: number; l: number; h: number; turn: number; kind: 0 | 1 }
const hash = (a: number, b: number, c: number) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Keeps run-ups and landings of every jump clear. */
function nearJump(x: number, d: number, m: number) {
  return kickers.some(k => { const dx = x - k.x, dd = d - k.d, a = dx * k.sin + dd * k.cos, b = Math.abs(dx * k.cos - dd * k.sin); return a > -42 && a < 78 + (k.flat ? k.land * 1.2 : 12) && b < k.w + m; })
    // Open lanes that lead over the drops.
    || (d > 3290 && d < 3770 && BANDS.some(b => d > b.d - 48 && d < b.d + 85 && Math.abs(Math.abs(x - groomCentre(d)) - 22.5) < 3 + m));
}
const inHidden = (x: number, d: number, m: number) => d > HIDDEN.from && d < HIDDEN.to + 90 && Math.abs(x - hiddenCentre(d)) < m;

export function trees(): Tree[] {
  const out: Tree[] = [], C = 6.2, posts = lamps();
  for (let j = Math.floor(700 / C); j < (RUN + 170) / C; j++) for (let i = -31; i <= 31; i++) {
    const d = (j + 0.15 + 0.7 * hash(i, j, 1)) * C, u = (i + 0.15 + 0.7 * hash(i, j, 2)) * C, x = centre(d) + u, au = Math.abs(u);
    let p: number;
    const clump = noise(x * 0.021 + 4, d * 0.021) , wood = smooth(ZONE.forest - 60, ZONE.forest + 50, d) * (1 - smooth(1470, 1530, d)), glade = smooth(ZONE.glades + 10, ZONE.glades + 110, d) * (1 - smooth(3740, 3810, d));
    const rising = d > ZONE.gorge && d < ZONE.runout;
    const edge = d < 1560 ? 74 : d < ZONE.cliffs + 40 ? 78 : d < ZONE.park ? 70 : d < ZONE.glades ? 44 : d < ZONE.gorge ? 74 : d < ZONE.ridge ? 48 : d < ZONE.chute ? 66 : d < ZONE.runout ? 45 : d < ZONE.village ? 48 : 84;
    p = lerp(0.62, 0.3, smooth(105, 150, au)) * smooth(edge, edge + 16, au) * smooth(700, 1000, d) + 0.05 * smooth(720, 900, d) * smooth(35, 60, au) * (1 - wood) * (d < ZONE.forest ? 1 : 0);
    if (wood > 0) p = Math.max(p, wood * (0.40 + 0.9 * clump + 0.18 * smooth(45, 70, au)));
    if (glade > 0) p = Math.max(p, glade * (0.33 + 0.8 * clump + 0.2 * smooth(40, 70, au)));
    if (rising && d > ZONE.ridge && d < ZONE.chute && au < 66) p = Math.max(p, 0.07);
    // Trees screen the way into the hidden line.
    if (d > 1395 && d < 1560) { const s = Math.abs(x - hiddenCentre(d)); if (s > 8 && s < 17) p = 0.9; }
    if (hash(i, j, 3) > p) continue;
    if (Math.abs(x - groomCentre(d)) < groomHalf(d) + 3.2 || inHidden(x, d, 7.5) || nearJump(x, d, 3)) continue;
    if (rising && au < 48 && (d < ZONE.ridge || d > ZONE.chute)) continue;
    if (posts.some(l => Math.abs(l.z + d) < 3 && Math.abs(l.x - x) < 3)) continue;
    if (d > ZONE.village && au < 80) continue;
    const s = hash(i, j, 4), h = (7.5 + 9.5 * s * s ** 0.3) * (0.62 + 0.38 * smooth(720, 1050, d)) * (0.8 + 0.5 * clamp(0.5 + clump, 0, 1));
    out.push({ x, z: -d, h, r: h * (0.165 + 0.045 * hash(i, j, 5)), seed: hash(i, j, 6) });
  }
  return out;
}

export function rocks(): Rock[] {
  const out: Rock[] = [], put = (x: number, d: number, s: number, k: number, tall = 1) => out.push({ x, z: -d, s, seed: hash(k, Math.round(d), 7), tall });
  // Gate stones at the hidden entrance: the only hint.
  for (const s of [-1, 1]) put(hiddenCentre(1450) + s * 8.4, 1450, 2.5, s, 1.5);
  // Broken blocks along the cliff edges, never on the take-off lines.
  for (let k = 0; k < 70; k++) {
    const u = -24 + 112 * hash(k, 1, 11), A = cliffDrop(u), d = cliffLine(u) + (hash(k, 2, 11) < 0.5 ? -1.6 : 3.4) + 2 * hash(k, 3, 11);
    if (A < 2 || (u > -9 && u < 12) || (u > 28 && u < 68)) continue;
    put(centre(d) + u, d, 0.9 + 1.9 * hash(k, 4, 11), k, 0.8 + 0.6 * hash(k, 5, 11));
  }
  for (let k = 0; k < 420; k++) {
    const d = 290 + 2100 * hash(k, 6, 11), u = -92 + 184 * hash(k, 7, 11), x = centre(d) + u, s = 0.5 + 2.2 * hash(k, 8, 11) ** 3;
    const wild = d < ZONE.forest ? smooth(30, 70, Math.abs(u)) * 0.5 : d > 1540 && d < ZONE.cliffs ? (Math.abs(u) > 29 && Math.abs(u) < 42 ? 0.9 : 0.04) : 0.16;
    if (hash(k, 9, 11) > wild || Math.abs(x - groomCentre(d)) < groomHalf(d) + 4 + s || inHidden(x, d, 8 + s) || nearJump(x, d, 4 + s) || (d > 2130 && d < 2420)) continue;
    put(x, d, s, k, 0.7 + 0.5 * hash(k, 10, 11));
  }
  // Lower mountain: blocks fallen from the walls, stones on the ridge, boulders in the glades.
  for (let k = 0; k < 520; k++) {
    const d = 3180 + 2200 * hash(k, 6, 12), u = -80 + 160 * hash(k, 7, 12), au = Math.abs(u), x = centre(d) + u, s = 0.5 + 2.0 * hash(k, 8, 12) ** 2.6;
    const gorge = d > ZONE.gorge && d < ZONE.ridge, chute = d > ZONE.chute, wild = gorge ? (au > 19 && au < 27 ? 0.95 : au > 48 ? 0.2 : 0) : chute ? (au > 13.5 && au < 18 ? 0.9 : au > 45 ? 0.15 : 0) : d < ZONE.gorge ? 0.20 : 0.13;
    if (hash(k, 9, 12) > wild || Math.abs(x - groomCentre(d)) < (chute ? 12 : groomHalf(d) + 4) + s || nearJump(x, d, 5 + s) || CRACKS.some(c => Math.abs(d - c.d) < 14)) continue;
    put(x, d, s, k + 1000, 0.7 + 0.6 * hash(k, 10, 12));
  }
  return out;
}

export function houses(): House[] {
  const out: House[] = [];
  const spots: [number, number, number][] = [[3215, -52, .2], [3240, 50, -.15], [3268, -46, .1], [3296, 47, -.3], [3318, -56, .35], [3346, 44, -.2], [3372, -45, .25], [3404, 50, -.5], [3430, -44, .6], [3462, 30, -.9], [3474, -14, 1.35], [3478, 8, 1.62], [3452, -30, 1.0],
    [3258, 78, -.1], [3330, -82, .2], [3380, 78, -.3], [3420, -74, .4], [3510, -36, 1.2], [3516, 26, 1.75], [3506, 56, 2.1]];
  spots.forEach(([d0, u, turn], i) => { const d = d0 + 2400; const s = 0.9 + 0.35 * hash(i, 1, 21); out.push({ x: centre(d) + u, z: -d, w: 8.2 * s, l: 10.5 * s, h: (i % 3 ? 5.4 : 3.6) * s, turn, kind: 0 }); });
  out.push({ x: centre(5930) - 4, z: -5930, w: 7, l: 14, h: 6.5, turn: 1.5, kind: 1 });   // chapel at the end of the street
  return out;
}

// ---- lamps for riding at night --------------------------------------------
export interface Lamp { x: number; z: number; side: number }
export const LAMP_H = 6.2;
export function lamps(): Lamp[] {
  const out: Lamp[] = []; let s = 1;
  for (let d = 24; d < RUN + 60; d += 34) { s = -s; if (CRACKS.some(c => Math.abs(c.d - d) < 9)) continue; const c = d < 240 ? centre(d) : groomCentre(d), w = d < 240 ? 9 : groomHalf(d) + 3.4; if (nearJump(c + s * w, d, 0.5)) s = -s; if (nearJump(c + s * w, d, 0.5)) continue; out.push({ x: c + s * w, z: -d, side: s }); if ((d > ZONE.park - 40 && d < ZONE.glades - 40) || d > ZONE.village) out.push({ x: c - s * w, z: -d - 10, side: -s }); }
  return out;
}
/** Light on the ground at distance r from the foot of a lamp. */
const pool = (r: number) => (LAMP_H * LAMP_H / (LAMP_H * LAMP_H + r * r)) ** 1.35 * (1 - smooth(18, 30, r));
export const lampAt = (() => { let L: Lamp[] | null = null; return (x: number, z: number) => { L ??= lamps(); let v = 0; for (const l of L) { const dz = l.z - z; if (dz > 30 || dz < -30) continue; const r = Math.hypot(l.x - l.side * 1.2 - x, dz); if (r < 30) v += pool(r); } return v / (1 + 0.5 * v); }; })();

// ---- baked shade of trees, rocks and houses ------------------------------
export const SHADE = { x0: -200, w: 400, d0: 200, len: 5800, res: 0.625 };   // metres
/** Paints one strip of rows [r0, r1) of the shade map. 255 = full sun. */
export function paintShade(r0: number, r1: number, res = SHADE.res): Uint8Array {
  const W = Math.round(SHADE.w / res), out = new Uint8Array(W * (r1 - r0)).fill(255);
  const sl = Math.hypot(SUN[0], SUN[2]), dx = -SUN[0] / sl, dd = SUN[2] / sl, rise = SUN[1] / sl;   // away from the sun, in x and d
  const cast = (x: number, d: number, H: number, wide: (y: number) => number, strength: number, reach = 90) => {
    const dA = SHADE.d0 + r0 * res, dB = SHADE.d0 + r1 * res; if (d < dA - 14 && d + dd * reach < dA - 14 || Math.min(d, d + dd * reach) > dB + 14) return;
    const y0 = height(x, -d); let hA = y0, hB = y0;
    for (let s = 0; s < reach; s += res * 0.8) {
      const seg = s % 5; if (seg < res * 0.8) { hA = hB; hB = height(x + dx * (s - seg + 5), -(d + dd * (s - seg + 5))); }
      const y = hA + (hB - hA) * (seg / 5) + s * rise - y0; if (y > H) break;
      const half = wide(Math.max(0, y)), soft = 0.35 + s * 0.025, cx = x + dx * s, cd = d + dd * s, m = half + soft, n = Math.ceil(m / res);
      for (let k = -n; k <= n; k++) {
        const o = k * res, px = Math.floor((cx - dd * o - SHADE.x0) / res), py = Math.floor((cd + dx * o - SHADE.d0) / res) - r0;
        if (px < 0 || px >= W || py < 0 || py >= r1 - r0) continue;
        const cover = strength * clamp((m - Math.abs(o)) / (2 * soft), 0, 1) * (half > 0.02 ? 1 : 0), i = py * W + px, v = 255 * (1 - cover); if (v < out[i]) out[i] = v;
      }
    }
  };
  for (const t of trees()) cast(t.x, -t.z, t.h, y => (y < t.h * 0.1 ? 0.16 : t.r * (1 - y / t.h) * (0.78 + 0.3 * Math.sin(y * 5.1 + t.seed * 9))), 0.88);
  for (const r of rocks()) cast(r.x, -r.z, r.s * 0.95 * r.tall, y => r.s * Math.sqrt(Math.max(0, 1 - (y / (r.s * r.tall)) ** 2)), 0.92, 25);
  for (const h of houses()) cast(h.x, -h.z, h.h + h.w * 0.45, y => (y < h.h ? h.l * 0.5 : h.l * 0.5 * (1 - (y - h.h) / (h.w * 0.5))), 0.94, 70);
  // Second channel: how much lamplight falls here at night.
  const both = new Uint8Array(out.length * 2); for (let i = 0; i < out.length; i++) both[i * 2] = out[i];
  for (const l of lamps()) { const lx = l.x - l.side * 1.2, R = 30, pyc = (-l.z - SHADE.d0) / res - r0, pxc = (lx - SHADE.x0) / res, n = Math.ceil(R / res);
    for (let y = Math.max(0, Math.floor(pyc - n)); y < Math.min(r1 - r0, pyc + n); y++) for (let x = Math.max(0, Math.floor(pxc - n)); x < Math.min(W, pxc + n); x++) { const v = pool(Math.hypot(x + 0.5 - pxc, y + 0.5 - pyc) * res); if (v > 0) { const i = (y * W + x) * 2 + 1; both[i] = Math.min(255, both[i] + v * 170); } } }
  return both;
}

// ---- things you can hit --------------------------------------------------
export interface Solid { x: number; z: number; r: number; top: number; kind: 'tree' | 'rock' | 'house' | 'lamp'; wide: number }
const ROW = 12; let grid: Solid[][] | null = null;
function build() {
  const g: Solid[][] = Array.from({ length: Math.ceil((RUN + 300) / ROW) }, () => []), add = (s: Solid) => g[Math.floor(-s.z / ROW)]?.push(s);
  for (const t of trees()) add({ x: t.x, z: t.z, r: 0.16 + t.h * 0.012, top: t.h * 0.9, kind: 'tree', wide: t.r });
  for (const r of rocks()) add({ x: r.x, z: r.z, r: r.s * 0.86, top: r.s * 0.75 * r.tall, kind: 'rock', wide: r.s });
  for (const l of lamps()) add({ x: l.x, z: l.z, r: 0.12, top: LAMP_H, kind: 'lamp', wide: 0.2 });
  for (const h of houses()) for (const k of [-0.5, 0, 0.5]) add({ x: h.x + Math.sin(h.turn) * h.l * k * 0.6, z: h.z + Math.cos(h.turn) * h.l * k * 0.6, r: h.w * 0.56, top: 20, kind: 'house', wide: h.w * 0.6 });
  return g;
}
export function nearSolids(z: number, fn: (s: Solid) => void) {
  grid ??= build(); const r = Math.floor(-z / ROW);
  for (let k = r - 1; k <= r + 1; k++) for (const s of grid[k] ?? []) fn(s);
}
