// Powder spray. Each particle's whole flight is worked out on the graphics chip from its launch,
// so the main thread only pays when snow is thrown.
import * as THREE from 'three';
import type { Physics } from '../rider/physics';
import { riderSun } from '../rider/materials';
import { clamp, smooth } from './noise';
import { SKY_GLSL, worldUniforms } from './sky';
import { detailTex } from './snowMaterial';

export const lampHere = { value: 0 };
export class Spray {
  mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute[]; private i = 0; private n: number; private oweP = 0; private oweG = 0; private wasAir = false;
  private ground = { value: new THREE.Vector4(0, 1, 0, 0) }; private dirty: [number, number] | null = null; private prev = new THREE.Vector3();
  constructor(max: number) {
    this.n = max; const g = new THREE.InstancedBufferGeometry(); g.instanceCount = max;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    this.a = ['a0', 'a1', 'a2'].map(k => { const at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, at); return at; });
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...worldUniforms, uDetail: detailTex, uGround: this.ground, uSun: riderSun, uLampHere: lampHere },
      vertexShader: `attribute vec4 a0, a1, a2; uniform float uTime; uniform vec4 uGround; varying vec2 vU; varying vec4 vS; varying vec3 vP;
        void main(){ // a0 start+birth, a1 velocity+life, a2 size seed kind opacity
          float t = uTime - a0.w, L = a1.w; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (t < 0.0 || t > L || L <= 0.0) return;
          float puff = a2.z, k = mix(.9, 2.6, puff), g = mix(9.0, 2.2, puff), e = (1.0 - exp(-k * t)) / k;
          vec3 p = a0.xyz + a1.xyz * e; p.y -= g / k * (t - e);
          p.x += puff * t * .35;
          float life = t / L, size = a2.x * mix(1.0, .45 + 1.9 * sqrt(life), puff);
          vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          float ang = a2.y * 6.283 + puff * t * (a2.y - .5) * 1.5, c = cos(ang), s = sin(ang); vec2 q = mat2(c, s, -s, c) * position.xy;
          vec3 w = p + (R * q.x + U * q.y) * size;
          float above = dot(w, uGround.xyz) - uGround.w, cd = distance(p, cameraPosition);
          vU = position.xy; vP = w;
          float op = a2.w * smoothstep(0.0, .05, life) * pow(1.0 - life, mix(.5, 1.5, puff)) * smoothstep(.4, .9 + size, cd);
          vS = vec4(op, a2.y, puff, mix(1.0, smoothstep(-.12, .12, above), puff));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: SKY_GLSL + `uniform sampler2D uDetail; uniform float uSun, uLampHere; varying vec2 vU; varying vec4 vS; varying vec3 vP;
        void main(){ float r = length(vU); if (r > 1.0) discard; float puff = vS.z, a, lit = .8;
          vec3 V = normalize(cameraPosition - vP);
          if (puff > .5) {
            vec2 uv = vU * .13 + vec2(vS.y * 7.3, vS.y * 3.1); float n = texture2D(uDetail, uv).b * .62 + texture2D(uDetail, uv * 3.7).b * .38;
            float body = 1.0 - r; a = smoothstep(.12, .62, body * 1.05 + (n - .5) * 1.9) * smoothstep(0.0, .25, body);
            vec3 S = (viewMatrix * vec4(uSunDir, 0.0)).xyz; vec3 N = normalize(vec3(vU, sqrt(max(1.0 - r * r, .05))));
            float up = texture2D(uDetail, uv + S.xy * .035).b; lit = clamp(.52 + .45 * dot(N, S) + (n - up) * 1.6, 0.0, 1.0);
          } else a = smoothstep(1.0, .35, r);
          a *= vS.x * vS.w; if (a < .004) discard;
          float fwd = pow(max(dot(-V, uSunDir), 0.0), 5.0);
          vec3 c = mix(uDark, uLit, lit * uSun) + uLampCol * uLampHere * lit * .55 + uDisc * fwd * uSun * (1.0 - a * .6) * 1.1;
          c = haze(c, vP, cameraPosition); gl_FragColor = vec4(c * a, a); }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20;
    // New particles stay queued until a frame has really been drawn.
    this.mesh.onAfterRender = () => { this.dirty = null; for (const at of this.a) at.clearUpdateRanges(); };
  }
  private put(x: number, y: number, z: number, birth: number, vx: number, vy: number, vz: number, life: number, size: number, puff: number, op: number) {
    const i = this.i; this.i = (i + 1) % this.n; this.a[0].setXYZW(i, x, y, z, birth); this.a[1].setXYZW(i, vx, vy, vz, life); this.a[2].setXYZW(i, size, Math.random(), puff, op);
    if (!this.dirty) this.dirty = [i, 1]; else this.dirty[1]++;
  }
  reset() { this.a[1].array.fill(0); this.dirty = [0, this.n]; this.i = 0; this.oweP = this.oweG = 0; }
  update(p: Physics, pos: THREE.Vector3, dt: number, time: number) {
    const n = p.n, R = Math.random, pw = 1 - p.surf.groom - p.surf.ice, gr = p.surf.groom, ice = p.surf.ice;
    this.ground.value.set(n.x, n.y, n.z, n.x * pos.x + n.y * pos.y + n.z * pos.z);
    if (p.grounded && p.speed > 0.8) {
      const lean = Math.abs(Math.sin(p.lean)), sgn = p.lean < 0 ? -1 : 1, slip = p.speed * Math.abs(Math.sin(p.slip)), fast = p.speed / 20;
      const cut = lean ** 1.6 * smooth(4, 17, p.speed) * clamp(p.load, 0.4, 2.1), scrub = clamp(slip / 9, 0, 1.6), work = cut + scrub * 1.5;
      const stuff = pw + 0.42 * gr + 0.08 * ice;
      const fx = Math.sin(p.yaw), fz = -Math.cos(p.yaw), rx = Math.cos(p.yaw), rz = Math.sin(p.yaw), ox = -rx * sgn, oz = -rz * sgn, slope = (x: number, z: number) => -(n.x * x + n.z * z) / n.y;
      const throwIt = (puff: number) => {
        const s = R(), along = (R() * 2 - 1) * (scrub > 0.3 ? 0.72 : 0.45) - 0.15, k = R(), edge = sgn * 0.12 * Math.min(1, lean * 2);
        const dx = fx * along + rx * edge, dz = fz * along + rz * edge;
        const x = this.prev.x + (pos.x - this.prev.x) * s + dx, z = this.prev.z + (pos.z - this.prev.z) * s + dz, y = this.prev.y + (pos.y - this.prev.y) * s + slope(dx, dz);
        const out = (0.7 + 7.5 * cut + 3.4 * scrub) * (0.35 + 0.9 * k), lift = (0.8 + 6.6 * cut + 4.4 * scrub) * (0.15 + R() * 1.0) * (pw + 0.62 * gr + 0.3 * ice), carry = (0.42 + 0.22 * Math.min(1, cut) + 0.36 * R()) * (puff ? 1 : 0.9);
        const jx = (R() - 0.5) * 1.3, jz = (R() - 0.5) * 1.3, vx = p.v.x * carry + ox * out + jx, vz = p.v.z * carry + oz * out + jz;
        if (puff) this.put(x, y + 0.03, z, time - dt * (1 - s), vx, slope(vx, vz) + lift, vz, 0.6 + R() * 0.8 + 0.45 * pw, (0.15 + 0.30 * R()) * (0.65 + 0.55 * Math.min(1.4, work)) * (0.65 + 0.35 * pw), 1, (0.30 + 0.62 * Math.min(1, work)) * (0.35 + 0.65 * stuff));
        else this.put(x, y + 0.02, z, time - dt * (1 - s), vx * 1.1, slope(vx, vz) + lift * 1.35, vz * 1.1, 0.45 + R() * 0.6, 0.006 + 0.016 * R() * R(), 0, 0.9);
      };
      this.oweP += dt * stuff * ((460 * cut + 270 * scrub) + 22 * fast * pw); this.oweG += dt * (pw + 0.75 * gr + 0.25 * ice) * (1300 * Math.min(work, 1.8) + 40 * fast);
      while (this.oweP >= 1) { this.oweP--; throwIt(1); } while (this.oweG >= 1) { this.oweG--; throwIt(0); }
    }
    if (p.grounded && this.wasAir && p.landing > 0.12) {
      const m = Math.min(1, p.landing) * (pw + 0.4 * gr + 0.1 * ice);
      for (let k = 0; k < 40 * m; k++) { const a = R() * 6.283, o = 1 + 3 * R(); this.put(pos.x, pos.y + 0.05, pos.z, time, p.v.x * 0.5 + Math.cos(a) * o, p.v.y * 0.4 + 0.6 + 2.2 * R() * m, p.v.z * 0.5 + Math.sin(a) * o, 0.7 + R() * 0.8, 0.24 + 0.3 * R(), 1, 0.8); }
    }
    this.wasAir = !p.grounded; this.prev.copy(pos);
    const d = this.dirty as [number, number] | null;
    if (d) for (const at of this.a) { at.clearUpdateRanges(); if (d[1] >= this.n) at.addUpdateRange(0, this.n * 4); else if (d[0] + d[1] <= this.n) at.addUpdateRange(d[0] * 4, d[1] * 4); else { at.addUpdateRange(d[0] * 4, (this.n - d[0]) * 4); at.addUpdateRange(0, (d[0] + d[1] - this.n) * 4); } at.needsUpdate = true; }
  }
  /** A cloud of snow from something hitting the ground. */
  burst(at: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }, force: number, soft: number, time: number) {
    const R = Math.random, n = 26 * force * (0.35 + soft); for (let k = 0; k < n; k++) { const a = R() * 6.283, o = (0.6 + 2.6 * R()) * (0.5 + force * 0.6), c = 0.25 + 0.5 * R(), puff = k % 3 ? 1 : 0; this.put(at.x + (R() - 0.5) * 0.4, at.y + 0.05, at.z + (R() - 0.5) * 0.4, time, v.x * c + Math.cos(a) * o, Math.max(0, v.y * 0.2) + (0.6 + 2.6 * R()) * (0.5 + 0.6 * force), v.z * c + Math.sin(a) * o, 0.6 + R() * 0.9, puff ? 0.18 + 0.30 * R() : 0.008 + 0.014 * R(), puff, puff ? 0.55 * Math.min(1, 0.4 + force) : 0.9); }
  }
  start(pos: THREE.Vector3) { this.prev.copy(pos); }
}
