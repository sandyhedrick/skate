import * as THREE from 'three';
import { BOTTOM } from './mountain';
import { SUN } from './mountain';

export const sunDir = new THREE.Vector3(...SUN).normalize();
export const SUN_COLOR = new THREE.Color(1.0, 0.7, 0.44);

/** Shared by sky, haze and ice reflections, so the horizon always melts together. */
export const SKY_GLSL = /* glsl */`
uniform vec3 uSunDir, uHorA, uHorB, uMidA, uMidB, uZen, uGlow, uDisc, uScat, uBounce, uLit, uDark, uFogCol, uLampCol; uniform float uFogY, uNight, uStorm, uFogK;
vec3 skyGrad(vec3 d){
  float h = max(d.y, 0.0), s = max(dot(d, uSunDir), 0.0);
  float az = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz));
  vec3 c = mix(mix(uHorA, uHorB, az * az), mix(uMidA, uMidB, az * az), smoothstep(0.0, .2, h));
  c = mix(c, uZen, smoothstep(.1, .75, h)) + uGlow * (pow(s, 7.0) + pow(s, 60.0) * 1.8);
  return mix(c, uFogCol * (1.0 + .25 * h), uStorm * .94);
}
vec3 haze(vec3 col, vec3 wp, vec3 cam){
  vec3 v = wp - cam; float dist = length(v); vec3 d = v / dist;
  // Thin haze everywhere, plus mist that pools in the valleys.
  float k = 1.0 / 150.0, dy = v.y * k;
  float col1 = exp(-max((cam.y - uFogY) * k, -2.0)) * (abs(dy) > .001 ? (1.0 - exp(-dy)) / dy : 1.0);
  float od = dist * (0.000055 + 0.00062 * col1 + uFogK);
  vec3 fogc = skyGrad(normalize(vec3(d.x, max(d.y, 0.0) * .4 + .015, d.z)));
  return mix(fogc, col, exp(-od));
}`;

const col = (r: number, g: number, b: number) => ({ value: new THREE.Color(r, g, b) });
export const worldUniforms = {
  uHorA: col(0, 0, 0), uHorB: col(0, 0, 0), uMidA: col(0, 0, 0), uMidB: col(0, 0, 0), uZen: col(0, 0, 0), uGlow: col(0, 0, 0), uDisc: col(0, 0, 0), uCloudA: col(0, 0, 0), uCloudB: col(0, 0, 0), uScat: col(0, 0, 0), uBounce: col(0, 0, 0), uLit: col(0, 0, 0), uDark: col(0, 0, 0), uFogCol: col(0, 0, 0),
  uLampCol: col(3.9, 2.35, 1.08), uNight: { value: 0 }, uStorm: { value: 0 }, uFogK: { value: 0 },
  uSunDir: { value: sunDir }, uFogY: { value: BOTTOM + 25 }, uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() },
};

export function makeSky(): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: worldUniforms,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: SKY_GLSL + /* glsl */`
      uniform float uTime; uniform vec3 uCloudA, uCloudB; varying vec3 vD;
      float hs(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hs(i), hs(i+vec2(1,0)), f.x), mix(hs(i+vec2(0,1)), hs(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*ns(p); p = mat2(1.6,1.2,-1.2,1.6)*p; a *= .5; } return s; }
      void main(){
        vec3 d = normalize(vD), c = skyGrad(d);
        float s = max(dot(d, uSunDir), 0.0), veil = 0.0;
        // High thin cloud, stretched by the wind and lit from below by the sun.
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + .12); p = mat2(.8,.6,-.6,.8) * p; p += uTime * .0025;
          float w = fbm(p * vec2(.7, 2.3) + fbm(p * 1.3) * 1.2);
          float a = smoothstep(.46, .86, w) * smoothstep(.015, .16, d.y) * .7;
          vec3 cc = mix(uCloudA, uCloudB, pow(.5 + .5 * dot(d, uSunDir), 3.0));
          c = mix(c, cc, a * (1.0 - uStorm) * (1.0 - .45 * uNight)); veil = a;
        }
        if (uNight > .01) {
          // Stars, each with its own size and slow twinkle.
          vec3 q = d * 210.0, id = floor(q), f = fract(q) - .5; float r = hs(id.xy + id.z * 7.31), r2 = hs(id.yz + id.x * 3.17);
          float st = step(.975, r) * smoothstep(.34, .0, length(f - (vec3(r2, fract(r2 * 7.0), fract(r2 * 13.0)) - .5) * .5)) * (.35 + 1.6 * r2 * r2) * (.75 + .25 * sin(uTime * (1.0 + r2 * 3.0) + r2 * 40.0));
          c += vec3(.80,.88,1.0) * st * uNight * (1.0 - uStorm) * (1.0 - veil) * smoothstep(.02, .25, d.y) * 1.3;
          // The moon, with its darker seas.
          float disc = smoothstep(.99930, .99938, s); vec3 mx = normalize(cross(uSunDir, vec3(0,1,0))), my = cross(mx, uSunDir); vec2 mp = vec2(dot(d, mx), dot(d, my)) * 27.0;
          c = mix(c, vec3(1.7,1.75,1.8) * (.62 + .55 * smoothstep(.35, .65, fbm(mp * 2.3 + 4.0))), disc * uNight * (1.0 - uStorm));
        }
        c += uDisc * (smoothstep(.99965, .99985, s) * 22.0 * (1.0 - uNight) + pow(s, 900.0) * 1.6 * (1.0 - .8 * uNight));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  return mesh;
}
