import * as THREE from 'three';
import type { Job } from './build.worker';
import { RUN, SUN } from './mountain';
import { SHADE } from './props';
import { buildScenery } from './scenery';
import { makeSky } from './sky';
import { detailTex, makeSnow, shadeUniforms } from './snowMaterial';

type JobIn = Job extends infer J ? (J extends { id: number } ? Omit<J, 'id' | 'sun'> : never) : never;
interface Mesh { pos: Float32Array; nor: Float32Array; dat: Float32Array; idx: Uint32Array }

/** Shares jobs out over background workers and collects the answers in order. */
async function run(jobs: JobIn[], progress: (f: number) => void = () => {}, each: (i: number, r: any) => void = () => {}) {
  const count = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
  const workers = Array.from({ length: count }, () => new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' }));
  const results: any[] = new Array(jobs.length);
  let next = 0, done = 0;
  await Promise.all(workers.map(w => new Promise<void>((ok, bad) => {
    const feed = () => { if (next < jobs.length) { w.postMessage({ ...jobs[next], id: next, sun: SUN }); next++; } else { w.terminate(); ok(); } };
    w.onmessage = e => { results[e.data.id] = e.data; each(e.data.id, e.data); progress(++done / jobs.length); feed(); };
    w.onerror = e => bad(new Error(e.message || 'Worker failed'));
    feed();
  })));
  return results;
}

/** `small` = lighter build for phones. */
export async function buildWorld(scene: THREE.Scene, progress: (f: number) => void, maxTex = 8192, small = false, warm: (o: THREE.Object3D) => Promise<unknown> = async () => {}) {
  const jobs: JobIn[] = [{ kind: 'detail', size: 512 }], later: JobIn[] = [];
  const CH = 100, STEP = 1, PARTS = 8;
  for (let i = 0; i < PARTS; i++) jobs.push({ kind: 'far', part: i, parts: PARTS, n: small ? 217 : 361, size: 22000, cx: -600, cz: -3700 });
  const res = [small ? 1 : SHADE.res, 1, 1.6, 2].find(r => SHADE.len / r <= maxTex) ?? 2, rows = Math.round(SHADE.len / res), cols = Math.round(SHADE.w / res), CUT = 10;
  for (let i = 0; i < CUT; i++) (i < 3 ? jobs : later).push({ kind: 'shade', r0: Math.floor((rows * i) / CUT), r1: Math.floor((rows * (i + 1)) / CUT), res });
  // Twice as fine along the run where there are sharp edges: cornice, cliffs and jumps.
  for (let d = -240; d < RUN + 480; d += CH) (d < 1500 ? jobs : later).push({ kind: 'run', d0: d, len: CH, step: STEP, stepZ: (d > 240 && d < 800) || (d > 2100 && d < 3100) || (d > 3200 && d < 4500) || (d > 5380 && d < 5560) ? STEP / 2 : STEP });

  const results = await run(jobs, progress);
  const detail = new THREE.DataTexture(results[0].tex, 512, 512, THREE.RGBAFormat);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.generateMipmaps = true; detail.minFilter = THREE.LinearMipmapLinearFilter; detail.magFilter = THREE.LinearFilter;
  detail.anisotropy = 8; detail.needsUpdate = true; detailTex.value = detail;
  const map = new Uint8Array(rows * cols * 2); for (let i = 0; i < map.length; i += 2) map[i] = 255;
  jobs.forEach((j, i) => { if (j.kind === 'shade') map.set(results[i].shade, j.r0 * cols * 2); });
  const shadeTex = new THREE.DataTexture(map, cols, rows, THREE.RGFormat); shadeTex.minFilter = shadeTex.magFilter = THREE.LinearFilter; shadeTex.unpackAlignment = 1; shadeTex.needsUpdate = true;
  shadeUniforms.uShade.value = shadeTex; shadeUniforms.uShadeBox.value.set(SHADE.x0, SHADE.d0, 1 / SHADE.w, 1 / SHADE.len);
  /** Baked shade at a point, 0..1, for the rider and everything else that moves through it. */
  const shade = (x: number, z: number) => {
    const fx = (x - SHADE.x0) / res - 0.5, fy = (-z - SHADE.d0) / res - 0.5, ix = Math.floor(fx), iy = Math.floor(fy); if (ix < 0 || iy < 0 || ix >= cols - 1 || iy >= rows - 1) return 1;
    const a = fx - ix, b = fy - iy, i = (iy * cols + ix) * 2, w = cols * 2; return ((map[i] * (1 - a) + map[i + 2] * a) * (1 - b) + (map[i + w] * (1 - a) + map[i + w + 2] * a) * b) / 255;
  };
  const nearMat = makeSnow(detail, true), farMat = makeSnow(detail, false);
  const chunks: { d: number; mesh: THREE.Mesh; full: THREE.BufferAttribute; thin: THREE.BufferAttribute[] }[] = [];
  const thin = new Map<number, THREE.BufferAttribute[]>();
  const lit: { job: JobIn; dat: THREE.BufferAttribute }[] = [];
  const place = (j: JobIn, r: Mesh) => {
    if (j.kind === 'detail' || j.kind === 'shade') return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(r.nor, 3));
    g.setAttribute('aData', new THREE.BufferAttribute(r.dat, 4));
    g.setIndex(new THREE.BufferAttribute(r.idx, 1));
    const m = new THREE.Mesh(g, j.kind === 'run' ? nearMat : farMat);
    m.receiveShadow = j.kind === 'run'; m.matrixAutoUpdate = false;
    lit.push({ job: j, dat: g.attributes.aData as THREE.BufferAttribute });
    if (j.kind === 'far') m.renderOrder = 5;
    scene.add(m);
    if (j.kind === 'run') {
      const nz = CH / j.stepZ + 1, nx = r.pos.length / 3 / nz, f = STEP / j.stepZ;
      if (!thin.has(nz)) thin.set(nz, [2, 5].map(s => new THREE.BufferAttribute(thinned(nx, nz, s, s * f), 1)));
      chunks.push({ d: j.d0 + CH / 2, mesh: m, full: g.index as THREE.BufferAttribute, thin: thin.get(nz)! });
    }
  };
  jobs.forEach((j, i) => place(j, results[i] as Mesh));
  scene.add(makeSky()); const { lod, poles, relight: resun, rest } = buildScenery(scene, shade, small);
  // The lower mountain is far out of sight at the start, so it is finished while the menu is already open.
  const ready = new Promise<void>((ok, bad) => setTimeout(() => run(later, undefined, (i, r) => { const j = later[i]; if (j.kind === 'shade') map.set(r.shade, j.r0 * cols * 2); else place(j, r); }).then(async () => { shadeTex.needsUpdate = true; await rest(warm); }).then(ok, bad), 0));
  const breathe = () => new Promise<void>(r => setTimeout(r, 0)); let turn = 0;
  /** Works out every shadow again after the sun has moved. The old light stays until the new one is ready. */
  async function relight() {
    const mine = ++turn; await ready; if (mine !== turn) return; const shades = [...jobs, ...later].filter(j => j.kind === 'shade'), out = await run([...shades, ...lit.map(l => ({ ...l.job, only: true }) as JobIn)]); if (mine !== turn) return;
    shades.forEach((j, i) => { if (j.kind === 'shade') map.set(out[i].shade, j.r0 * cols * 2); }); shadeTex.needsUpdate = true;
    for (let i = 0; i < lit.length; i++) { const w = out[shades.length + i].w as Float32Array, a = lit[i].dat.array as Float32Array; for (let k = 0; k < w.length; k++) a[k * 4 + 3] = w[k]; lit[i].dat.needsUpdate = true; if (i % 6 === 5) { await breathe(); if (mine !== turn) return; } }
    for (const f of resun) { f(); await breathe(); if (mine !== turn) return; }
  }
  /** Snow far from the rider uses far fewer triangles. */
  return { ready, shade, poles, relight, detailAt(d: number, lite: boolean) {
    lod(d, lite ? 55 : 100); const near = lite ? 80 : 150, mid = lite ? 280 : 480;
    for (const c of chunks) {
      const away = Math.abs(c.d - d), want = away > mid ? c.thin[1] : away > near ? c.thin[0] : c.full;
      if (c.mesh.geometry.index !== want) c.mesh.geometry.setIndex(want);
    }
  } };
}
function thinned(nx: number, nz: number, s: number, sz: number) {
  const out: number[] = [];
  for (let z = 0; z < nz - 1; z += sz) for (let x = 0; x < nx - 1; x += s) {
    const x1 = Math.min(x + s, nx - 1), z1 = Math.min(z + sz, nz - 1), a = z * nx + x, b = z * nx + x1, c = z1 * nx + x, d = z1 * nx + x1; out.push(a, b, c, b, d, c);
  }
  return new Uint32Array(out);
}

