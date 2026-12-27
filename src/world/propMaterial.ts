import * as THREE from 'three';
import { SKY_GLSL, SUN_COLOR, worldUniforms } from './sky';
import { detailTex, sunLights } from './snowMaterial';

/** Standard lit material for things standing on the slope. `paint` sets col, rough and glow from
 *  vL (own space), vW (world), wn (world normal), aSun (sun reaching it) and vC (vertex colour). */
export function propMaterial(key: string, paint: string, o: { vertex?: string; head?: string; double?: boolean; uniforms?: Record<string, THREE.IUniform>; through?: number } = {}) {
  const m = new THREE.MeshStandardMaterial({ side: o.double ? THREE.DoubleSide : THREE.FrontSide });
  m.customProgramCacheKey = () => 'prop-' + key;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, worldUniforms, { uDetail: detailTex, uSunCol: { value: SUN_COLOR } }, o.uniforms ?? {});
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute float aSun, aLamp; attribute vec4 aC; varying vec3 vW, vL, vWN; varying float vSun, vLamp; varying vec4 vC; uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vL = position; vSun = aSun; vLamp = aLamp; vC = aC;
        #ifdef USE_INSTANCING
          mat4 wm = modelMatrix * instanceMatrix;
        #else
          mat4 wm = modelMatrix;
        #endif
        ${o.vertex ?? ''}
        vW = (wm * vec4(transformed, 1.0)).xyz; vWN = mat3(wm) * objectNormal;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uDetail; uniform vec3 uSunCol; varying vec3 vW, vL, vWN; varying float vSun, vLamp; varying vec4 vC;
        ${SKY_GLSL} float gSun = 1.0, gAo = 1.0; vec3 glow = vec3(0.0); ${o.head ?? ''}`)
      .replace('#include <map_fragment>', `vec3 wn = normalize(vWN) * (gl_FrontFacing ? 1.0 : -1.0), col = vec3(.5); float rough = .8; gSun = vSun; ${paint} diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', sunLights('gSun'))
      .replace('#include <opaque_fragment>', `
        outgoingLight = (reflectedLight.indirectDiffuse + diffuseColor.rgb * uBounce * .22 * (1.0 - wn.y)) * gAo + reflectedLight.directDiffuse + reflectedLight.directSpecular + glow + diffuseColor.rgb * uLampCol * vLamp * uNight * gAo * (.35 + .65 * max(wn.y * .4 + .6, 0.0));
        ${o.through ? `{ vec3 vv = normalize(vW - cameraPosition); outgoingLight += diffuseColor.rgb * uSunCol * pow(max(dot(vv, uSunDir), 0.0), 3.0) * gSun * ${o.through.toFixed(2)}; }` : ''}
        #include <opaque_fragment>
        gl_FragColor.rgb = haze(gl_FragColor.rgb, vW, cameraPosition);`);
  };
  return m;
}
/** Fills in the attributes propMaterial expects on plain geometry. */
export function dress(g: THREE.BufferGeometry, c: [number, number, number, number] = [1, 1, 1, 1]) {
  const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set(c, i * 4);
  g.setAttribute('aC', new THREE.BufferAttribute(a, 4)); return g;
}
