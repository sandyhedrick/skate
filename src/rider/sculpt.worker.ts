/// <reference lib="webworker" />
// Sculpts the clothed rider from distance functions, then turns it into meshes with
// skin weights and baked soft shadowing. Runs off the main thread.
import { clamp, lerp, noise, smooth } from '../world/noise';

export interface FrameData { o: number[]; r: number[] }           // origin, columns x y z
export interface SculptJob { part: Part; frames: Record<string, FrameData>; len: { THIGH: number; SHIN: number; UPPER: number; FORE: number }; order: string[]; fine: number }
export type Part = 'jacket' | 'pants' | 'head' | 'glove' | 'boot';
type Sdf = (x: number, y: number, z: number) => number;

let F: SculptJob['frames'], LEN: SculptJob['len'];
let plain = false;                  // true: leave out folds, for soft shadowing and far-off checks
let lx = 0, ly = 0, lz = 0, gt = 0;
function loc(f: FrameData, x: number, y: number, z: number) {
  const a = x - f.o[0], b = y - f.o[1], c = z - f.o[2], r = f.r;
  lx = a * r[0] + b * r[1] + c * r[2]; ly = a * r[3] + b * r[4] + c * r[5]; lz = a * r[6] + b * r[7] + c * r[8];
}
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
/** Tapered capsule along local Y of the frame last given to loc(). */
function limb(len: number, r0: number, r1: number) {
  gt = clamp(ly / len, 0, 1); return Math.hypot(lx, ly - gt * len, lz) - lerp(r0, r1, gt);
}
function seg(x: number, y: number, z: number, a: number[], b: number[], r0: number, r1: number) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], t = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
  return Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t, z - a[2] - uz * t) - lerp(r0, r1, t);
}
const ell = (x: number, y: number, z: number, a: number, b: number, c: number) => { const k = Math.hypot(x / a, y / b, z / c); const g = Math.hypot(x / a / a, y / b / b, z / c / c); return g > 1e-6 ? k * (k - 1) / g : -Math.min(a, b, c); };
/** Body tube with a changing oval cross-section: rows of [y, depth, width, forward offset]. */
function tube(rows: number[][], round = 2.5) {
  const n = rows.length; let i = 0; while (i < n - 2 && ly > rows[i + 1][0]) i++;
  const a = rows[i], b = rows[i + 1], t = smooth(0, 1, (ly - a[0]) / (b[0] - a[0]));
  const d = lerp(a[1], b[1], t), w = lerp(a[2], b[2], t), x = lx - lerp(a[3], b[3], t);
  const ax = Math.abs(x) / d, az = Math.abs(lz) / w, e2 = Math.sqrt(ax * ax + az * az);
  // The exact oval only matters near the surface.
  const q = Math.abs(e2 - 1) > 0.6 ? e2 : Math.pow(Math.pow(ax, round) + Math.pow(az, round), 1 / round);
  return smax((q - 1) * Math.min(d, w), Math.max(rows[0][0] - ly, ly - rows[n - 1][0]), 0.03);
}
/** Real cloth creases: rounded rolls with tight valleys between them. They run round the limb, slant, fork and die out. */
function rolls(t: number, ang: number, seed: number, freq: number, slant: number, soft = 0.012) {
  const s = Math.sin(ang), c = Math.cos(ang), warp = noise(t * freq * 0.35 + seed * 3.1, c * 1.3 + s * 0.8 + seed) * 0.95;
  const ph = t * freq + slant * Math.sin(ang + seed) + warp, live = smooth(-0.28, 0.22, noise(t * freq * 0.28 + seed * 5.3 + s * 0.9, c * 1.5 - seed * 1.7));
  return (Math.sqrt(Math.sqrt(Math.sin(Math.PI * ph) ** 2 + soft)) - 0.72) * live;   // `soft` rounds the valleys, so the mesh can follow them
}

