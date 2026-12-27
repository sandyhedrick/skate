/// <reference lib="webworker" />
import { centre, height, normalAt, RUN, setSun, sunAt, surface, type Surf } from './mountain';
import { lerp, noise } from './noise';
import { paintShade } from './props';

export type Job = { sun: [number, number, number]; only?: boolean } & (
  | { kind: 'run'; id: number; d0: number; len: number; step: number; stepZ: number }
  | { kind: 'shade'; id: number; r0: number; r1: number; res: number }
  | { kind: 'far'; id: number; part: number; parts: number; n: number; size: number; cx: number; cz: number }
  | { kind: 'detail'; id: number; size: number });

/** Columns across the run: 1 m apart where you ride, wider towards the edges. */
function columns(step: number): number[] {
  const right = [0];
  let u = 0, w = step;
  while (u < 250) { if (u >= 70) w = Math.min(w * 1.16, 14); u += w; right.push(u); }
  return [...right.slice(1).reverse().map(v => -v), ...right];
}
const post = (m: object, t: Transferable[]) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = (e: MessageEvent<Job>) => {
  const j = e.data; setSun(...j.sun);
  if (j.kind === 'detail') return detail(j.id, j.size);
  if (j.kind === 'shade') { const shade = paintShade(j.r0, j.r1, j.res); return post({ id: j.id, shade }, [shade.buffer]); }

  let xs: number[] = [], nx: number, nz: number, zAt: (i: number) => number, xAt: (i: number, z: number) => number;
  if (j.kind === 'run') {
    xs = columns(j.step); nx = xs.length; nz = Math.round(j.len / j.stepZ) + 1;
    zAt = i => -(j.d0 + i * j.stepZ); xAt = (i, z) => centre(-z) + xs[i];
  } else {
    const g = j.size / (j.n - 1), per = (j.n - 1) / j.parts;
    nx = j.n; nz = per + 1;
    zAt = i => j.cz - j.size / 2 + (j.part * per + i) * g; xAt = i => j.cx - j.size / 2 + i * g;
  }
  const n = nx * nz, run = j.kind === 'run';
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), dat = new Float32Array(n * 4);
  const s: Surf = { groom: 0, ice: 0, across: 0, rock: 0 }, nn = { x: 0, y: 1, z: 0 };
  const sk = run ? 4 : 2;
  for (let iz = 0; iz < (j.only ? 0 : nz); iz++) {
    const z = zAt(iz);
    for (let ix = 0; ix < nx; ix++) {
      const i = iz * nx + ix, x = xAt(ix, z);
      let y = height(x, z);
      normalAt(x, z, nn, run ? 0.4 : 14);
      if (run) {
        surface(x, z, s);
        dat[i * 4] = s.groom; dat[i * 4 + 1] = s.ice > 0 ? s.ice : -s.rock; dat[i * 4 + 2] = s.across;
        if (ix === 0 || ix === nx - 1) y -= 30;      // tuck the outer edge into the far terrain
      } else {
        const d = -z, au = Math.abs(x - centre(d));
        // Hide the coarse mesh under the detailed run.
        if (au < 238 && d > -238 && d < RUN + 478) y -= 45;
      }
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      nor[i * 3] = nn.x; nor[i * 3 + 1] = nn.y; nor[i * 3 + 2] = nn.z;
    }
  }
  // Sun visibility on a coarser grid, then filled in.
  for (let iz = 0; iz < nz; iz += sk) for (let ix = 0; ix < nx; ix += sk) {
    const z = zAt(iz), x = xAt(ix, z);
    dat[(iz * nx + ix) * 4 + 3] = sunAt(x, height(x, z) + 0.3, z, run ? 22 : 18);
  }
  const at = (a: number, b: number) => dat[(Math.min(b, Math.floor((nz - 1) / sk) * sk) * nx + Math.min(a, Math.floor((nx - 1) / sk) * sk)) * 4 + 3];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    if (iz % sk === 0 && ix % sk === 0) continue;
    const a = ix - ix % sk, b = iz - iz % sk, fx = (ix % sk) / sk, fz = (iz % sk) / sk;
    dat[(iz * nx + ix) * 4 + 3] = lerp(lerp(at(a, b), at(a + sk, b), fx), lerp(at(a, b + sk), at(a + sk, b + sk), fx), fz);
  }
  if (j.only) { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = dat[i * 4 + 3]; return post({ id: j.id, w }, [w.buffer]); }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let k = 0;
  // Run rows go towards -Z, far rows towards +Z, so the winding differs.
  for (let iz = 0; iz < nz - 1; iz++) for (let ix = 0; ix < nx - 1; ix++) {
    const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1;
    if (run) { idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c; }
    else { idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d; }
  }
  post({ id: j.id, pos, nor, dat, idx }, [pos.buffer, nor.buffer, dat.buffer, idx.buffer]);
};

/** Tiling snow detail: RG = slope, B = height, A = soft large noise. */
function detail(id: number, size: number) {
  const h = new Float32Array(size * size), out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0, a = 0.5;
    for (let f = 6; f <= 192; f *= 2) { v += a * noise((x / size) * f, (y / size) * f, f); a *= 0.56; }
    h[y * size + x] = v;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, l = h[y * size + ((x + size - 1) % size)], r = h[y * size + ((x + 1) % size)];
    const u = h[((y + size - 1) % size) * size + x], d = h[((y + 1) % size) * size + x];
    out[i * 4] = Math.max(0, Math.min(255, 128 + (r - l) * 620));
    out[i * 4 + 1] = Math.max(0, Math.min(255, 128 + (d - u) * 620));
    out[i * 4 + 2] = Math.max(0, Math.min(255, 128 + h[i] * 200));
    out[i * 4 + 3] = Math.max(0, Math.min(255, 128 + 190 * noise((x / size) * 4 + 0.5, (y / size) * 4 + 0.5, 4)));
  }
  post({ id, tex: out }, [out.buffer]);
}
