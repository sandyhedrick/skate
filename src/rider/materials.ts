import * as THREE from 'three';
import { SKY_GLSL, worldUniforms } from '../world/sky';
import { detailTex, sunLights } from '../world/snowMaterial';

export const riderSun = { value: 1 }, wind = { value: 0 }, riderLamp = { value: new THREE.Vector4(0, -999, 0, 0) };
/** Thighs right now (start and end of each), for cloth that rests on them, and how the skirt of the jacket swings. */
export const drape = { legs: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -9, 0)) }, swing: { value: new THREE.Vector3() }, ho: { value: new THREE.Vector3() }, hr: { value: new THREE.Matrix3() }, up: { value: new THREE.Vector3(0, 1, 0) } };
export const restFrame = { o: { value: new THREE.Vector3() }, r: { value: new THREE.Matrix3() } };   // torso at sculpting time
type Kind = 'jacket' | 'pants' | 'knit' | 'helmet' | 'lens' | 'glove' | 'boot' | 'plain' | 'board';

// Each kind paints colour, roughness and fine cloth relief from the undeformed position vR.
const PAINT: Record<Kind, string> = {
  jacket: `vec3 l = uTR * (vR - uTO);
    float seam = 0.0;
    float yoke = l.y - .315 - .07 * abs(l.z) * smoothstep(-.04, .10, l.x);
    vec3 A = vec3(.60,.135,.030), B = vec3(.70,.56,.38), D = vec3(.022,.025,.032);
    col = mix(A, B, smoothstep(-.0015, .0015, yoke));
    seam = max(seam, smoothstep(.0045, .0012, abs(yoke)));
    float zip = l.x > .05 && vRn.x > .15 ? abs(l.z) : 1.0;
    col = mix(col, D, smoothstep(.0085, .0070, zip) * step(l.y, .56));
    seam = max(seam, smoothstep(.0035, .001, abs(zip - .020)) * .6);
    // Collar lining and small chest tab.
    vec2 tab = vec2(l.z + .095, l.y - .285); if (l.x > 0.0 && abs(tab.x) < .021 && abs(tab.y) < .0075) col = vec3(.9,.88,.82);
    col = mix(col, D * 1.6, smoothstep(.012, .016, vDeep));   // dark lining inside the hem
    rough = .74; weave = 1.0; crinkle = 1.0; col *= 1.0 - seam * .55;`,
  pants: `col = vec3(.085,.098,.115); rough = .82; weave = 1.0; crinkle = 1.0;`,
  knit: `col = vec3(.030,.055,.070); float kn = sin(vR.y * 900.0) * .5 + .5; col *= .7 + .5 * kn * (1.0 - smoothstep(.2, .8, fwidth(vR.y * 900.0 / 6.283))); rough = .95; weave = 2.0;`,
  helmet: `float st = smoothstep(.0185, .0170, abs(vR.y - .088 - (vR.z + .05) * .05)) * step(-.074, vR.z);
    col = mix(vec3(.040,.044,.052), vec3(.62,.15,.035), st);
    col = mix(col, vec3(.75,.68,.55), st * smoothstep(.0055, .0045, abs(vR.y - .088 - (vR.z + .05) * .05)));
    rough = mix(.38, .85, st); weave = st;`,
  lens: `col = mix(vec3(.55,.16,.03), vec3(.16,.10,.30), smoothstep(.04, .12, vR.y + vR.x * .25)); rough = .06; metal = .92;`,
  glove: `col = vec3(.030,.031,.036); rough = .62; weave = .8; crinkle = .8; if (abs(vR.y - .012) < .005) col = vec3(.35,.09,.03);`,
  boot: `col = mix(vec3(.050,.052,.058), vec3(.012), step(vR.y, .028)); rough = .58; crinkle = .5; if (vR.y > .285) col = vec3(.30,.25,.18);`,
  plain: `col = diffuseColor.rgb;`,
  board: `float top = step(0.0, vRn.y); vec2 b = vR.xz;
    vec3 deep = vec3(.012,.055,.075), sand = vec3(.70,.56,.38), rust = vec3(.60,.135,.030);
    float w = b.y + b.x * .55;
    col = mix(deep, rust, smoothstep(.355, .357, abs(w + .02))); col = mix(col, sand, smoothstep(.43, .432, abs(w + .02)) * smoothstep(.462, .460, abs(w + .02)));
    col = mix(col, deep * .6, smoothstep(.62, .622, abs(w + .02)));
    col = mix(vec3(.05,.05,.055) + rust * step(abs(b.y), .30) * .8, col, top); rough = mix(.30, .22, top);`,
};
const DRAPE_IN = 'attribute float aDeep; uniform float uTime, uWind; uniform vec3 uLegs[4], uSwing, uHO, uUp; uniform mat3 uHR;';
const DRAPE = `        { // The skirt hangs free: it swings, flutters and slides over the thighs instead of being glued to them.
          float hy = (uHR * (position - uHO)).y, roof = smoothstep(.026, .040, aDeep), low = smoothstep(.10, -.14, hy) * (1.0 - roof), ang = atan(position.x - uHO.x, position.z - uHO.z);
          transformed += uSwing * low * low; vec3 away = normalize(vec3(position.x - uHO.x, 0.0, position.z - uHO.z) + 1e-4);
          transformed += away * low * low * uWind * (sin(ang * 5.0 + uTime * 23.0 + hy * 30.0) * .0065 + sin(ang * 9.0 - uTime * 37.0) * .003);
          for (int i = 0; i < 2; i++) { vec3 a = uLegs[i * 2], b = uLegs[i * 2 + 1] - a; float t = clamp(dot(transformed - a, b) / dot(b, b), 0.0, 1.0); vec3 v = transformed - a - b * t; float l = max(length(v), 1e-4), R = mix(.150, .122, t) - min(aDeep, .021);   // the lining moves exactly like the cloth over it
            float push = max(R - l, 0.0) * smoothstep(.16, .06, hy) * (1.0 - roof); v /= l; vec3 v0 = v; float l0 = l; v -= uUp * min(dot(v, uUp), 0.0); push *= smoothstep(.25, .75, length(v)); transformed += v * push;
            // The front of the skirt never shows under a raised thigh.
            float under = smoothstep(.45, .85, -dot(v0, uUp)) * smoothstep(.0, .05, (uHR * (position - uHO)).x) * smoothstep(R + .05, R, l0) * max(l0 - R * .55, 0.0); transformed -= v0 * under;
            #ifdef USE_DRAPE_NORMAL
            vNormal = normalize(mix(vNormal, normalMatrix * v, smoothstep(0.0, .05, push) * .75));
            #endif
          } }`;