/** How deep the last jacket sample lies under the outside of the cloth: ~0 outside, the cloth thickness on the lining. */
let deep = 0, brim = 0;            // ... and how high it is above the hem line
const CLOTH = 0.021;
const jacket: Sdf = (x, y, z) => {
  loc(F.torso, x, y, z); const tx = lx, ty = ly, tz = lz;
  let d = tube([[-0.02, .148, .192, 0], [0.12, .142, .186, 0], [0.30, .150, .205, .004], [0.41, .128, .196, 0], [0.475, .088, .112, 0], [0.50, .074, .082, .008]]);
  loc(F.hips, x, y, z); const hy = ly, hx = lx, hz = lz;
  d = smin(d, tube([[-0.30, .176, .224, .016], [-0.04, .168, .212, .012], [0.10, .148, .192, 0], [0.16, .11, .15, 0]]), 0.07);
  // The skirt of the jacket lies over the tops of the thighs.
  if (hy < 0.20) for (const k of ['f', 'b']) { loc(F['thigh' + k], x, y, z); d = smin(d, seg(lx, ly, lz, [0, -0.04, 0], [0, 0.015, 0], .150, .148) + 0.7 * Math.max(0, hy - 0.02), 0.06); }   // fades out before the waist
  if (!plain && Math.abs(d) < 0.03) {
    const a = Math.atan2(tz, tx), side = Math.abs(Math.sin(a));
    const waist = Math.exp(-(((ty - 0.09) / 0.085) ** 2)), arm = smooth(0.22, 0.40, ty) * side;
    d -= 0.010 * rolls(ty, a, 2.1, 13, 0.9, 0.10) * (0.10 + 0.90 * waist);                         // gathers at the waist
    d -= 0.009 * rolls(ty * 0.8 + Math.abs(tz) * 0.9, a * 0.5, 5.2, 13, 0.3) * arm;         // pulls from the armpits
    d -= 0.005 * rolls(tz * 0.8, ty * 5, 7.7, 9, 0.5) * smooth(0.02, -0.08, hy);            // soft drape of the skirt
    if (tx > 0) d += 0.004 * Math.exp(-((tz / 0.010) ** 2)) * smooth(0.52, 0.48, ty);        // zip channel
  }
  // Open at the bottom: a shell with cloth thickness, not a plug.
  const hem = hy + 0.150 + 0.022 * smooth(0.02, -0.12, hx) - 0.012 * smooth(0.12, 0.26, Math.abs(hz));   // height above the hem line
  if (!plain) d += 0.004 * Math.exp(-(((hem - 0.026) / 0.010) ** 2));                          // stitched hem
  deep = -d; brim = hem; d = smax(d, -Math.max(d + CLOTH, hy), 0.006); d = smax(d, -hem, 0.016);
  // Chest pocket and hand pockets.
  loc(F.torso, x, y, z);
  const pk = (px: number, py: number, w: number, h: number) => Math.max(Math.abs(tz - px) - w, Math.abs(ty - py) - h);
  if (tx > 0) d -= 0.0045 * (smooth(0.004, -0.004, pk(0.095, 0.30, 0.045, 0.034)));
  if (tx > 0 && hx > 0) d -= 0.004 * (smooth(0.004, -0.004, pk(0.115, 0.045, 0.05, 0.05)) + smooth(0.004, -0.004, pk(-0.115, 0.045, 0.05, 0.05)));
  for (const k of ['f', 'b']) {
    loc(F['up' + k], x, y, z); const ux = lx, uz = lz; let u = limb(LEN.UPPER, .090, .073); const t1 = gt;
    loc(F['fore' + k], x, y, z); const vx = lx, vz = lz, fy = ly;
    let f = limb(LEN.FORE, .073, .061); const t2 = gt;
    if (Math.min(u, f) > d + 0.06) continue;
    if (!plain && Math.min(Math.abs(u), Math.abs(f)) < 0.03) {
      const a1 = Math.atan2(uz, ux), a2 = Math.atan2(vz, vx), s = k === 'f' ? 1.3 : 3.9, inner1 = 0.5 - 0.5 * Math.cos(a1), inner2 = 0.5 - 0.5 * Math.cos(a2);
      u -= 0.012 * rolls(t1 * 0.30, a1, s, 24, 0.55) * (0.16 + 0.84 * Math.max(smooth(0.45, 0.95, t1) * inner1, smooth(0.30, 0.0, t1) * 0.55));
      f -= 0.012 * rolls(t2 * 0.27, a2, s + 1, 25, 0.5) * (0.14 + 0.86 * Math.max(smooth(0.45, 0.0, t2) * inner2, smooth(0.50, 0.86, t2) * 0.8));
      f += 0.010 * Math.exp(-(((fy - LEN.FORE * 0.90) / 0.012) ** 2));      // cuff strap
    }
    f = smax(f, fy - LEN.FORE - 0.005, 0.012);
    d = smin(d, smin(u, f, 0.03), 0.042);
  }
  // Hood resting on the back, collar round the neck.
  const hood = Math.max(ell(tx + 0.105, ty - 0.475, tz, .080, .085, .135), -ell(tx + 0.070, ty - 0.545, tz, .060, .045, .095));
  d = smin(d, hood - 0.007 * rolls(ty + Math.abs(tz) * 0.5, tz * 5, 6.2, 17, 0.4), 0.022);
  const rr = Math.hypot(tx - 0.012, tz * 0.94);
  const collar = smax(Math.abs(rr - 0.082 - 0.10 * Math.max(0, ty - 0.5)) - 0.010, Math.abs(ty - 0.505) - 0.055, 0.01);
  return smin(d, collar, 0.022);
};
const pants: Sdf = (x, y, z) => {
  loc(F.hips, x, y, z);
  let d = tube([[-0.13, .118, .150, 0], [-0.04, .134, .172, 0], [0.02, .104, .140, 0], [0.05, .085, .118, 0]]);
  for (const k of ['f', 'b']) {
    loc(F['thigh' + k], x, y, z); const ux = lx, uz = lz; let u = limb(LEN.THIGH, .122, .097); const t1 = gt;
    loc(F['shin' + k], x, y, z); const vx = lx, vz = lz, sy = ly; let f = limb(LEN.SHIN, .097, .108); const t2 = gt;
    if (Math.min(u, f) > d + 0.07) continue;
    if (!plain && Math.min(Math.abs(u), Math.abs(f)) < 0.04) {
      const a1 = Math.atan2(uz, ux), a2 = Math.atan2(vz, vx), s = k === 'f' ? 0.7 : 5.3, in1 = 0.5 - 0.5 * Math.cos(a1), in2 = 0.5 - 0.5 * Math.cos(a2);
      u -= 0.016 * rolls(t1 * 0.45, a1, s, 15, 0.8) * (0.16 + 0.84 * Math.max(smooth(0.60, 1, t1) * in1, smooth(0.32, 0.05, t1) * 0.8));
      f -= 0.019 * rolls(t2 * 0.44, a2, s + 2, 16, 0.55) * (0.16 + 0.84 * Math.max(smooth(0.35, 0, t2) * in2, smooth(0.52, 0.90, t2)));
      u -= 0.006 * smooth(0.80, 0.97, t1) * (1 - in1) * smooth(0.5, 0.85, Math.cos(a1)); f -= 0.006 * smooth(0.20, 0.03, t2) * smooth(0.5, 0.85, Math.cos(a2));   // knee panel
    }
    f = smax(f, sy - LEN.SHIN - 0.005, 0.014);
    d = smin(d, smin(u, f, 0.035), 0.05);
  }
  return d;
};

