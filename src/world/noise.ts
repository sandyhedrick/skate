// Small seeded gradient noise. Same result on the main thread and in every worker.
const P = new Uint8Array(512);
const GX = new Float64Array(256), GY = new Float64Array(256);
{
  let s = 90210;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = rnd() * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
}
/** Gradient noise, roughly -0.7..0.7, smooth to the second derivative. `per` makes it tile. */
export function noise(x: number, y: number, per = 256): number {
  const fx = Math.floor(x), fy = Math.floor(y);
  const dx = x - fx, dy = y - fy;
  const x0 = ((fx % per) + per) % per & 255, x1 = (((fx + 1) % per) + per) % per & 255;
  const y0 = ((fy % per) + per) % per & 255, y1 = (((fy + 1) % per) + per) % per & 255;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  const a = P[P[x0] + y0], b = P[P[x1] + y0], c = P[P[x0] + y1], d = P[P[x1] + y1];
  const n0 = GX[a] * dx + GY[a] * dy, n1 = GX[b] * (dx - 1) + GY[b] * dy;
  const n2 = GX[c] * dx + GY[c] * (dy - 1), n3 = GX[d] * (dx - 1) + GY[d] * (dy - 1);
  const t = n0 + (n1 - n0) * u;
  return t + (n2 + (n3 - n2) * u - t) * v;
}
/** Ridged fractal: sharp crests, broad valleys. 0..~1 */
export function ridged(x: number, y: number, oct: number): number {
  let sum = 0, amp = 0.5, prev = 1;
  for (let i = 0; i < oct; i++) {
    let n = 1 - (Math.sqrt(noise(x, y) ** 2 + 0.0035) - 0.03) * 1.9;
    n = n > 0 ? n * n : 0;
    sum += n * amp * prev;
    prev = n; amp *= 0.5;
    const t = x * 1.62 - y * 1.21; y = x * 1.21 + y * 1.62 + 17.3; x = t;
  }
  return sum;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
