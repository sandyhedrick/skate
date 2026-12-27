// Everything that stands on the slope: pines, rocks, rails, chalets, marker poles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { centre, CRACKS, FINISH, kickers, groomCentre, groomHalf, height, rails, RUN, sunAt } from './mountain';
import { clamp, lerp, noise } from './noise';
import { houses, LAMP_H, lampAt, lamps, rocks, trees, type Tree } from './props';
import { dress, propMaterial } from './propMaterial';
import { worldUniforms } from './sky';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function rng(s: number) { return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

/** Snow lying on anything that faces up. */
const SNOWCAP = (from: string, to: string) => `{ float n1 = texture2D(uDetail, vW.xz * .43).b * .6 + texture2D(uDetail, vW.xy * 1.1).b * .4; float cap = smoothstep(${from}, ${to}, wn.y + (n1 - .5) * .7); col = mix(col, vec3(.88,.905,.94), cap); rough = mix(rough, .8, cap); }`;

// ---- light on objects ----------------------------------------------------
const again: (() => void)[] = [];
/** Per-object sun and lamp light. Remembers how it was worked out, so it can be redone when the sun moves. */
function lightUp(g: THREE.BufferGeometry, n: number, each: boolean, sun: (i: number) => number, lamp: (i: number) => number) {
  const A = each ? THREE.InstancedBufferAttribute : THREE.BufferAttribute, s = new A(new Float32Array(n), 1), l = new A(new Float32Array(n), 1), fill = () => { for (let i = 0; i < n; i++) s.array[i] = sun(i); s.needsUpdate = true; };
  for (let i = 0; i < n; i++) l.array[i] = Math.min(1.3, lamp(i)); fill(); again.push(fill); g.setAttribute('aSun', s); g.setAttribute('aLamp', l); return g;
}

// ---- pines ---------------------------------------------------------------
/** Unit tree, 1 m tall. Branches are little folded roofs with cut-out needles, snow above and dark below. */
function pine(seed: number) {
  const R = rng(seed), pos: number[] = [], nor: number[] = [], c: number[] = [], idx: number[] = [];
  const v = (p: THREE.Vector3, n: THREE.Vector3, k: [number, number, number, number]) => { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); c.push(...k); return pos.length / 3 - 1; };
  const sides = 6;
  for (let j = 0; j <= 1; j++) for (let i = 0; i <= sides; i++) { const a = (i / sides) * 6.2832, r = j ? 0.002 : 0.0155; v(V(Math.cos(a) * r, j * 0.97 - 0.03, Math.sin(a) * r), V(Math.cos(a), 0, Math.sin(a)), [0, 0, 0, 0]); }
  for (let i = 0; i < sides; i++) idx.push(i, i + sides + 1, i + 1, i + 1, i + sides + 1, i + sides + 2);
  const rows = 25; let turn = R() * 6;
  for (let k = 0; k < rows; k++) {
    const t = k / (rows - 1), y = lerp(0.155, 0.985, t ** 0.88), reach = 0.185 * (1 - t) ** 0.9 + 0.028, n = Math.round(lerp(8, 3, t)); turn += 0.7;
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + (R() - 0.5) * 0.5) / n) * 6.2832, L = reach * (0.78 + 0.42 * R()), droop = lerp(0.62, -0.25, t ** 1.3) + (R() - 0.5) * 0.18, wide = L * (0.30 + 0.08 * R()), out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), y0 = y + (R() - 0.5) * 0.02;
      const at = (s: number) => out.clone().multiplyScalar(0.004 + L * s).setY(y0 - droop * L * s * (0.45 + 0.75 * s) + 0.10 * L * s ** 4);
      const id: number[][] = [];
      for (let q = 0; q <= 2; q++) {
        const s = q / 2, p = at(s), w = wide * (q === 0 ? 0.45 : 1), fall = w * 0.62;
        const row: number[] = [];
        for (const e of [-1, 0, 1]) row.push(v(p.clone().addScaledVector(side, e * w).add(V(0, e ? -fall : 0, 0)), V(0, 1, 0).addScaledVector(side, e * 0.75).addScaledVector(out, 0.55).normalize(), [s, e, 1, 0.42 + 0.58 * s]));
        id.push(row);
      }
      for (let q = 0; q < 2; q++) for (let e = 0; e < 2; e++) { const A = id[q][e], B = id[q][e + 1], C = id[q + 1][e], D = id[q + 1][e + 1]; idx.push(A, B, C, B, D, C); }
    }
  }
  return make(pos, nor, c, idx);
}
/** The same tree from far away: ragged stacked skirts. */
function farPine(seed: number, tiers = 5, S = 8) {
  const R = rng(seed), pos: number[] = [], nor: number[] = [], c: number[] = [], idx: number[] = [];
  for (let k = 0; k < tiers; k++) {
    const t = k / tiers, y1 = lerp(0.30, 1.0, (k + 1) / tiers) , y0 = lerp(0.09, 0.80, t), r = 0.185 * (1 - t) ** 0.85 + 0.02, o = R() * 6, b = pos.length / 3;
    pos.push(0, y1, 0); nor.push(0, 1, 0); c.push(0, 0, 1, 0.75);
    for (let i = 0; i <= S; i++) { const a = o + (i / S) * 6.2832, e = i % 2 ? 0.62 : 1, q = r * e * (i === S ? 1 : 0.9 + 0.2 * R()); pos.push(Math.cos(a) * q, y0 + (i % 2 ? 0.035 : 0), Math.sin(a) * q); const n = V(Math.cos(a), 0.62, Math.sin(a)).normalize(); nor.push(n.x, n.y, n.z); c.push(1, i % 2 ? 1 : 0, 1, i % 2 ? 0.45 : 0.9); }
    for (let i = 0; i < S; i++) idx.push(b, b + 2 + i, b + 1 + i);
  }
  return make(pos, nor, c, idx);
}
function make(pos: number[], nor: number[], c: number[], idx: number[]) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(c, 4)); g.setIndex(idx); return g;
}
/** Branch picture, drawn here at start-up: red = needles, green = snow load, blue = spare. */
function branchTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d')!, R = rng(77);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.lineCap = 'round';
  // x = along the branch, y = across it. Twigs sweep towards the tip, each with rows of needles.
  const needle = (x: number, y: number, a: number, l: number, w: number, s: string) => { g.strokeStyle = s; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); };
  const twig = (x: number, y: number, a: number, l: number) => { for (let s = 0; s < l; s += 3.4) { const px = x + Math.cos(a) * s, py = y + Math.sin(a) * s, n = 15 * (1 - (s / l) * 0.45); for (const e of [-1, 1]) needle(px, py, a + e * (0.62 + R() * 0.35), n * (0.7 + 0.6 * R()), 1.7, `rgb(255,${40 + R() * 50 | 0},0)`); } needle(x, y, a, l, 4, 'rgb(255,120,0)'); };
  for (let x = 2; x < 236; x += 17) { const room = 116 * Math.min(1, (0.35 + x / 120)) * (1 - (x / 262) ** 3); for (const e of [-1, 1]) twig(x, 128, e * (0.95 - x / 700 + R() * 0.15), room * (0.8 + 0.25 * R())); }
  twig(0, 128, 0, 240);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 105; i++) { const x = R() * 225, y = 128 + (R() - 0.5) * 185 * Math.min(1, 0.4 + x / 150), r = 6 + R() * 12, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(0,255,0,.75)'); q.addColorStop(1, 'rgba(0,255,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
const TREE_TONE = `float hue = fract(vW.x * .013 + vW.z * .017); vec3 green = mix(vec3(.034,.078,.060), vec3(.060,.095,.045), hue);`;

function forest(scene: THREE.Object3D, shade: (x: number, z: number) => number, small: boolean) {
  const list = trees().filter(t => !small || Math.abs(t.x - centre(-t.z)) < 100 || t.seed < 0.5), CH = 60, groups = new Map<number, Tree[]>();
  for (const t of list) { const k = Math.floor(-t.z / CH); (groups.get(k) ?? groups.set(k, []).get(k)!).push(t); }
  const sway = `float bend = position.y * position.y * sin(uTime * 1.3 + instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2) * .004; transformed.x += bend; if (aC.z > .5) transformed.y += sin(uTime * 3.1 + aC.y * 2.0 + position.x * 40.0 + instanceMatrix[3].x) * .0012 * aC.x;`;
  const nearMat = propMaterial('pine', `${TREE_TONE}
      if (vC.z < .5) { col = vec3(.085,.060,.045); gAo = .5; }
      else {
        // Branches between the camera and the rider melt away.
        vec3 see = uFocus - cameraPosition; float h = clamp(dot(vW - cameraPosition, see) / dot(see, see), 0.0, .96); if (distance(vW, cameraPosition + see * h) < mix(1.25, .75, h) + (texture2D(uDetail, vW.xy * 1.9 + vW.z).b - .5) * .9) discard;
        vec4 b = texture2D(uBranch, vec2(vC.x * .97 + .015, vC.y * .49 + .5)); float far = clamp(distance(vW, cameraPosition) / 60.0, 0.0, 1.0);
        if (b.r < mix(.42, .26, far)) discard;
        float top = gl_FrontFacing ? 1.0 : 0.0, load = smoothstep(.44, .70, b.g * .62 + texture2D(uDetail, vW.xz * .45).b * .40 + texture2D(uDetail, vW.xz * 2.1).b * .16);
        col = green * (.75 + b.g * .5); col = mix(col, vec3(.84,.87,.92), load * top * .92); gAo = vC.w * mix(.6, 1.0, top); rough = .9;
        if (top < .5) gSun *= .35;
      }
      gSun *= mix(.45, 1.0, smoothstep(.05, .55, vL.y));`, { vertex: sway, head: 'uniform sampler2D uBranch; uniform vec3 uFocus;', uniforms: { uBranch: { value: branchTexture() } }, double: true, through: 1.2 });
  const farMat = propMaterial('pinefar', `${TREE_TONE} float n = texture2D(uDetail, vW.xy * .31 + vW.z * .13).b * .55 + texture2D(uDetail, vW.zy * .9).b * .45;
      col = mix(green, vec3(.80,.84,.90), smoothstep(.46, .74, n + (vC.y * .13) + .07 * wn.y) * .85); gAo = vC.w; rough = .95; gSun *= mix(.4, 1.0, smoothstep(.05, .5, vL.y));`, { double: true, through: .5 });
  const near = [pine(3), pine(11), pine(29)], far = [farPine(5), farPine(17)], simple = [farPine(5, 4, 6), farPine(17, 4, 6)];
  const cells: { d: number; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[]; side: THREE.InstancedMesh[] }[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const cellAt = (k: number, ts: Tree[]) => {
    const cell = { d: (k + 0.5) * CH, near: [] as THREE.InstancedMesh[], far: [] as THREE.InstancedMesh[], side: [] as THREE.InstancedMesh[] };
    const spots = ts.map(t => { const y = height(t.x, t.z); return { t, y }; }), sunOf = (s: { t: Tree; y: number }) => sunAt(s.t.x, s.y + s.t.h * 0.6, s.t.z, 14) * lerp(0.55, 1, shade(s.t.x, s.t.z));
    // Trees far out to the side are never close enough to need the detailed version.
    const add = (geos: THREE.BufferGeometry[], mat: THREE.Material, pick: typeof spots, to: THREE.InstancedMesh[]) => geos.forEach((g0, gi) => {
      const mine = pick.filter(s => Math.floor(s.t.seed * geos.length) === gi); if (!mine.length) return;
      const g = new THREE.BufferGeometry(); g.index = g0.index; for (const a of ['position', 'normal', 'aC']) g.setAttribute(a, g0.attributes[a]);
      lightUp(g, mine.length, true, i => sunOf(mine[i]), i => lampAt(mine[i].t.x, mine[i].t.z));
      const o = new THREE.InstancedMesh(g, mat, mine.length);
      mine.forEach(({ t, y }, i) => { const w = t.r / 0.185; q.setFromEuler(e.set((t.seed - 0.5) * 0.06, t.seed * 60, ((t.seed * 7) % 1 - 0.5) * 0.06)); m.compose(V(t.x, y - 0.15, t.z), q, V(w, t.h, w)); o.setMatrixAt(i, m); });
      o.computeBoundingSphere(); o.boundingSphere!.radius += 1; o.matrixAutoUpdate = false; scene.add(o); to.push(o);
    });
    const inner = spots.filter(s => Math.abs(s.t.x - centre(-s.t.z)) < 95), outer = spots.filter(s => Math.abs(s.t.x - centre(-s.t.z)) >= 95);
    add(near, nearMat, inner, cell.near); add(far, farMat, inner, cell.far); add(simple, farMat, outer, cell.side);
    cells.push(cell);
  };
  const rest: (() => void)[] = []; for (const [k, ts] of groups) if (k * CH < FIRST) cellAt(k, ts); else rest.push(() => cellAt(k, ts));
  return { rest, lod: (d: number, reach: number) => { for (const c of cells) { const e = c.d - d, close = e > -40 && e < reach, seen = e > -400 && e < 2800; for (const o of c.near) o.visible = close; for (const o of c.far) o.visible = !close && seen; for (const o of c.side) o.visible = seen; } } };
}

// ---- rocks ---------------------------------------------------------------
function boulder(seed: number, fine = 3) {
  const g = mergeless(new THREE.IcosahedronGeometry(1, fine)), p = g.attributes.position as THREE.BufferAttribute, v = V(0, 0, 0), R = rng(seed);
  // Cut flat faces off a ball, like frost-split stone, then roughen it.
  const cuts = Array.from({ length: 11 }, () => ({ n: V(R() * 2 - 1, R() * 1.6 - 0.6, R() * 2 - 1).normalize(), d: 0.62 + 0.28 * R() }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); for (const c of cuts) { const o = v.dot(c.n) - c.d; if (o > 0) v.addScaledVector(c.n, -o * 0.96); }
    v.multiplyScalar(1 + 0.10 * noise(v.x * 3 + seed, v.y * 3 + v.z * 2) + 0.05 * noise(v.x * 9 + v.z * 4, v.y * 9 + seed)); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return dress(g);
}
function mergeless(g: THREE.BufferGeometry) { // share corners so the shading is continuous
  const p = g.attributes.position, key = new Map<string, number>(), pos: number[] = [], idx: number[] = [];
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(4)).join(); let j = key.get(k); if (j === undefined) { j = pos.length / 3; key.set(k, j); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } idx.push(j); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setIndex(idx); return o;
}
export const ROCK_PAINT = `float s1 = texture2D(uDetail, vW.zy * .35).b, s2 = texture2D(uDetail, vW.xy * 1.3).b, s3 = texture2D(uDetail, vec2(vW.x + vW.z, vW.y * 4.0) * .22).b;
  col = mix(vec3(.105,.095,.095), vec3(.235,.205,.185), smoothstep(.3, .75, s1 * .5 + s3 * .5)); col *= .55 + s2 * .9; rough = .92;
  wn = normalize(wn + (vec3(s2, s1, s3) - .5) * .9); gAo = smoothstep(-.35, .5, vL.y) * .6 + .4;`;
function stones(scene: THREE.Object3D, shade: (x: number, z: number) => number) {
  const list = rocks(), mat = propMaterial('rock', ROCK_PAINT + SNOWCAP('.52', '.74')), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  // In blocks: full detail close by, a simple version further off, nothing out of sight.
  const BL = 160, blocks = new Map<number, typeof list>(), kinds = [5, 23, 41], fine = kinds.map(k => boulder(k)), plain = kinds.map(k => boulder(k, 1)), made: { d: number; near: THREE.InstancedMesh[]; far: THREE.InstancedMesh[] }[] = [], rest: (() => void)[] = [];
  for (const r of list) { const b = Math.floor(-r.z / BL); (blocks.get(b) ?? blocks.set(b, []).get(b)!).push(r); }
  const block = (b: number, all: typeof list) => {
    const o = { d: (b + 0.5) * BL, near: [] as THREE.InstancedMesh[], far: [] as THREE.InstancedMesh[] };
    for (let k = 0; k < 3; k++) {
      const mine = all.filter((_, i) => i % 3 === k); if (!mine.length) continue;
      const ys = mine.map(r => height(r.x, r.z)), sun = (i: number) => { const r = mine[i]; return sunAt(r.x, ys[i] + r.s, r.z, 14) * lerp(0.35, 1, shade(r.x, r.z)); };
      for (const [g0, to] of [[fine[k], o.near], [plain[k], o.far]] as const) {
        const g = new THREE.BufferGeometry(); g.index = g0.index; for (const a in g0.attributes) g.setAttribute(a, g0.attributes[a]); lightUp(g, mine.length, true, sun, i => lampAt(mine[i].x, mine[i].z));
        const v = new THREE.InstancedMesh(g, mat, mine.length); mine.forEach((r, i) => { q.setFromEuler(new THREE.Euler(0, r.seed * 40, 0)); m.compose(V(r.x, ys[i] - r.s * 0.18, r.z), q, V(r.s, r.s * r.tall, r.s * (0.8 + 0.3 * r.seed))); v.setMatrixAt(i, m); });
        v.computeBoundingSphere(); v.matrixAutoUpdate = false; scene.add(v); to.push(v);
      }
    }
    made.push(o);
  };
  for (const [b, all] of blocks) if (b * BL < FIRST) block(b, all); else rest.push(() => block(b, all));
  return { rest, lod: (d: number) => { for (const o of made) { const e = o.d - d, near = e > -110 && e < 200; for (const v of o.near) v.visible = near; for (const v of o.far) v.visible = !near && e > -200 && e < 1300; } } };
}

// ---- rails, chalets, poles ----------------------------------------------
const plainSun = (g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number) => { const p = g.attributes.position; return lightUp(g, p.count, false, i => f(p.getX(i), p.getY(i), p.getZ(i)), i => lampAt(p.getX(i), p.getZ(i))); };
const strip = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };
function park(scene: THREE.Object3D) {
  const parts: THREE.BufferGeometry[] = [], X = V(0, 0, 0);
  const beam = (a: THREE.Vector3, b: THREE.Vector3, g: THREE.BufferGeometry, c: [number, number, number, number]) => { // g is 1 long on z
    const z = b.clone().sub(a), l = z.length(); z.normalize(); X.crossVectors(V(0, 1, 0), z).normalize(); const y = z.clone().cross(X);
    g.scale(1, 1, l).applyMatrix4(new THREE.Matrix4().makeBasis(X, y, z).setPosition(a.clone().add(b).multiplyScalar(0.5))); parts.push(strip(dress(g, c)));
  };
  for (const r of rails) {
    const a = V(...r.a), b = V(...r.b), dn = V(0, 1, 0);
    if (r.kind === 'log') { const g = new THREE.CylinderGeometry(0.17, 0.2, 1, 14, 6); g.rotateX(Math.PI / 2); beam(a.clone().addScaledVector(dn, -0.18), b.clone().addScaledVector(dn, -0.18), g, [0.20, 0.13, 0.085, 0.3]); }
    else if (r.kind === 'box') { const t = new THREE.BoxGeometry(0.46, 0.05, 1); beam(a.clone().addScaledVector(dn, -0.025), b.clone().addScaledVector(dn, -0.025), t, [0.10, 0.30, 0.36, 0]); beam(a.clone().addScaledVector(dn, -0.33), b.clone().addScaledVector(dn, -0.33), new THREE.BoxGeometry(0.38, 0.56, 1), [0.035, 0.04, 0.05, 0]); for (const s of [-1, 1]) { const e = V(s * 0.235 * -r.dir[2], 0, s * 0.235 * r.dir[0]); beam(a.clone().add(e), b.clone().add(e), new THREE.BoxGeometry(0.03, 0.035, 1), [0.55, 0.57, 0.6, 1]); } }
    else { const g = new THREE.CylinderGeometry(0.045, 0.045, 1, 12); g.rotateX(Math.PI / 2); beam(a.clone().addScaledVector(dn, -0.045), b.clone().addScaledVector(dn, -0.045), g, [0.62, 0.17, 0.05, 1]); }
    if (r.kind !== 'box') for (let s = 0.7; s < r.len; s += 2.8) { const p = a.clone().lerp(b, s / r.len), y = height(p.x, p.z), g = new THREE.CylinderGeometry(0.035, 0.035, p.y - y + 0.3, 8); g.translate(p.x, (p.y + y) / 2 - 0.2, p.z); parts.push(strip(dress(g, r.kind === 'log' ? [0.12, 0.08, 0.055, 0.2] : [0.10, 0.11, 0.13, 1]))); }
  }
  // Coloured lines sprayed on the snow, as real parks do, so the edge shows in flat light.
  for (const k of kickers) if (k.flat && !k.soft) for (const [a0, a1] of [[-0.42, -0.2], [k.flat - 0.1, k.flat + 0.12]]) {
    const n = 16, pos: number[] = [], idx: number[] = []; for (let i = 0; i <= n; i++) for (const a of [a0, a1]) { const b = ((i / n) * 2 - 1) * k.w * 0.97, x = k.x + k.sin * a + k.cos * b, z = -(k.d + k.cos * a - k.sin * b); pos.push(x, height(x, z) + 0.03, z); }
    for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3); const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setIndex(idx); q.computeVertexNormals(); parts.push(dress(q, [0.06, 0.22, 0.62, 0]));
  }
  const g = plainSun(mergeGeometries(parts)!, (x, y, z) => sunAt(x, y + 0.2, z, 12));
  const o = new THREE.Mesh(g, propMaterial('rail', `col = vC.rgb; rough = vC.a > .9 ? .35 : .7; float ice = texture2D(uDetail, vW.xz * 1.7).b; if (vC.a > .1 && vC.a < .9) { col *= .6 + texture2D(uDetail, vec2(vW.y * 6.0 + vW.x * 6.0, vW.z * .5)).b; }
      col = mix(col, vec3(.85,.88,.93), smoothstep(.55, .75, ice) * smoothstep(.2, .8, wn.y) * (vC.a > .9 ? .25 : .5));`)); o.castShadow = o.receiveShadow = true; scene.add(o);
}

function village(scene: THREE.Object3D) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: [number, number, number, number], M: THREE.Matrix4) => { const q = g.index ? g.toNonIndexed() : g; parts.push(strip(dress(q, c)).applyMatrix4(M)); };
  const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);
  /** Roof slab with soft, overhanging snow. */
  const slab = (w: number, l: number, eave: number, rise: number, thick: number, round: number) => {
    const s = new THREE.Shape(), a = w / 2; s.moveTo(-a, eave); s.lineTo(0, eave + rise); s.lineTo(a, eave); s.lineTo(a + round * 0.4, eave + thick * 0.55); s.quadraticCurveTo(a, eave + thick * 1.05, a - round, eave + thick + (rise * round) / a);
    s.quadraticCurveTo(round * 1.2, eave + rise + thick * 0.9, 0, eave + rise + thick * 1.05); s.quadraticCurveTo(-round * 1.2, eave + rise + thick * 0.9, -a + round, eave + thick + (rise * round) / a); s.quadraticCurveTo(-a, eave + thick * 1.05, -a - round * 0.4, eave + thick * 0.55); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: l, bevelEnabled: round > 0, bevelSize: 0.12, bevelThickness: 0.18, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -l / 2);
  };
  const WOOD: [number, number, number, number] = [0.19, 0.095, 0.05, 0.1], DARK: [number, number, number, number] = [0.085, 0.045, 0.028, 0.1], STONE: [number, number, number, number] = [0.30, 0.28, 0.27, 0.2], SNOW: [number, number, number, number] = [0.88, 0.905, 0.94, 0.3], LIT: [number, number, number, number] = [1.0, 0.56, 0.20, 1], TRIM: [number, number, number, number] = [0.62, 0.55, 0.45, 0];
  for (const h of houses()) {
    let y = 1e9; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) y = Math.min(y, height(h.x + (a * h.w) / 2, h.z + (b * h.l) / 2));
    const M = new THREE.Matrix4().makeRotationY(h.turn).setPosition(h.x, y, h.z), { w, l } = h, H = h.h, rise = w * (h.kind ? 0.62 : 0.36);
    add(box(w * 1.02, 2.6, l * 1.02, 0, 0.4, 0), STONE, M); add(box(w, H - 1.6, l, 0, 1.6 + (H - 1.6) / 2, 0), h.kind ? TRIM : WOOD, M);
    // Gable ends follow the roof.
    const gable = new THREE.Shape(); gable.moveTo(-w / 2, H); gable.lineTo(0, H + rise * 0.98); gable.lineTo(w / 2, H); gable.closePath(); add(new THREE.ExtrudeGeometry(gable, { depth: l, bevelEnabled: false }).translate(0, 0, -l / 2), h.kind ? TRIM : WOOD, M);
    const over = w + 2.4; add(slab(over, l + 2.2, H - (rise * 1.2) / (w / 2), rise * (over / w), 0.22, 0), DARK, M); add(slab(over + 0.1, l + 2.2, H - (rise * 1.2) / (w / 2) + 0.2, rise * (over / w), 0.75, 0.7), SNOW, M);
    if (!h.kind) {
      add(box(0.9, 2.4, 0.9, w * 0.2, H + rise * 0.9, l * 0.18), STONE, M); add(box(1.05, 0.35, 1.05, w * 0.2, H + rise * 0.9 + 1.3, l * 0.18), SNOW, M);
      for (const e of [-1, 1]) if (H > 4.4) { add(box(w * 1.06, 0.14, 1.3, 0, 3.15, e * (l / 2 + 0.6)), DARK, M); add(box(w * 1.06, 0.09, 0.08, 0, 4.1, e * (l / 2 + 1.2)), DARK, M); for (let k = -6; k <= 6; k++) add(box(0.06, 0.95, 0.05, (k / 6) * w * 0.52, 3.65, e * (l / 2 + 1.2)), DARK, M); add(box(w * 1.06, 0.12, 0.16, 0, 4.2, e * (l / 2 + 1.2)), SNOW, M); }
    } else { add(box(2.8, 13, 2.8, 0, 6.5, l / 2 + 1), TRIM, M); add(new THREE.ConeGeometry(2.3, 7.5, 4, 1).rotateY(Math.PI / 4).translate(0, 16.7, l / 2 + 1), DARK, M); add(new THREE.ConeGeometry(2.4, 6.8, 4, 1).rotateY(Math.PI / 4).translate(0, 17.3, l / 2 + 1), SNOW, M); }
    // Warm windows with frames.
    const floors = H > 4.4 ? [2.35, 4.45] : [2.35];
    const win = (x: number, yy: number, z: number, side: boolean) => { const a = 0.55, t = 0.06; add(side ? box(t, 1.15, a * 2, x, yy, z) : box(a * 2, 1.15, t, x, yy, z), LIT, M); const f = 0.10; for (const e of [-1, 1]) { add(side ? box(t * 2, 1.35, f, x, yy, z + e * (a + 0.02)) : box(f, 1.35, t * 2, x + e * (a + 0.02), yy, z), TRIM, M); add(side ? box(t * 2, f, a * 2 + 0.2, x, yy + e * 0.62, z) : box(a * 2 + 0.2, f, t * 2, x, yy + e * 0.62, z), TRIM, M); } add(side ? box(t * 2, 1.15, 0.05, x, yy, z) : box(0.05, 1.15, t * 2, x, yy, z), TRIM, M); };
    for (const yy of floors) { for (const e of [-1, 1]) for (const k of [-0.29, 0, 0.29]) win(k * w, yy, e * (l / 2 + 0.03), false); for (const e of [-1, 1]) for (const k of [-0.33, 0, 0.33]) win(e * (w / 2 + 0.03), yy, k * l, true); }
    if (!h.kind) for (const e of [-1, 1]) win(0, H + rise * 0.36, e * (l / 2 + 0.03), false);
  }
  // Finish: two timber posts and a beam with a banner.
  const c = centre(FINISH), W = 17, base = (x: number) => height(x, -FINISH), M = new THREE.Matrix4();
  for (const e of [-1, 1]) add(box(0.5, 6.4, 0.5, c + e * W, base(c + e * W) + 2.9, -FINISH), DARK, M);
  const top = base(c) + 5.9; add(box(W * 2 + 2, 0.45, 0.5, c, top, -FINISH), DARK, M); add(box(W * 2 + 2.2, 0.26, 0.7, c, top + 0.34, -FINISH), SNOW, M); add(box(W * 2 - 1, 1.1, 0.06, c, top - 0.85, -FINISH), [0.60, 0.135, 0.03, 0], M);
  const g = plainSun(mergeGeometries(parts)!, (x, y, z) => sunAt(x, y + 0.5, z, 10));
  const o = new THREE.Mesh(g, propMaterial('house', `col = vC.rgb; rough = .85; vec2 gr = abs(wn.x) > abs(wn.z) ? vW.zy : vW.xy;
      if (vC.a > .95) { glow = vec3(3.0,1.35,.42) * mix(1.0, .75, uNight) * (.55 + .5 * texture2D(uDetail, gr * .21).b); col = vec3(.02); rough = .2; }
      else if (vC.a > .25) { rough = .8; col *= .95 + .1 * texture2D(uDetail, vW.xz * .5).b; }
      else if (vC.a > .15) { float s = texture2D(uDetail, gr * .55).b; col *= .5 + s; }
      else if (vC.a > .05) { float pl = fract(gr.y / .24); col *= (.72 + .5 * texture2D(uDetail, vec2(gr.x * .18, floor(gr.y / .24) * .37 + gr.y * 1.4)).b) * mix(.55, 1.0, smoothstep(.0, .12, pl)); }
      gAo = smoothstep(-.9, .4, wn.y) * .5 + .5;`)); scene.add(o);
}