// ---- head: helmet, goggles and face warmer, in head space (-Z = face) --------
const lensBox = (x: number, y: number) => {
  const b = Math.hypot(Math.max(Math.abs(x) - 0.052, 0), Math.max(Math.abs(y - 0.080) - 0.016, 0)) - 0.030;
  return smax(b, 0.021 - Math.hypot(x, y - 0.030), 0.012);
};
const face: Sdf = (x, y, z) => {
  let d = ell(x, y - 0.065, z - 0.005, .080, .118, .100);
  d = smin(d, ell(x, y + 0.012, z + 0.045, .050, .045, .052), 0.05);
  d = smin(d, ell(x, y - 0.036, z + 0.098, .015, .026, .020), 0.03);
  const neck = Math.max(Math.hypot(x, z - 0.012) - lerp(0.054, 0.066, smooth(-0.10, 0.0, y)), Math.abs(y + 0.045) - 0.060);
  d = smin(d, neck, 0.05);
  return Math.abs(d) < 0.03 ? d - 0.0045 * rolls(y, Math.atan2(x, z), 1.9, 34, 0.5) * smooth(0.04, -0.03, y) : d;
};
const helmet: Sdf = (x, y, z) => {
  const e = ell(x, y - 0.098, z - 0.010, .120, .126, .146);
  let d = Math.max(e, -(e + 0.022));
  if (z > -0.075) d -= 0.0035 * smooth(0.021, 0.017, Math.abs(y - 0.088 - (z + 0.05) * 0.05));      // goggle strap
  const rim = z < -0.03 ? lerp(-0.018, 0.128, smooth(-0.03, -0.090, z)) : lerp(-0.018, 0.030, smooth(0.045, 0.115, z));
  d = smax(d, rim - y, 0.012);
  for (const vx of [0.030, 0.072]) d = smax(d, 0.009 - seg(Math.abs(x), y, z, [vx, 0.222 - vx * 0.5, -0.045], [vx * 0.9, 0.222 - vx * 0.5, 0.055], 0, 0), 0.006);
  d = smin(d, smax(Math.abs(e - 0.002) - 0.005, Math.abs(y - rim - 0.008) - 0.007, 0.005), 0.008);     // soft edge trim
  return d;
};
const gog = (x: number, y: number, z: number) => ell(x, y - 0.082, z - 0.006, .112, .112, .132);
const frameS: Sdf = (x, y, z) => z > -0.02 ? 0.05 + z : smax(Math.abs(gog(x, y, z) + 0.008) - 0.017, Math.abs(lensBox(x, y) - 0.004) - 0.0065, 0.006);
const lens: Sdf = (x, y, z) => z > -0.02 ? 0.05 + z : smax(Math.abs(gog(x, y, z) - 0.002) - 0.006, lensBox(x, y) - 0.001, 0.005);

