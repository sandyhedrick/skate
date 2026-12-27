// Times of day and weather. One place that decides every colour of light in the game.
import * as THREE from 'three';
import { setSun } from './mountain';
import { SUN_COLOR, sunDir, worldUniforms } from './sky';

export type Day = 'sunrise' | 'noon' | 'sunset' | 'night';
export type Weather = 'clear' | 'snow' | 'storm';
export const DAYS: Day[] = ['sunrise', 'noon', 'sunset', 'night'];
export const WEATHERS: Weather[] = ['clear', 'snow', 'storm'];
type C = [number, number, number];
interface Look { el: number; az: number; sun: C; power: number; up: C; down: C; fill: number; expo: number; horA: C; horB: C; midA: C; midB: C; zen: C; glow: C; disc: C; cloudA: C; cloudB: C; scat: C; bounce: C; lit: C; shade: C; fog: C; night: number }
const LOOKS: Record<Day, Look> = {
  sunrise: { el: 13, az: -42, sun: [1, .7, .44], power: 4.6, up: [.30, .48, 1], down: [.36, .40, .62], fill: 1.15, expo: .70, horA: [.40, .44, .68], horB: [1.05, .62, .42], midA: [.17, .31, .66], midB: [.55, .55, .70], zen: [.045, .145, .42], glow: [.28, .146, .062], disc: [1, .8, .55], cloudA: [.62, .60, .80], cloudB: [1.5, .86, .58], scat: [1, .62, .55], bounce: [.50, .50, .62], lit: [1.62, 1.17, .97], shade: [.62, .57, .72], fog: [.50, .50, .60], night: 0 },
  noon: { el: 46, az: -32, sun: [1, .94, .84], power: 3.3, up: [.34, .55, 1], down: [.46, .52, .64], fill: 1.05, expo: .60, horA: [.50, .68, .95], horB: [.66, .80, .98], midA: [.17, .37, .80], midB: [.27, .48, .86], zen: [.035, .14, .47], glow: [.22, .20, .16], disc: [1, .95, .85], cloudA: [.80, .87, 1], cloudB: [1.25, 1.22, 1.18], scat: [.55, .60, .68], bounce: [.62, .68, .80], lit: [1.50, 1.45, 1.40], shade: [.60, .70, .90], fog: [.56, .64, .76], night: 0 },
  sunset: { el: 10, az: 46, sun: [1, .50, .22], power: 4.8, up: [.32, .42, .92], down: [.40, .36, .54], fill: 1.05, expo: .74, horA: [.33, .28, .52], horB: [1.22, .47, .22], midA: [.14, .19, .48], midB: [.62, .43, .50], zen: [.035, .075, .28], glow: [.34, .12, .04], disc: [1, .62, .32], cloudA: [.50, .36, .58], cloudB: [1.6, .62, .36], scat: [1, .54, .46], bounce: [.48, .42, .58], lit: [1.62, .98, .74], shade: [.52, .46, .68], fog: [.44, .36, .47], night: 0 },
  night: { el: 36, az: -36, sun: [.52, .68, 1], power: .80, up: [.20, .32, .72], down: [.12, .16, .30], fill: .50, expo: .95, horA: [.030, .050, .115], horB: [.060, .090, .185], midA: [.014, .030, .082], midB: [.028, .050, .125], zen: [.005, .011, .036], glow: [.030, .042, .075], disc: [.55, .66, .85], cloudA: [.030, .042, .080], cloudB: [.13, .17, .27], scat: [.4, .5, .8], bounce: [.060, .085, .150], lit: [.36, .44, .62], shade: [.10, .135, .24], fog: [.050, .072, .125], night: 1 },
};
const RAD = Math.PI / 180, U = worldUniforms;
const dirOf = (l: Look, o = new THREE.Vector3()) => o.set(Math.sin(l.az * RAD) * Math.cos(l.el * RAD), Math.sin(l.el * RAD), -Math.cos(l.az * RAD) * Math.cos(l.el * RAD));
/** Tells the mountain (and through it the workers) where the sun stands. */
export function aimSun(d: Day) { const v = dirOf(LOOKS[d]); setSun(v.x, v.y, v.z); }

/** Blends light and weather smoothly, so choosing a time in the menu makes the sun travel. */
export class Sky {
  private to: Look = LOOKS.sunrise; private cur: Look = structuredClone(LOOKS.sunrise); private storm = 0; private wantStorm = 0; private wantFall = 0;
  fall = 0; moving = 0; weather: Weather = 'clear';
  constructor(private sun: THREE.DirectionalLight, private hemi: THREE.HemisphereLight, private gl: THREE.WebGLRenderer) {}
  set(d: Day, w: Weather, now = false) {
    this.to = LOOKS[d]; this.weather = w; this.wantStorm = w === 'storm' ? 1 : w === 'snow' ? 0.16 : 0; this.wantFall = w === 'storm' ? 1 : w === 'snow' ? 0.34 : 0; this.moving = 1;
    if (now) this.update(0, true);
  }
  update(dt: number, now = false) {
    const k = now ? 1 : 1 - Math.exp(-dt * 2.6), c = this.cur as any, t = this.to as any;
    this.storm += (this.wantStorm - this.storm) * k; this.fall += (this.wantFall - this.fall) * k; this.moving *= 1 - k;
    for (const key in t) if (Array.isArray(t[key])) for (let i = 0; i < 3; i++) c[key][i] += (t[key][i] - c[key][i]) * k; else c[key] += (t[key] - c[key]) * k;
    const L = this.cur, s = this.storm, dim = 1 - 0.86 * s, set = (u: { value: THREE.Color }, a: C, m = 1) => u.value.setRGB(a[0] * m, a[1] * m, a[2] * m);
    dirOf(L, sunDir);
    this.sun.color.setRGB(...L.sun); this.sun.intensity = L.power * dim; SUN_COLOR.setRGB(...L.sun).multiplyScalar((L.power / 4.6) * dim);
    const g = (a: C, i: number) => a[i] + ((a[0] + a[1] + a[2]) / 3 * 1.25 - a[i]) * s * 0.75;        // cloud light is grey
    this.hemi.color.setRGB(g(L.up, 0), g(L.up, 1), g(L.up, 2)); this.hemi.groundColor.setRGB(g(L.down, 0), g(L.down, 1), g(L.down, 2)); this.hemi.intensity = L.fill * (1 + 0.9 * s);
    this.gl.toneMappingExposure = L.expo;
    set(U.uHorA, L.horA); set(U.uHorB, L.horB); set(U.uMidA, L.midA); set(U.uMidB, L.midB); set(U.uZen, L.zen); set(U.uGlow, L.glow); set(U.uDisc, L.disc, 1 - s); set(U.uCloudA, L.cloudA); set(U.uCloudB, L.cloudB);
    set(U.uScat, L.scat); set(U.uBounce, L.bounce, 1 + 0.35 * s); set(U.uLit, L.lit, 1 - 0.35 * s); set(U.uDark, L.shade, 1 + 0.25 * s); set(U.uFogCol, L.fog);
    U.uNight.value = L.night; U.uStorm.value = s; U.uFogK.value = 0.0085 * Math.max(0, s - 0.1) + 0.0006 * s;
  }
}
