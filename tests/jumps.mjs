// Rides at every jump, crack and drop at several speeds and reports air time and landings. Run: node tests/jumps.mjs
import { createServer } from 'vite';
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { Physics } = await s.ssrLoadModule('/src/rider/physics.ts'), m = await s.ssrLoadModule('/src/world/mountain.ts');
const lim = v => Math.max(-1, Math.min(1, v));
function go(x0, d0, line, speed, secs, pop) {
  const p = new Physics(); p.place(x0, -d0, Math.atan2(line(d0 + 8) - x0, 8), speed); let air = 0, imp = 0, out = 'none';
  for (let t = 0; t < secs; t += 1 / 120) {
    const d = -p.p.z, L = 12, e = Math.atan2(line(d + L) - p.p.x, L) - Math.atan2(p.v.x, -p.v.z || 1e-6); p.step({ steer: p.grounded ? lim(e * 3) : 0, tuck: 0, brake: 0, jump: pop && d < pop - p.speed * .03 && p.grounded ? 1 : 0 });
    for (const q of p.events.splice(0)) { if (q.type === 'land' && q.trick.air > air) { air = q.trick.air; imp = q.impact; out = q.quality; } if (q.type === 'crash') return `FALL ${q.why}@${Math.round(-p.p.z - (pop || d0))}`; if (q.type === 'rail') out = 'rail'; }
  }
  return out === 'none' ? '-' : `${out} ${air.toFixed(1)}s/${imp.toFixed(0)}`;
}
for (const k of m.kickers) { const line = d => k.x + (d - k.d) * k.sin / k.cos, b = 38; console.log(String(k.d).padEnd(6), String(k.u).padEnd(4), k.flat ? 'jump' : 'ramp', [13, 19, 26].map(v => [0, k.d].map(j => go(line(k.d - b), k.d - b, line, v, 6, j)).join(' | ')).join('   ||   ')); }
for (const c of m.CRACKS) console.log('crack', c.d, [6, 11, 16, 22].map(v => go(m.riverCentre(c.d - 25), c.d - 25, m.riverCentre, v, 3.5, 0)).join(' | '), ' bridge:', go(m.groomCentre(c.d - 25), c.d - 25, m.groomCentre, 12, 4, 0));
for (const [d, o] of [[3352, 22], [3352, -22], [3508, 22], [3508, -24], [3668, 24], [3668, -24], [4062, 14], [4272, -14]]) { const line = q => m.groomCentre(q) + o; console.log('drop', d, o, [10, 16, 23].map(v => go(line(d - 40), d - 40, line, v, 6, 0)).join(' | ')); }
await s.close(); process.exit(0);
