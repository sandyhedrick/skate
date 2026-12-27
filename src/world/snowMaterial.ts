import * as THREE from 'three';
import { SKY_GLSL, SUN_COLOR, worldUniforms } from './sky';
import { AREA, trackUniforms } from './tracks';

export const detailTex = { value: null as THREE.Texture | null };
/** Baked shade of everything standing on the slope: x = x0, y = d0 of the map, z/w = 1/size. */
export const shadeUniforms = { uShade: { value: null as THREE.Texture | null }, uShadeBox: { value: new THREE.Vector4(-200, 200, 1 / 400, 1 / 5800) } };

const DIR = 'getDirectionalLightInfo( directionalLight, directLight );';
/** Standard light loop, but the sun is dimmed by baked mountain shadow. */
export const sunLights = (expr: string) =>
  THREE.ShaderChunk.lights_fragment_begin.replace(DIR, `${DIR}\n directLight.color *= ${expr};`);

export function makeSnow(detail: THREE.Texture, near: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
  m.defines = { ...m.defines, ...(near ? { NEAR: 1 } : {}) };
  m.customProgramCacheKey = () => (near ? 'snow-near' : 'snow-far');
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, worldUniforms, near ? trackUniforms : {}, shadeUniforms, { uDetail: { value: detail }, uSunCol: { value: SUN_COLOR } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n attribute vec4 aData; varying vec4 vData; varying vec3 vWp; varying vec3 vWn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vData = aData; vWp = position; vWn = normal;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        ${SKY_GLSL}
        uniform sampler2D uDetail; uniform vec3 uSunCol;
        varying vec4 vData; varying vec3 vWp; varying vec3 vWn;
        uniform sampler2D uTrack, uShade; uniform vec2 uTrackC; uniform vec4 uShadeBox;
        float trackH(vec2 p){ vec4 t = textureLod(uTrack, p / ${AREA}.0, 0.0); return t.g - t.r; }
        // Smooth (cubic) read, so slanted edges do not show the pixels of the map.
        float trackS(vec2 p){ vec2 n = vec2(textureSize(uTrack, 0)), u = p / ${AREA}.0 * n - .5, i = floor(u), f = u - i, f2 = f * f, f3 = f2 * f;
          vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, a = w0 + w1, b = 1.0 - a;
          vec4 c = (vec4(i - 1.0 + w1 / a, i + 1.0 + w3 / b) + .5) * ${AREA}.0 / n.xyxy;
          return a.y * (a.x * trackH(c.xy) + b.x * trackH(c.zy)) + b.y * (a.x * trackH(c.xw) + b.x * trackH(c.zw)); }
        float gTrackAo = 1.0, gTrackSun = 1.0, gShade = 1.0, gLamp = 0.0; vec2 gLampDir = vec2(0.0);
        vec3 wN; float gGroom, gIce, gRock, gGlint;
        vec3 h3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
        // One layer of ice crystals: each cell is a tiny mirror that only flashes at the right angle.
        float glints(vec2 p, float cell, vec3 H, float seed){
          vec2 q = p / cell, id = floor(q); vec3 r = h3(vec3(id, seed));
          vec2 c = fract(q) - .5 - (r.xy - .5) * .6;
          float a = r.z * 6.2831, t = r.x * r.x * .95;
          vec3 n = normalize(vec3(cos(a) * t, 1.0, sin(a) * t));
          return smoothstep(.990, .9992, dot(n, H)) * smoothstep(.30, .05, length(c)) * step(.35, r.y);
        }`)
      .replace('#include <map_fragment>', /* glsl */`
        float camDist = distance(vWp, cameraPosition);
        vec2 xz = vWp.xz;
        vec3 baseN = normalize(vWn);
        vec4 t1 = texture2D(uDetail, xz / 2.3), t2 = texture2D(uDetail, xz / 13.7 + .37), t3 = texture2D(uDetail, vec2(xz.x / 61.0, xz.y / 97.0) + .11);
        #ifdef NEAR
          float edge = (t2.b - .5) * 1.1 + (t1.b - .5) * .35;
          gGroom = smoothstep(.35, .65, vData.x + edge * step(.02, vData.x) * step(vData.x, .98));
          gIce = smoothstep(.3, .7, vData.y + edge * 1.3 * step(.02, vData.y));
          gGroom *= 1.0 - gIce;
        #else
          gGroom = 0.0; gIce = 0.0;
        #endif
        float powder = 1.0 - gGroom - gIce;
        #ifdef NEAR
          vec2 su = (vec2(xz.x, -xz.y) - uShadeBox.xy) * uShadeBox.zw;
          // Light finds its way through the needles: break the edge of the shade up a little.
          if (all(greaterThan(su, vec2(0.0))) && all(lessThan(su, vec2(1.0)))) {
            gShade = smoothstep(.10, .86, texture2D(uShade, su + (t1.rg - .5) * uShadeBox.zw * .88).r);
            if (uNight > .01) { float lit = texture2D(uShade, su).g * 1.5; gLamp = lit / (1.0 + lit * 1.1) * 1.15 * uNight; vec2 e = uShadeBox.zw * 2.5; gLampDir = vec2(texture2D(uShade, su + vec2(e.x, 0.0)).g - texture2D(uShade, su - vec2(e.x, 0.0)).g, -(texture2D(uShade, su + vec2(0.0, e.y)).g - texture2D(uShade, su - vec2(0.0, e.y)).g)) / max(gLamp, .02); }
          }
        #endif
        vec2 g = vec2(0.0); float churn = 0.0, trench = 0.0;
        #ifdef NEAR
        vec2 fromC = abs(xz - uTrackC);
        if (max(fromC.x, fromC.y) < ${AREA / 2 - 1}.0) {
          // The groove has real depth: walk along the view ray until it meets the pressed or piled snow.
          vec3 Vt = normalize(cameraPosition - vWp); vec2 sl = Vt.xz / max(Vt.y + dot(Vt.xz, baseN.xz / baseN.y), .20), q = xz; const float TOP = .15, LOW = -.24;
          float any = 0.0; for (int i = 0; i < 6; i++) { vec4 s = textureLod(uTrack, (xz + sl * mix(TOP, LOW, float(i) / 5.0)) / ${AREA}.0, 0.0); any += s.r + s.g; }
          if (any > .002) {
            float h = TOP; const float N = 26.0; float st = (TOP - LOW) / N; q = xz + sl * TOP;
            for (int i = 0; i < 26; i++) { h -= st; q = xz + sl * h; if (h < trackH(q)) { float a = h, b = h + st; for (int k = 0; k < 5; k++) { h = (a + b) * .5; if (h < trackH(xz + sl * h)) a = h; else b = h; } q = xz + sl * h; break; } }
            vec4 tk = textureLod(uTrack, q / ${AREA}.0, 0.0); float te = .034 + camDist * .0014;
            vec2 dh = vec2(trackS(q + vec2(te, 0.)) - trackS(q - vec2(te, 0.)), trackS(q + vec2(0., te)) - trackS(q - vec2(0., te))) / (2.0 * te);
            g += clamp(dh, -1.6, 1.6); churn = tk.b; trench = tk.r;
            // Walls and ridges shade the floor, softly further away from the edge that casts.
            float h0 = trackS(q), sh = 0.0; vec2 sd = normalize(uSunDir.xz); float rise = max(uSunDir.y / length(uSunDir.xz) + dot(sd, baseN.xz / baseN.y), .16);
            for (int i = 1; i <= 14; i++) { float t = float(i) * (.012 + float(i) * .0022); sh = max(sh, (trackH(q + sd * t) - h0 - rise * t) / (.022 + t * .09) * smoothstep(.60, .22, t)); }
            gTrackSun = 1.0 - clamp(sh, 0.0, 1.0) * .90;
            // Down in the groove less sky is visible.
            float open = 0.0; for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708 + .6; open += clamp((trackH(q + vec2(cos(a), sin(a)) * .11) - h0) / .16, 0.0, 1.0); } gTrackAo = 1.0 - open * .11;
          }
        }
        #endif
        // Snow under the board is pressed smooth, with fine scrape lines, and a little darker and bluer than loose snow.
        float pressed = smoothstep(.012, .055, trench) * (1.0 - gIce);
        g += (t1.rg - .5) * mix(.22, 1.0, powder) * (1.0 - gIce * .8) * (1.0 - pressed * .75);
        g += (t2.rg - .5) * (1.0 - pressed * .6) * (powder * 1.9 + gGroom * .28 + gIce * .16);
        g += (t3.rg - .5) * (powder * 1.25 + .22);
        #ifdef NEAR
          // Wind ripples: long, thin and raking across the slope.
          vec2 rp = mat2(.86,.51,-.51,.86) * xz;
          vec4 r1 = texture2D(uDetail, rp / vec2(5.2, 21.0) + t3.a * .12);
          g += mat2(.86,-.51,.51,.86) * ((r1.rg - .5) * vec2(1.5, .4)) * powder * smoothstep(.3, .65, t3.a);
        #endif
        float cord = 0.0;
        #ifdef NEAR
          // Corduroy left by the groomer, fading out before it can shimmer.
          float p = vData.z / .10, fw = fwidth(p);
          float fade = 1.0 - smoothstep(.22, .55, fw);
          float wear = smoothstep(.25, .6, t2.a * .7 + t2.b * .5);
          cord = cos(p * 6.2831) * fade * gGroom * mix(.35, 1.0, wear) * (1.0 - smoothstep(.1, .5, churn));
          g.x += cord * .34;
          float lane = abs(fract(vData.z / 4.7 + .5) - .5) * 4.7;
          g.x += sign(fract(vData.z / 4.7 + .5) - .5) * smoothstep(.16, .04, lane) * gGroom * .35 * (1.0 - smoothstep(.05, .2, fwidth(vData.z)));
        #endif
        g += (texture2D(uDetail, xz / .9).rg - .5) * churn * .38 * (1.0 - gIce);
        wN = normalize(baseN + vec3(-g.x, 0.0, -g.y));
        float steep = 1.0 - baseN.y;
        #ifdef NEAR
          gRock = smoothstep(.34, .46, steep + (t2.b - .5) * .35 + (t1.b - .5) * .15) * max(smoothstep(60.0, 110.0, abs(vData.z)), step(2205.0, -xz.y) * step(-xz.y, 2262.0));
          gRock = max(gRock, smoothstep(.30, .62, -vData.y + (t2.b - .5) * .7 + (t1.b - .5) * .25) * smoothstep(.16, .34, steep + (t1.b - .5) * .2));
        #else
          vec4 t4 = texture2D(uDetail, vWp.xz / 900.0), t5 = texture2D(uDetail, vec2(vWp.x + vWp.z, vWp.y * 2.0) / 420.0);
          wN = normalize(baseN + vec3(-(t4.r - .5) - (t5.r - .5) * .7, 0.0, -(t4.g - .5) - (t5.g - .5) * .7) * .85);
          gRock = smoothstep(.23, .36, steep + (t5.b - .5) * .42 + (t4.b - .5) * .3);
        #endif
        vec3 alb = mix(vec3(.90,.915,.94), vec3(.80,.835,.885), gGroom);
        alb *= 1.0 - .05 * powder * (1.0 - t1.b) - .05 * max(-cord, 0.0);
        vec3 iceC = mix(vec3(.30,.47,.60), vec3(.56,.71,.80), smoothstep(.3, .75, t2.b * .6 + t3.a * .5));
        alb = mix(alb, iceC, gIce);
        alb = mix(alb, vec3(.10,.095,.10) * (.6 + t2.b), gRock);
        #ifdef NEAR
          if (gRock > .01) {
            // Bare rock, seen from the side it faces: big weathered faces, cracks, thin snowy ledges, a little lichen.
            float ax = smoothstep(.35, .65, abs(baseN.x) / (abs(baseN.x) + abs(baseN.z) + 1e-4)); vec2 rp = vec2(mix(vWp.x, vWp.z, step(.5, ax)), vWp.y); rp += (texture2D(uDetail, rp / 19.0).rg - .5) * 3.2;
            vec4 a1 = texture2D(uDetail, rp / vec2(17.0, 13.0)), a2 = texture2D(uDetail, rp.yx / vec2(5.3, 6.1) + .3), a3 = texture2D(uDetail, rp / 1.9);
            float layer = texture2D(uDetail, vec2(rp.x / 46.0, (rp.y + rp.x * .22) / 5.5)).b, crackv = min(abs(a1.a - .5), abs(a2.a - .5) * 1.3), split = 1.0 - smoothstep(.0, .055, crackv);
            vec3 rc = mix(vec3(.085,.080,.084), vec3(.245,.222,.205), smoothstep(.32, .70, a1.b * .55 + a2.b * .45)); rc = mix(rc, vec3(.215,.165,.125), smoothstep(.55, .75, layer) * .5); rc *= (.55 + a3.b * .9) * (1.0 - split * .62);
            float ledge = smoothstep(.56, .66, baseN.y * .55 + layer * .42 + a2.b * .26 - .06);
            alb = mix(alb, mix(rc, vec3(.86,.89,.93), ledge), gRock); wN = normalize(wN + (vec3(a2.r - .5, (layer - .5) * .8, a2.g - .5) * 1.5 + (a3.rgb - .5) * .8 + vec3(a1.r - .5, 0.0, a1.g - .5) * 1.4) * gRock * (1.0 - ledge * .7)); }
        #endif
        alb *= mix(vec3(1.0), vec3(.74,.82,.93), pressed * (.8 + .2 * t2.b)) * mix(vec3(.80,.90,1.0), vec3(1.0), gTrackAo) * gTrackAo;
        alb = mix(alb, vec3(.86,.90,.95), gIce * churn * .5);
        diffuseColor.rgb = alb;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.80, .76, gGroom), .27 + t1.b * .16, gIce); roughnessFactor = mix(roughnessFactor, .9, gRock);`)
      .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);`)
      .replace('#include <lights_fragment_begin>', sunLights('vData.w * gTrackSun * gShade'))
      .replace('#include <opaque_fragment>', /* glsl */`
        vec3 V = normalize(cameraPosition - vWp);
        float ndl = dot(wN, uSunDir), snowy = (1.0 - gRock) * (1.0 - gIce);
        // Light that enters the snow and comes back out: softens the edge between sun and shade.
        outgoingLight += diffuseColor.rgb * uSunCol * uScat * smoothstep(-.35, .25, ndl) * (1.0 - smoothstep(.1, .7, ndl)) * .22 * snowy * vData.w * gTrackSun * gShade;
        outgoingLight += skyGrad(-V) * pow(max(dot(-V, uSunDir), 0.0), 4.0) * .06 * snowy * vData.w * gShade;
        // In the shade the sky still lights one side of every ripple more than the other.
        #ifdef NEAR
          outgoingLight *= 1.0 + clamp(dot(g, vec2(.45, -.65)), -.5, .5) * .42 * snowy * (1.0 - vData.w * gShade) * (1.0 - smoothstep(60.0, 200.0, camDist));
        #endif
        // Pools of lamplight, raking across the texture of the snow.
        if (gLamp > .003) { vec3 ll = normalize(vec3(gLampDir * 7.0, 1.0).xzy); outgoingLight += diffuseColor.rgb * uLampCol * gLamp * mix(.35, 1.15, clamp(dot(wN, ll), 0.0, 1.0)) * mix(1.0, .75, clamp(trench * 6.0, 0.0, 1.0)); }
        // Ice mirrors the sky.
        vec3 R = reflect(-V, wN); R.y = abs(R.y);
        float fr = .04 + .96 * pow(1.0 - max(dot(wN, V), 0.0), 5.0);
        outgoingLight += min(skyGrad(R), vec3(1.25, 1.05, .95)) * fr * .70 * gIce;
        #ifdef NEAR
          if (camDist < 70.0) {
            vec3 H = normalize(V + uSunDir);
            float lv = max(log2(camDist / 3.0), 0.0), lf = floor(lv), f = lv - lf;
            float c0 = .022 * exp2(lf);
            float gl = glints(xz, c0, H, lf) * (1.0 - f) + glints(xz, c0 * 2.0, H, lf + 1.0) * f;
            outgoingLight += (uSunCol * vec3(1.0,1.2,1.5) * vData.w * gShade + uLampCol * gLamp * .4) * gl * 16.0 * (1.0 - uStorm) * snowy * (1.0 - pressed * .85) * smoothstep(70.0, 25.0, camDist) * mix(.6, 1.0, powder);
          }
        #endif
        #include <opaque_fragment>
        gl_FragColor.rgb = haze(gl_FragColor.rgb, vWp, cameraPosition);`);
  };
  return m;
}