/** Slim poles beside the groomed strip. They bend when you hit them and spring back. */
export class Poles {
  spots: { x: number; z: number; y: number; t: number; dx: number; dz: number }[] = []; private mesh: THREE.InstancedMesh; private m = new THREE.Matrix4(); private q = new THREE.Quaternion();
  constructor(scene: THREE.Object3D) {
    const g = new THREE.CylinderGeometry(0.035, 0.035, 1.9, 8).translate(0, 0.85, 0); dress(g);
    for (let d = 270; d < RUN - 30; d += 34) { if ((d > 1540 && d < 2090) || (d > 5005 && d < 5355) || CRACKS.some(c => Math.abs(c.d - d) < 9)) continue; for (const s of [-1, 1]) { const x = groomCentre(d) + s * (groomHalf(d) + 2.2); this.spots.push({ x, z: -d, y: height(x, -d), t: 9, dx: 0, dz: 0 }); } }
    this.mesh = new THREE.InstancedMesh(g, propMaterial('pole', 'col = vL.y > 1.35 ? vec3(.95,.23,.05) : vec3(.05,.06,.09); rough = .6;'), this.spots.length);
    lightUp(g, this.spots.length, true, i => { const s = this.spots[i]; return sunAt(s.x, s.y + 1, s.z, 12); }, i => lampAt(this.spots[i].x, this.spots[i].z));
    this.spots.forEach((_, i) => this.place(i, 0)); this.mesh.castShadow = true; this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  private place(i: number, a: number) { const s = this.spots[i]; this.q.setFromAxisAngle(V(s.dz, 0, -s.dx), a); this.m.compose(V(s.x, s.y, s.z), this.q, V(1, 1, 1)); this.mesh.setMatrixAt(i, this.m); }
  update(x: number, y: number, z: number, vx: number, vz: number, dt: number) {
    let moved = false; const sp = Math.hypot(vx, vz);
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i]; if (Math.abs(s.z - z) > 60 && s.t > 4) continue;
      if (sp > 1 && Math.hypot(s.x - x, s.z - z) < 0.55 && y < s.y + 1.4 && s.t > 0.4) { s.t = 0; s.dx = vx / sp; s.dz = vz / sp; }
      if (s.t < 4) { s.t += dt; this.place(i, s.t < 4 ? 1.25 * Math.exp(-s.t * 1.6) * Math.cos(s.t * 9) * clamp(s.t * 14, 0, 1) : 0); moved = true; }
    }
    if (moved) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Timber lamp posts. The light itself is baked into the snow; here are the posts, lanterns and their glow. */
function lights(scene: THREE.Object3D) {
  const list = lamps(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), part = (g: THREE.BufferGeometry, c: [number, number, number, number]) => strip(dress(g.index ? g.toNonIndexed() : g, c));
  // The arm reaches towards +x; posts on the right are turned round.
  const g = mergeGeometries([part(new THREE.CylinderGeometry(0.07, 0.10, LAMP_H + 0.8, 8).translate(0, LAMP_H / 2, 0), [0.075, 0.05, 0.036, 0]), part(new THREE.BoxGeometry(1.35, 0.08, 0.08).translate(0.6, LAMP_H + 0.22, 0), [0.075, 0.05, 0.036, 0]), part(new THREE.BoxGeometry(0.46, 0.09, 0.34).translate(1.2, LAMP_H + 0.17, 0), [0.03, 0.03, 0.035, 0]), part(new THREE.BoxGeometry(0.36, 0.14, 0.24).translate(1.2, LAMP_H + 0.06, 0), [1, 1, 1, 1]), part(new THREE.BoxGeometry(0.50, 0.10, 0.38).translate(1.2, LAMP_H + 0.26, 0), [0.88, 0.905, 0.94, 0.3])])!;
  const spots = list.map(l => ({ ...l, y: height(l.x, l.z) })); lightUp(g, list.length, true, i => sunAt(spots[i].x, spots[i].y + 3, spots[i].z, 12), () => 0.5);
  const o = new THREE.InstancedMesh(g, propMaterial('lamp', 'col = vC.rgb; if (vC.a > .9) { col = vec3(.55,.52,.46); glow = uLampCol * 1.8 * uNight; }'), list.length);
  spots.forEach((l, i) => { M.compose(V(l.x, l.y, l.z), q.setFromAxisAngle(up, l.side > 0 ? Math.PI : 0), V(1, 1, 1)); o.setMatrixAt(i, M); }); o.frustumCulled = false; scene.add(o);
  const h = new THREE.InstancedBufferGeometry(); h.instanceCount = list.length; h.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); h.setIndex([0, 1, 2, 2, 1, 3]);
  h.setAttribute('a0', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap(l => [l.x - l.side * 1.2, l.y + LAMP_H + 0.02, l.z])), 3));
  const halo = new THREE.Mesh(h, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: worldUniforms,
    vertexShader: 'attribute vec3 a0; uniform float uNight, uStorm; varying vec2 u; varying float o; void main(){ u = position.xy; vec4 v = viewMatrix * vec4(a0, 1.0); float d = -v.z; o = uNight * exp(-d * mix(.0016, .012, uStorm)); v.xy += position.xy * (1.5 + uStorm * 2.2); v.z += .5; gl_Position = uNight < .01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v; }',
    fragmentShader: 'uniform vec3 uLampCol; varying vec2 u; varying float o; void main(){ float r = length(u); if (r > 1.0) discard; float g = 1.0 - r; gl_FragColor = vec4(uLampCol * (g * g * g * .15 + pow(g, 9.0) * .55) * o, 1.0); }' })); halo.frustumCulled = false; halo.renderOrder = 14; scene.add(halo);
}

