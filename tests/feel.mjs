// Rides the slope by script and prints how the carving behaves. Run: node tests/feel.mjs
import { createServer } from 'vite';
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { Physics, FEEL } = await s.ssrLoadModule('/src/rider/physics.ts');
const m = await s.ssrLoadModule('/src/world/mountain.ts');
const deg = r => +(r * 57.3).toFixed(0), f1 = v => +v.toFixed(1);
function ride(name, drive, max = 240) {
  const p = new Physics(); p.v.z = -3.2;
  let t = 0, top = 0, air = 0, hops = 0, was = true, slip = 0, lean = 0, minV = 99, bad = false, maxU = 0;
  for (; t < max && -p.p.z < m.RUN - 60; t += 1 / 120) {
    p.step({ steer: 0, tuck: 0, brake: 0, jump: 0, ...drive(p, t) });
    if (p.crashed) p.recover(); top = Math.max(top, p.speed); if (!p.grounded) air += 1 / 120; if (was && !p.grounded) hops++; was = p.grounded;
    slip = Math.max(slip, Math.abs(p.slip)); lean = Math.max(lean, Math.abs(p.lean));
    if (-p.p.z > 300) minV = Math.min(minV, p.speed); maxU = Math.max(maxU, Math.abs(p.p.x - m.centre(-p.p.z)));
    if (![p.p.x, p.p.y, p.v.x, p.yaw, p.lean].every(Number.isFinite)) { bad = true; break; }
  }
  console.log(name.padEnd(22), { secs: f1(t), reached: f1(-p.p.z), topKmh: f1(top * 3.6), minKmhAfter300: f1(minV * 3.6), hops, airSecs: f1(air), maxSlip: deg(slip), maxLean: deg(lean), maxFromCentre: f1(maxU), bad });
}
const follow = (gain, extra = {}) => p => { // steer along the groomed strip
  const d = -p.p.z, tx = m.groomCentre(d + 14 + p.speed) - p.p.x, a = Math.atan2(tx, 14 + p.speed) - Math.atan2(p.v.x, -p.v.z || 1e-6);
  return { steer: Math.max(-1, Math.min(1, a * gain)), ...extra };
};
ride('hands off', () => ({}));
ride('follow groomed', follow(3));
ride('follow + tuck', follow(3, { tuck: 1 }));
ride('linked carves', (p, t) => { const b = follow(1)(p).steer; return { steer: Math.max(-1, Math.min(1, Math.sin(t * 2.1) * .9 + b)) }; });
ride('mash random', (p, t) => { const k = Math.floor(t * 3); const h = Math.sin(k * 12.9898) * 43758.5453; const r = h - Math.floor(h); return { steer: r < .33 ? -1 : r < .66 ? 0 : 1, tuck: (k >> 2) & 1, brake: r > .9 ? 1 : 0 }; });

// Isolated: hold a full carve for 1.2 s from 60 km/h, and brake from 60 km/h, on each snow type.
const spots = { powder: [m.groomCentre(450) + 34, 450], groom: [m.groomCentre(450), 450], ice: [m.groomCentre(700) - 6, 700] };
for (const [k, [x, d]] of Object.entries(spots)) {
  const mk = () => { const p = new Physics(); p.p = { x, y: m.height(x, -d), z: -d }; const a = Math.atan2(m.groomCentre(d + 10) - m.groomCentre(d), 10); p.yaw = a; p.v = { x: Math.sin(a) * 16.7, y: -5, z: -Math.cos(a) * 16.7 }; return p; };
  const c = mk(), a0 = Math.atan2(c.v.x, -c.v.z); let sl = 0, t50 = 0;
  for (let i = 0; i < 144; i++) { c.step({ steer: 1, tuck: 0, brake: 0, jump: 0 }); sl = Math.max(sl, Math.abs(c.slip)); if (!t50 && Math.abs(c.lean) > .5 * FEEL[k].lean) t50 = i / 120; }
  const b = mk(); let tb = 0, d0 = b.p.z; b.speed = 16; while (b.speed > 1.5 && tb < 12) { b.step({ steer: 0, tuck: 0, brake: 1, jump: 0 }); tb += 1 / 120; }
  console.log(k.padEnd(8), 'carve 1.2s:', { turned: deg(Math.atan2(c.v.x, -c.v.z) - a0), lean: deg(c.lean), slip: deg(sl), kmh: f1(c.speed * 3.6), halfLeanAt: +t50.toFixed(2) }, 'brake:', { secs: f1(tb), metres: f1(d0 - b.p.z) });
}
await s.close(); process.exit(0);