/** Snowboard glove, palm towards -X, fingers along Y, thumb on the -Z side. Relaxed and slightly curled, as when balancing. */
const glove: Sdf = (x, y, z) => {
  let d = smin(ell(x - .002, y - .052, z, .024, .052, .049), ell(x + .004, y - .030, z + .020, .025, .034, .030), 0.02);     // palm and heel of the thumb
  for (let i = 0; i < 4; i++) {
    const w = (i - 1.5) * .0225, l = [.92, 1.05, 1.0, .80][i], c = [.75, .9, 1.05, 1.2][i], y0 = [.082, .087, .085, .078][i], sp = w * 1.10;
    const p1 = [-.004 * c, y0 + .036 * l, sp], p2 = [-.019 * c, y0 + .063 * l, sp * 1.02], p3 = [-.040 * c, y0 + .078 * l, sp];
    const g = Math.min(seg(x, y, z, [.004, y0 - .016, w], p1, .0145, .0135), seg(x, y, z, p1, p2, .0135, .0128), seg(x, y, z, p2, p3, .0128, .0112));
    d = smin(d, g, 0.007);
  }
  const th = smin(seg(x, y, z, [-.006, .026, -.036], [-.016, .058, -.063], .0185, .0155), seg(x, y, z, [-.016, .058, -.063], [-.026, .088, -.066], .0155, .0122), 0.006);
  d = smin(d, th, 0.014);
  d = smin(d, ell(x - .019, y - .064, z, .010, .024, .040), 0.010);                                                       // padded back
  let c = smax(Math.hypot(x, z * .86) - lerp(.046, .034, smooth(-.05, .02, y)), Math.abs(y + .014) - .046, .010);
  c += .0035 * Math.exp(-(((y - .008) / .005) ** 2));                                                                       // wrist strap
  return smin(d, c, 0.016);
};
/** Boot in foot space: X = toes, sole on y = 0. */
const boot: Sdf = (x, y, z) => {
  let d = smin(seg(x, y, z, [-.075, .058, 0], [.115, .050, 0], .050, .046), ell(x - .06, y - .075, z, .105, .050, .050), 0.03);
  d = smin(d, seg(x, y, z, [-.055, .07, 0], [-.045, .275, 0], .061, .071), 0.045);
  d = smax(d, 0.022 - y, 0.006); d = smax(d, y - 0.30, 0.012);
  d += 0.004 * Math.exp(-(((x - .02 + (y - .1) * .2) / .006) ** 2)) * smooth(.06, .09, y) + 0.003 * Math.exp(-(((y - .185) / .006) ** 2));
  const sole = smax(Math.hypot(Math.max(Math.abs(x - .018) - .088, 0), z) - .054 - .004 * Math.sign(Math.sin(x * 190)) * smooth(.012, .004, y), Math.abs(y - .015) - .014, 0.006);
  return smin(d, sole, 0.004);
};