/** Slow chimney smoke over the village. */
function smoke(scene: THREE.Object3D) {
  const hs = houses().filter((h, i) => !h.kind && i % 2 === 0), per = 16, n = hs.length * per, g = new THREE.InstancedBufferGeometry(); g.instanceCount = n;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); const a = new Float32Array(n * 4);
  hs.forEach((h, i) => { const c = Math.cos(h.turn), s = Math.sin(h.turn), px = h.w * 0.2, pz = h.l * 0.18, x = h.x + px * c + pz * s, z = h.z - px * s + pz * c, y = height(h.x, h.z) + h.h + h.w * 0.36 + 0.9; for (let k = 0; k < per; k++) a.set([x, y, z, k / per + i * 0.137], (i * per + k) * 4); });
  g.setAttribute('a0', new THREE.InstancedBufferAttribute(a, 4));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: worldUniforms,
    vertexShader: `attribute vec4 a0; uniform float uTime; varying vec2 u; varying float o; void main(){ float t = fract(a0.w + uTime * .055), s = .35 + 3.0 * t; vec3 p = a0.xyz + vec3(t * t * 7.0 + sin(a0.w * 40.0 + t * 5.0) * .5 * t, 13.0 * t - 4.0 * t * t, t * 2.0); u = position.xy; o = (1.0 - t) * smoothstep(0.0, .08, t) * .20;
      vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); gl_Position = projectionMatrix * viewMatrix * vec4(p + (R * position.x + U * position.y) * s, 1.0); }`,
    fragmentShader: `uniform vec3 uFogCol; varying vec2 u; varying float o; void main(){ vec3 uSmoke = uFogCol; float r = dot(u, u); if (r > 1.0) discard; gl_FragColor = vec4(uSmoke * 1.1, o * (1.0 - r) * (1.0 - r)); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 15; scene.add(o);
}

/** Scenery up to FIRST metres is there from the start. rest() builds everything below it, a little at a time. */
const FIRST = 1500;
export function buildScenery(scene: THREE.Object3D, shade: (x: number, z: number) => number, small = false) {
  const pines = forest(scene, shade, small); lights(scene); const rocks = stones(scene, shade); let at = 0, reach = 100;
  return {
    lod(d: number, r: number) { at = d; reach = r; pines.lod(d, r); rocks.lod(d); }, poles: new Poles(scene), relight: again,
    async rest(ready: (o: THREE.Object3D) => Promise<unknown>) {
      let t = performance.now(); const big = new THREE.Group(); park(big); await pause(); village(big); smoke(big); await ready(big); scene.add(big);
      for (const f of [...pines.rest, ...rocks.rest]) { f(); if (performance.now() - t > 7) { pines.lod(at, reach); rocks.lod(at); await pause(); t = performance.now(); } }
      pines.lod(at, reach); rocks.lod(at);
    },
  };
}
const pause = () => new Promise<void>(r => setTimeout(r, 4));