const draped = { uLegs: drape.legs, uSwing: drape.swing, uHO: drape.ho, uHR: drape.hr, uUp: drape.up, uWind: wind };
/** Shadow of the jacket, cast by the cloth where it really hangs. */
export function jacketShadow() {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, draped, { uTime: worldUniforms.uTime });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + DRAPE_IN).replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + DRAPE);
  };
  return m;
}
export function gear(kind: Kind, o: { color?: number; roughness?: number; metalness?: number; cloth?: boolean } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: o.color ?? 0xffffff, roughness: o.roughness ?? 0.6, metalness: o.metalness ?? 0 });
  m.customProgramCacheKey = () => 'gear-' + kind + (o.cloth ? 'c' : '');
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, worldUniforms, { uRiderSun: riderSun, uDetail: detailTex, uTO: restFrame.o, uTR: restFrame.r, uWind: wind, uLampPos: riderLamp, uLegs: drape.legs, uSwing: drape.swing, uHO: drape.ho, uHR: drape.hr, uUp: drape.up });
    s.vertexShader = s.vertexShader.replace('#include <common>', `${kind === 'jacket' ? '#define USE_DRAPE_NORMAL' : ''}
        #include <common>
        attribute float aAo; varying float vAo; ${kind === 'jacket' ? 'attribute float aDeep; varying float vDeep;' : ''} varying vec3 vR; varying vec3 vRn; uniform float uTime, uWind; uniform vec3 uLegs[4], uSwing, uHO, uUp; uniform mat3 uHR;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${kind === 'jacket' ? 'vDeep = aDeep;' : ''} vAo = aAo; vR = position; vRn = normal;
        ${o.cloth ? `{ float ph = dot(position, vec3(31.0, 23.0, 37.0)); // loose cloth trembling in the wind
          transformed += objectNormal * uWind * (sin(ph + uTime * 31.0) * .0028 + sin(ph * 2.3 - uTime * 47.0) * .0016) * smoothstep(.25, .9, aAo)${kind === 'jacket' ? ' * smoothstep(-.11, -.03, (uHR * (position - uHO)).y)' : ''}; }` : ''}`);
    if (kind === 'jacket') s.vertexShader = s.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
