// The board's track, pressed into a height map that follows the rider. The snow shader reads
// it for depth, raised edges and shadow, so the groove is part of the snow and not a sticker.
import * as THREE from 'three';
import type { Physics } from '../rider/physics';
import { clamp, lerp } from './noise';

export const AREA = 48;
const SIDE = '.42';                   // room for thrown snow on each side
export const trackUniforms = { uTrack: { value: null as THREE.Texture | null }, uTrackC: { value: new THREE.Vector2(1e6, 1e6) } };
const WRAP = `vec2 b = floor(uBase / ${AREA}.0) + vec2(mod(float(gl_InstanceID), 3.0) - 1.0, floor(float(gl_InstanceID) / 3.0) - 1.0);
  gl_Position = vec4((xz / ${AREA}.0 - b) * 2.0 - 1.0, 0.0, 1.0);`;

export class Tracks {
  rt: THREE.WebGLRenderTarget; private scene = new THREE.Scene(); private cam = new THREE.Camera();
  private strip: THREE.Mesh; private wipe: THREE.Mesh; private base = { value: new THREE.Vector2() };
  private last: { l: THREE.Vector2; r: THREE.Vector2; d: number[] } | null = null; private cx = 0; private cz = 0;
  constructor(private gl: THREE.WebGLRenderer, size: number) {
    this.rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
    trackUniforms.uTrack.value = this.rt.texture;
    const make = (attrs: Record<string, number>, vs: string, fs: string, blend: Partial<THREE.ShaderMaterialParameters>) => {
      const g = new THREE.InstancedBufferGeometry(); g.instanceCount = 9; g.setIndex([0, 1, 2, 2, 1, 3]);
      for (const [k, n] of Object.entries(attrs)) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(4 * n), n).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { uBase: this.base }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, ...blend }));
      m.frustumCulled = false; this.scene.add(m); return m;
    };
    const max = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;
    // aP: x z side; aD: half trench, depth, berm left, berm right; churn
    this.strip = make({ aP: 3, aD: 4, aC: 2 }, `attribute vec3 aP; attribute vec4 aD; attribute vec2 aC; uniform vec2 uBase; varying float s; varying vec4 d; varying vec2 c; varying vec2 w; void main(){ vec2 xz = aP.xy; s = aP.z; d = aD; c = aC; w = xz; ${WRAP} }`,
      `varying float s; varying vec4 d; varying vec2 c; varying vec2 w;
       float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
       float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
       void main(){ float hw = d.x + ${SIDE}, a = s * hw, lo = n(w * 2.6), q = n(w * 6.5) * .65 + n(w * 17.0) * .35;
         float e = d.x * (.94 + .12 * lo), in01 = clamp(a / d.x, -1.0, 1.0);
         // Flat pressed floor, tipped towards the working edge, with firm steep walls.
         float tr = d.y * (1.0 + .45 * in01 * c.y) * smoothstep(e + .035, e - .040, abs(a)) * (.93 + .10 * q);
         // Snow thrown out of the groove: a soft ridge at the lip that runs out into loose crumbs.
         float b = a < 0.0 ? d.z : d.w, x = abs(a) - e, wide = .05 + b * 1.5;
         float bm = min(b, .085) * smoothstep(-.015, .045, x) * exp(-max(x - .03, 0.0) / wide) * (.55 + .75 * lo + .25 * q) * smoothstep(1.0, .75, abs(s));
         float crumb = smoothstep(.70, .86, n(w * 15.0 + 7.0)) * .022 * smoothstep(.02, .07, b) * smoothstep(0.0, .06, x) * smoothstep(1.0, .55, abs(s));
         gl_FragColor = vec4(tr, bm + crumb, c.x * smoothstep(hw, e, abs(a)), 1.0); }`, max);
    this.wipe = make({ aP: 3 }, `attribute vec3 aP; uniform vec2 uBase; void main(){ vec2 xz = aP.xy; ${WRAP} }`, `void main(){ gl_FragColor = vec4(0.0); }`, { blending: THREE.NoBlending });
  }
  private draw(m: THREE.Mesh) {
    this.strip.visible = m === this.strip; this.wipe.visible = m === this.wipe;
    const old = this.gl.getRenderTarget(), ac = this.gl.autoClear, sh = this.gl.shadowMap.autoUpdate; this.gl.autoClear = false; this.gl.shadowMap.autoUpdate = false;
    this.gl.setRenderTarget(this.rt); this.gl.render(this.scene, this.cam); this.gl.setRenderTarget(old); this.gl.autoClear = ac; this.gl.shadowMap.autoUpdate = sh;
  }
  private clear(x0: number, z0: number, x1: number, z1: number) {
    const a = this.wipe.geometry.attributes.aP as THREE.BufferAttribute; [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].forEach(([x, z], i) => a.setXYZ(i, x, z, 0)); a.needsUpdate = true; this.draw(this.wipe);
  }
  reset(x: number, z: number) {
    this.last = null; this.cx = Math.round(x / 2) * 2; this.cz = Math.round(z / 2) * 2; this.base.value.set(x, z);
    this.clear(this.cx - AREA / 2, this.cz - AREA / 2, this.cx + AREA / 2, this.cz + AREA / 2); trackUniforms.uTrackC.value.set(this.cx, this.cz);
  }
  /** `body` = a fallen rider sliding: a wide, messy furrow. */
  update(p: Physics, pos: THREE.Vector3, body = false) {
    this.base.value.set(pos.x, pos.z);
    // Move the window in 2 m steps and wipe whatever comes into view.
    const nx = Math.round(pos.x / 2) * 2, nz = Math.round(pos.z / 2) * 2, H = AREA / 2;
    if (nx !== this.cx || nz !== this.cz) {
      if (Math.abs(nx - this.cx) > H || Math.abs(nz - this.cz) > H) return this.reset(pos.x, pos.z);
      if (nx > this.cx) this.clear(this.cx + H, nz - H, nx + H, nz + H); else if (nx < this.cx) this.clear(nx - H, nz - H, this.cx - H, nz + H);
      if (nz > this.cz) this.clear(nx - H, this.cz + H, nx + H, nz + H); else if (nz < this.cz) this.clear(nx - H, nz - H, nx + H, this.cz - H);
      this.cx = nx; this.cz = nz; trackUniforms.uTrackC.value.set(nx, nz);
    }
    const flat = Math.hypot(p.v.x, p.v.z);
    const touch = body || p.grounded; if (!touch || flat < 0.15) { if (!touch) this.last = null; return; }
    const pw = 1 - p.surf.groom - p.surf.ice, gr = p.surf.groom, on = clamp(Math.abs(p.lean) * 1.7, 0, 1), sgn = p.lean < 0 ? -1 : 1, slip = Math.abs(Math.sin(p.slip));
    const load = clamp(p.load, 0.4, 2);
    // A flat board presses a wide shallow path, an edge cuts a narrow deep one, a skid sweeps a broad one.
    const half = body ? 0.30 : lerp(lerp(0.135, 0.165, pw), lerp(0.055, 0.150, pw), on) + slip * 0.62;
    const depth = body ? 0.10 * pw + 0.02 : (pw * lerp(0.085, 0.175, on) + gr * lerp(0.008, 0.045, on) + p.surf.ice * 0.005) * Math.sqrt(load) * lerp(1, 0.6, slip);
    const throwB = (pw * (0.035 + 0.085 * on) + gr * (0.003 + 0.022 * on)) * (1 + 0.8 * slip), quiet = throwB * (1 - 0.6 * on);
    const tx = p.v.x / flat, tz = p.v.z / flat, rx = -tz, rz = tx, off = sgn * on * 0.115 * (1 - slip), w = half + +SIDE;
    const X = pos.x + rx * off, Z = pos.z + rz * off;
    const cur = { l: new THREE.Vector2(X - rx * w, Z - rz * w), r: new THREE.Vector2(X + rx * w, Z + rz * w), d: [half, depth, sgn > 0 ? throwB : quiet, sgn > 0 ? quiet : throwB, clamp(0.12 + 0.18 * pw + slip, 0, 1), sgn * on] };
    if (this.last) {
      const g = this.strip.geometry, P = g.attributes.aP as THREE.BufferAttribute, D = g.attributes.aD as THREE.BufferAttribute, C = g.attributes.aC as THREE.BufferAttribute;
      [this.last, cur].forEach((k, i) => { P.setXYZ(i * 2, k.l.x, k.l.y, -1); P.setXYZ(i * 2 + 1, k.r.x, k.r.y, 1); for (const j of [0, 1]) { D.setXYZW(i * 2 + j, k.d[0], k.d[1], k.d[2], k.d[3]); C.setXY(i * 2 + j, k.d[4], k.d[5]); } });
      P.needsUpdate = D.needsUpdate = C.needsUpdate = true; this.draw(this.strip);
    }
    this.last = cur;
  }
}
