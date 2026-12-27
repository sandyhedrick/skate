// Scripted riding used only while developing: go(distance, carve amount) and so on.
import type { Physics } from './rider/physics';
import { centre, groomCentre, height, kickers } from './world/mountain';
export function devTools(game: any, THREE: any) {
  const aim = (p: Physics, x: number, L: number) => Math.atan2(x - p.p.x, L) - Math.atan2(p.v.x, -p.v.z || 1e-6), lim = (v: number) => Math.max(-1, Math.min(1, v));
  const drv = (amp = 0.7, off = 0, ex = {}) => { let T = 0; return (p: Physics) => { T += 1 / 60; const d = -p.p.z, L = 14 + p.speed; return { steer: lim(Math.sin(T * 2.1) * amp + aim(p, (d < 230 ? centre(d + L) : groomCentre(d + L)) + off, L) * 2), ...ex }; }; };
  const go = (d: number, amp = 0, off = 0, ex = {}) => { const f = drv(amp, off, ex); for (let n = 0; -game.phys.p.z < d && n < 300; n++) game.run(0.25, f); return Math.round(-game.phys.p.z); };
  /** Drops the rider in `back` metres before a jump at `speed` and rides at it. air(p, t) gives the keys once flying. */
  const jump = (d: number, u: number, speed = 18, air: (p: Physics, t: number) => object = () => ({}), secs = 3, back = 45, pop = true) => {
    const k = kickers.find(q => q.d === d && q.u === u)!, p: Physics = game.phys, a = Math.atan2(k.sin, k.cos), x = k.x - k.sin * back, z = -(k.d - k.cos * back); game.restart(); game.run(0.02, () => ({})); game.events.length = 0;
    (p as any).place(x, z, a, speed); let was = false; game.snap();
    let done = false;
    for (let i = 0; i < 900 && !done; i++) game.run(1 / 60, (q: Physics) => {
      const s = (q.p.x - k.x) * k.sin + (-q.p.z - k.d) * k.cos; if (!q.grounded && s > -1.5) was = true; if (was) { done = true; return air(q, 0); }
      const L = 12, tx = k.x + k.sin * (s + L); return { steer: lim(aim(q, tx, L * k.cos) * 3), jump: pop && s < -q.speed * 0.03 ? 1 : 0 };
    });
    let t = 0; for (; t < secs; t += 1 / 60) game.run(1 / 60, (q: Physics) => air(q, t)); return { d: Math.round(-p.p.z), hang: +p.hang.toFixed(2), left: +p.left.toFixed(2), kmh: Math.round(p.speed * 3.6), ev: game.events.map((e: any) => e.type + (e.trick ? ':' + e.trick.name + ':' + e.quality + ':' + e.impact.toFixed(1) + ':' + e.trick.air.toFixed(2) : '') + (e.why ?? '') + (e.metres ? e.style + e.metres.toFixed(1) : '')) };
  };
  /** Look at any place: at(d, metres right, height, look ahead, look height) */
  const at = (d: number, u = 0, h = 6, ahead = 60, up = 0, fov = 60, side = 0) => {
    game.pause(true); const x = centre(d) + u, x2 = centre(d + ahead) + u + side; game.lod(d);
    game.cam.position.set(x, height(x, -d) + h, -d); game.cam.lookAt(new THREE.Vector3(x2, height(x2, -d - ahead) + up, -d - ahead)); game.cam.fov = fov; game.cam.updateProjectionMatrix(); game.composer.render();
  };
  /** Starts riding at any spot, straight down the run. */
  const put = (d: number, u = 0, speed = 15) => { game.restart(); game.run(0.02, () => ({})); const x = centre(d) + u; game.phys.place(x, -d, Math.atan2(centre(d + 8) + u - x, 8), speed); game.snap(); game.events.length = 0; };
  Object.assign(window, { put, drv, go, jump, at, begin: () => { game.pause(true); game.restart(); } });
}