${DRAPE}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uRiderSun; uniform vec4 uLampPos; uniform sampler2D uDetail; uniform vec3 uTO; uniform mat3 uTR; varying float vAo; varying vec3 vR; varying vec3 vRn; ${kind === 'jacket' ? 'varying float vDeep;' : ''}
        ${SKY_GLSL}
        vec3 relief(vec3 p, vec3 n, float sc){ // three-way projected cloth bumps
          vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
          vec2 a = texture2D(uDetail, p.zy * sc).rg - .5, b = texture2D(uDetail, p.xz * sc).rg - .5, c = texture2D(uDetail, p.xy * sc).rg - .5;
          return vec3(0., a.y, a.x) * w.x + vec3(b.x, 0., b.y) * w.y + vec3(c.x, c.y, 0.) * w.z; }
        vec3 dRest = vec3(0.0);`)
      .replace('#include <map_fragment>', `
        vec3 col = diffuseColor.rgb; float rough = roughness, metal = metalness, weave = 0.0, crinkle = 0.0;
        { ${PAINT[kind]} }
        vec3 rn0 = normalize(vRn);
        if (crinkle > 0.0) dRest += relief(vR, rn0, 3.1) * .16 * crinkle + relief(vR + .31, rn0, 11.0) * .12 * crinkle;
        if (weave > 0.0) dRest += relief(vR, rn0, 34.0) * .15 * weave;
        // Snow dust caught in the folds, more of it low down.
        ${kind === 'pants' || kind === 'boot' || kind === 'jacket' || kind === 'glove' ? `{ float du = texture2D(uDetail, vR.xy * 3.1 + vR.z * 2.0).b * .6 + texture2D(uDetail, vR.zy * 9.0).b * .4;
          float lowd = ${kind === 'pants' ? 'smoothstep(.42, .14, vR.y)' : kind === 'boot' ? '.8' : kind === 'glove' ? '.35' : '.10'};
          float fine = texture2D(uDetail, vR.xy * 24.0 + vR.z * 17.0).b;
          float dust = smoothstep(.56, .80, du * .75 + fine * .32) * lowd; col = mix(col, vec3(.80,.84,.90), dust * .55); rough = mix(rough, .9, dust); }` : ''}
        diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      // Tilt the shaded normal by the cloth relief, using screen derivatives of the rest position.
      .replace('#include <normal_fragment_maps>', `if (dot(dRest, dRest) > 0.0) {
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); vec3 rx = dFdx(vR), ry = dFdy(vR);
          // Where cloth is squeezed into a fold the pattern crowds together; keep it from turning into specks.
          float calm = min(1.0, 1.3 * (length(dpx) + length(dpy)) / max(length(rx) + length(ry), 1e-7)); calm *= calm; float hx = dot(dRest, rx) * calm, hy = dot(dRest, ry) * calm;
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          vec3 tilt = hx * r1 + hy * r2; tilt *= min(1.0, .45 * abs(det) / max(length(tilt), 1e-12)) * smoothstep(.45, .85, abs(det) / max(length(cross(dpx, dpy)), 1e-12)); normal = normalize(abs(det) * normal - sign(det) * tilt); }`)
      .replace('#include <lights_fragment_begin>', sunLights('uRiderSun * smoothstep(.05, .5, vAo)'))
      .replace('#include <opaque_fragment>', `
        vec3 rn = inverseTransformDirection(normal, viewMatrix), rv = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
        reflectedLight.indirectDiffuse *= vAo; outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        float fr = pow(1.0 - max(dot(rn, rv), 0.0), 5.0);
        vec3 R = reflect(-rv, rn); vec3 env = R.y > 0.0 ? skyGrad(R) : mix(skyGrad(vec3(R.x, .02, R.z)), uBounce * 1.08, smoothstep(0.0, -.15, R.y));
        vec3 F0 = mix(vec3(.04), diffuseColor.rgb * 1.6, metal);
        outgoingLight += env * (F0 + (1.0 - F0) * fr * (1.0 - rough * .75)) * (1.0 - rough * .85) * mix(vAo, 1.0, metal);
        // Light bounced up from the snow, and a soft cloth edge glow against the sun.
        outgoingLight += diffuseColor.rgb * uBounce * (.35 + .65 * max(-rn.y, 0.0)) * vAo * .55 * (1.0 - metal);
        outgoingLight += diffuseColor.rgb * uDisc * pow(1.0 - max(dot(rn, rv), 0.0), 3.0) * max(dot(-rv, uSunDir), 0.0) * uRiderSun * 1.4 * vAo;
        if (uLampPos.w > .001) { vec3 lp = (viewMatrix * vec4(uLampPos.xyz, 1.0)).xyz + vViewPosition; float l2 = dot(lp, lp); lp /= sqrt(l2); vec3 hh = normalize(lp + normalize(vViewPosition));
          outgoingLight += uLampCol * uLampPos.w * 46.0 / (l2 + 8.0) * vAo * (diffuseColor.rgb * max(dot(normal, lp), 0.0) + .25 * (1.0 - rough) * pow(max(dot(normal, hh), 0.0), 40.0)); }
        #include <opaque_fragment>`);
  };
  return m;
}
