// Falling snow: flakes live in a box that travels with the camera, so there is always the same number.
import * as THREE from 'three';
import { SKY_GLSL, worldUniforms } from './sky';
export class Snowfall {
  mesh: THREE.Mesh; private geo = new THREE.InstancedBufferGeometry(); private u = { uCam: { value: new THREE.Vector3() }, uDrift: { value: new THREE.Vector3() }, uStretch: { value: new THREE.Vector3() }, uSize: { value: 1 } }; private last = new THREE.Vector3(); private v = new THREE.Vector3();
  constructor(private max: number) {
    const g = this.geo, a = new Float32Array(max * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.setAttribute('a0', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...worldUniforms, ...this.u },
      vertexShader: `attribute vec4 a0; uniform vec3 uCam, uDrift, uStretch; uniform float uTime, uSize; varying vec2 u; varying float o; varying vec3 vP;
        void main(){ const vec3 B = vec3(34.0, 22.0, 34.0); float t = uTime * .8 + a0.w * 40.0;
          vec3 p = a0.xyz * B + uDrift * (.7 + .6 * a0.w) + vec3(sin(t + a0.x * 9.0), 0.0, cos(t * .8 + a0.z * 9.0)) * .35; p = mod(p - uCam + B * .5, B) - B * .5; float d = length(p); vec3 w = p + uCam;
          float s = (.012 + .018 * a0.w * a0.w) * uSize + d * .0007; vec3 V = normalize(p), S = uStretch; float l = length(S);
          vec3 A = l > .001 ? normalize(S - V * dot(S, V) + vec3(1e-5)) : vec3(0.0, 1.0, 0.0), R = normalize(cross(A, V)); float st = length(S - V * dot(S, V)) * .5;
          u = position.xy; vP = w; o = smoothstep(17.0, 11.0, d) * smoothstep(.5, 1.6, d) * min(1.0, 1.6 * s / (s + st * .22)); gl_Position = projectionMatrix * viewMatrix * vec4(w + R * position.x * s + A * position.y * (s + st), 1.0); }`,
      fragmentShader: SKY_GLSL + `varying vec2 u; varying float o; varying vec3 vP; void main(){ float r = dot(u, u); if (r > 1.0) discard; vec3 c = mix(uDark, uLit, mix(.55, .85, uStorm)); gl_FragColor = vec4(haze(c, vP, cameraPosition), o * (1.0 - r) * .85); }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 25; this.mesh.visible = false;
  }
  /** amount 0..1; storm winds drive the flakes sideways. `few` = lighter version. */
  update(cam: THREE.Vector3, dt: number, amount: number, few: boolean) {
    this.mesh.visible = amount > 0.01; this.geo.instanceCount = Math.floor(this.max * amount * (few ? 0.45 : 1)); if (!this.mesh.visible) { this.last.copy(cam); return; }
    const gust = 1 + 0.35 * Math.sin(this.u.uDrift.value.x * 0.07), wx = (0.8 + 9 * Math.max(0, amount - 0.3)) * gust, wy = -(1.1 + 1.6 * amount), wz = 3.2 * Math.max(0, amount - 0.3);
    this.u.uDrift.value.addScaledVector(this.v.set(wx, wy, wz), dt); const s = this.u.uStretch.value;
    // Flakes smear along the way they move past the camera.
    if (dt > 1e-4) { const cv = cam.clone().sub(this.last).divideScalar(dt); if (cv.length() > 60) cv.setLength(0); s.lerp(this.v.sub(cv).multiplyScalar(0.012), 0.3); } this.last.copy(cam); this.u.uCam.value.copy(cam); this.u.uSize.value = 1 + amount * 0.25;
  }
}