// ---- meshing (surface nets) ----------------------------------------------
function mesh(f: Sdf, lo: number[], hi: number[], h: number) {
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h) + 1), [nx, ny, nz] = n, B = 4;
  const v = new Float32Array(nx * ny * nz), at = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  for (let z = 0; z < nz; z += B) for (let y = 0; y < ny; y += B) for (let x = 0; x < nx; x += B) {
    // Skip blocks that are clearly away from the surface.
    const c = f(lo[0] + (x + 1.5) * h, lo[1] + (y + 1.5) * h, lo[2] + (z + 1.5) * h), far = Math.abs(c) > h * 4.5 + 0.022;
    for (let k = z; k < Math.min(z + B, nz); k++) for (let j = y; j < Math.min(y + B, ny); j++) for (let i = x; i < Math.min(x + B, nx); i++)
      v[at(i, j, k)] = far ? c : f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  }
  const id = new Int32Array(v.length).fill(-1), pos: number[] = [], idx: number[] = [];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let m = 0, sx = 0, sy = 0, sz = 0, cnt = 0;
    for (let c = 0; c < 8; c++) if (v[at(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))] < 0) m |= 1 << c;
    if (m === 0 || m === 255) continue;
    for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) {
      if (c & b) continue; const e = c | b; if (((m >> c) & 1) === ((m >> e) & 1)) continue;
      const va = v[at(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2))], vb = v[at(x + (e & 1), y + ((e >> 1) & 1), z + (e >> 2))], t = va / (va - vb);
      sx += (c & 1) + (b === 1 ? t : 0); sy += ((c >> 1) & 1) + (b === 2 ? t : 0); sz += (c >> 2) + (b === 4 ? t : 0); cnt++;
    }
    id[at(x, y, z)] = pos.length / 3; pos.push(lo[0] + (x + sx / cnt) * h, lo[1] + (y + sy / cnt) * h, lo[2] + (z + sz / cnt) * h);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c); };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const s = v[at(x, y, z)] < 0;
    if (s !== v[at(x + 1, y, z)] < 0) quad(id[at(x, y - 1, z - 1)], id[at(x, y, z - 1)], id[at(x, y - 1, z)], id[at(x, y, z)], !s);
    if (s !== v[at(x, y + 1, z)] < 0) quad(id[at(x - 1, y, z - 1)], id[at(x - 1, y, z)], id[at(x, y, z - 1)], id[at(x, y, z)], !s);
    if (s !== v[at(x, y, z + 1)] < 0) quad(id[at(x - 1, y - 1, z)], id[at(x, y - 1, z)], id[at(x - 1, y, z)], id[at(x, y, z)], !s);
  }
  const P = new Float32Array(pos), N = new Float32Array(P.length), e = h * 0.45;
  for (let i = 0; i < P.length; i += 3) for (let pass = 0; pass < 2; pass++) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    // Four samples at the corners of a tetrahedron give both the slope and the value.
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    let gx = a - b - c + d, gy = c - a - b + d, gz = b - a - c + d;
    const l = Math.hypot(gx, gy, gz) || 1, s = clamp((a + b + c + d) * e / l, -h * 0.5, h * 0.5); gx /= l; gy /= l; gz /= l;
    if (!pass) { P[i] -= gx * s; P[i + 1] -= gy * s; P[i + 2] -= gz * s; } else { N[i] = gx; N[i + 1] = gy; N[i + 2] = gz; }
  }
  return { pos: P, nor: N, idx: new Uint32Array(idx) };
}
type Out = ReturnType<typeof mesh> & { ao: Float32Array; deep?: Float32Array; si?: Uint16Array; sw?: Float32Array };
function shade(m: ReturnType<typeof mesh>, all: Sdf, reach = 1): Out {
  const n = m.pos.length / 3, ao = new Float32Array(n); plain = true;
  for (let i = 0; i < n; i++) {
    let o = 0; const k = i * 3;
    for (const [h, w] of [[0.012, 0.30], [0.035, 0.32], [0.08, 0.28], [0.16, 0.22]]) { const r = h * reach; o += w * clamp(1 - all(m.pos[k] + m.nor[k] * r, m.pos[k + 1] + m.nor[k + 1] * r, m.pos[k + 2] + m.nor[k + 2] * r) / r, 0, 1); }
    ao[i] = clamp(1 - o * 1.15, 0.12, 1);
  }
  plain = false; return { ...m, ao };
}
/** Skin weights from how close each bone's volume is. */
function weigh(m: Out, order: string[], segs: [string, number[], number[], number, number][], soft: number) {
  const n = m.pos.length / 3; m.si = new Uint16Array(n * 4); m.sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w: [number, number][] = [];
    for (const [b, p, q, r, bias] of segs) {
      const f = F[b]; loc(f, m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]);
      w.push([order.indexOf(b), Math.exp(-(Math.max(seg(lx, ly, lz, p, q, r, r), -0.03) + bias) / soft)]);
    }
    w.sort((a, b) => b[1] - a[1]); let s = 0; for (let k = 0; k < 4; k++) s += w[k][1];
    for (let k = 0; k < 4; k++) { m.si[i * 4 + k] = w[k][0]; m.sw[i * 4 + k] = w[k][1] / s; }
  }
  return m;
}
/** The body of the jacket bends over its whole length: hips, waist and chest share it along the height. */
function trunk(m: Out, order: string[]) {
  const I = ['hips', 'waist', 'torso'].map(b => order.indexOf(b)), arms = ['upf', 'foref', 'upb', 'foreb'], n = m.pos.length / 3;
  m.si = new Uint16Array(n * 4); m.sw = new Float32Array(n * 4); m.deep = new Float32Array(n);
  // Iron the hem: the sampling grid leaves small steps along a thin edge.
  const P = m.pos, iron = new Float32Array(n), sum = new Float32Array(n * 3), cnt = new Float32Array(n);
  for (let i = 0; i < n; i++) { brim = 1; jacket(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); iron[i] = smooth(0.030, 0.012, brim); }
  const near: number[] = []; for (let t = 0; t < m.idx.length; t += 3) if (iron[m.idx[t]] || iron[m.idx[t + 1]] || iron[m.idx[t + 2]]) near.push(t);
  for (let pass = 0; pass < 5; pass++) {
    sum.fill(0); cnt.fill(0);
    for (const t of near) for (let k = 0; k < 3; k++) { const a = m.idx[t + k], b = m.idx[t + (k + 1) % 3]; if (!iron[a]) continue; cnt[a]++; for (let c = 0; c < 3; c++) sum[a * 3 + c] += P[b * 3 + c]; }
    const f = 0.5;
    for (let i = 0; i < n; i++) if (iron[i] && cnt[i]) for (let c = 0; c < 3; c++) P[i * 3 + c] += (sum[i * 3 + c] / cnt[i] - P[i * 3 + c]) * f * iron[i];
  }
  sum.fill(0);                                                                                 // and light it by its new shape
  for (const t of near) { const [a, b, c] = [m.idx[t] * 3, m.idx[t + 1] * 3, m.idx[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; for (const q of [a, b, c]) { sum[q] += uy * vz - uz * vy; sum[q + 1] += uz * vx - ux * vz; sum[q + 2] += ux * vy - uy * vx; } }
  for (let i = 0; i < n; i++) if (iron[i]) { const k = i * 3, l = Math.hypot(sum[k], sum[k + 1], sum[k + 2]) || 1, w = iron[i]; let x = lerp(m.nor[k], sum[k] / l, w), y = lerp(m.nor[k + 1], sum[k + 1] / l, w), z = lerp(m.nor[k + 2], sum[k + 2] / l, w); const h = Math.hypot(x, y, z) || 1; m.nor[k] = x / h; m.nor[k + 1] = y / h; m.nor[k + 2] = z / h; }
  for (let i = 0; i < n; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2]; jacket(x, y, z); m.deep[i] = Math.max(deep, 0);
    loc(F.torso, x, y, z); const near = (r: number) => Math.exp(-Math.max(r, -0.03) / 0.026), trunkAt = seg(lx, ly, lz, [0, -0.10, 0], [0, 0.42, 0], .155, .155), body = near(trunkAt), ty = ly;
    let best = '', w = 0, w2 = 0, next = '';
    for (const a of arms) {
      loc(F[a], x, y, z); const upper = a.startsWith('up'), len = upper ? LEN.UPPER : LEN.FORE, r = upper ? .078 : .068, far = seg(lx, ly, lz, [0, upper ? .02 : 0, 0], [0, len, 0], r, r);
      // Only the shoulder is shared with the body. The rest of a sleeve just hangs close by and must not tug at the waist.
      const v = near(far) * Math.max(upper ? smooth(0.55, 0.25, ly / len) : 0, smooth(-0.01, 0.03, trunkAt - far));
      if (v > w) { next = best; w2 = w; best = a; w = v; } else if (v > w2) { next = a; w2 = v; }
    }
    loc(F.hips, x, y, z); const t = clamp(((ly + ty) / 2 + 0.07) / 0.32, 0, 1), s = t * t * (3 - 2 * t), b = [(1 - s) ** 2, 2 * s * (1 - s), s * s];
    // Four bones at most: high up the hips drop out, low down the second arm bone does.
    const all: [number, number][] = [[I[0], b[0] * body], [I[1], b[1] * body], [I[2], b[2] * body], [Math.max(order.indexOf(best), 0), w], [Math.max(order.indexOf(next), 0), w2]]; all.sort((p, q) => q[1] - p[1]);
    let sum = 0; for (let k = 0; k < 4; k++) sum += all[k][1]; for (let k = 0; k < 4; k++) { m.si[i * 4 + k] = all[k][0]; m.sw[i * 4 + k] = all[k][1] / sum; }
  }
  return m;
}
function box(names: string[], pad: number) {
  const lo = [9, 9, 9], hi = [-9, -9, -9], L: Record<string, number> = { up: LEN.UPPER, fore: LEN.FORE, thigh: LEN.THIGH, shin: LEN.SHIN, torso: 0.55, hips: 0 };
  for (const n of names) { const f = F[n], l = L[n] ?? L[n.slice(0, -1)]; for (let i = 0; i < 3; i++) for (const e of [0, l]) { const p = f.o[i] + f.r[3 + i] * e; lo[i] = Math.min(lo[i], p - pad); hi[i] = Math.max(hi[i], p + pad); } }
  return [lo, hi];
}

self.onmessage = (e: MessageEvent<SculptJob>) => {
  const j = e.data; F = j.frames; LEN = j.len; const out: Record<string, Out> = {}, q = j.fine;
  if (j.part === 'jacket') {
    const [lo, hi] = box(['torso', 'upf', 'foref', 'upb', 'foreb', 'hips'], 0.25);
    const jk = shade(mesh(jacket, lo, hi, 0.0100 * q), jacket); for (let i = 0; i < jk.ao.length; i++) jk.ao[i] = 0.42 + 0.58 * smooth(0.1, 0.95, jk.ao[i]);   // cloth moves, so keep the baked shade light
    out.jacket = trunk(jk, j.order);
  } else if (j.part === 'pants') {
    const [lo, hi] = box(['hips', 'thighf', 'shinf', 'thighb', 'shinb'], 0.21);
    out.pants = weigh(shade(mesh(pants, lo, hi, 0.0115 * q), pants), j.order, [
      ['hips', [0, 0.0, -0.05], [0, 0.0, 0.05], .14, 0], ['thighf', [0, .04, 0], [0, LEN.THIGH, 0], .105, 0], ['shinf', [0, 0, 0], [0, LEN.SHIN, 0], .10, 0],
      ['thighb', [0, .04, 0], [0, LEN.THIGH, 0], .105, 0], ['shinb', [0, 0, 0], [0, LEN.SHIN, 0], .10, 0]], 0.022);
  } else if (j.part === 'head') {
    const all: Sdf = (x, y, z) => Math.min(face(x, y, z), helmet(x, y, z), frameS(x, y, z));
    out.face = shade(mesh(face, [-.12, -.18, -.15], [.12, .20, .13], 0.006 * q), all, 0.6);
    out.helmet = shade(mesh(helmet, [-.15, -.05, -.17], [.15, .25, .19], 0.0068 * q), all, 0.6);
    out.frame = shade(mesh(frameS, [-.12, .0, -.17], [.12, .15, .0], 0.0050 * q), all, 0.5);
    out.lens = shade(mesh(lens, [-.12, .0, -.17], [.12, .15, .0], 0.0050 * q), lens, 0.5);
  } else if (j.part === 'glove') out.glove = shade(mesh(glove, [-.09, -.08, -.11], [.07, .20, .08], 0.0044 * q), glove, 0.5);
  else out.boot = shade(mesh(boot, [-.17, -.02, -.10], [.21, .33, .10], 0.0080 * q), boot, 0.8);
  const t: Transferable[] = []; for (const m of Object.values(out)) for (const a of Object.values(m)) t.push((a as Float32Array).buffer);
  (self as unknown as Worker).postMessage(out, t);
};
