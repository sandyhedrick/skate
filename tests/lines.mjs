// Rides the whole mountain by script on different lines and counts jumps, falls and time. Run: node tests/lines.mjs
import { createServer } from 'vite';
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { Physics } = await s.ssrLoadModule('/src/rider/physics.ts'), m = await s.ssrLoadModule('/src/world/mountain.ts');
const f1 = v => +v.toFixed(1), lim = v => Math.max(-1, Math.min(1, v));
const to = (p, x, L) => lim((Math.atan2(x - p.p.x, L) - Math.atan2(p.v.x, -p.v.z || 1e-6)) * 2.5);
const zones = Object.entries(m.ZONE).sort((a, b) => a[1] - b[1]), zoneAt = d => zones.filter(z => d >= z[1]).pop()?.[0] ?? 'peak';
export function ride(name, drive, quiet) {
  const p = new Physics(); p.v.z = -5.5; let t = 0, top = 0, bad = false, stuck = 0, lastD = 0; const falls = [], jumps = [], ev = {}, split = {};
  for (; t < 700 && !(p.finished && p.speed < 1); t += 1 / 120) {
    p.step({ steer: 0, tuck: 0, brake: 0, jump: 0, ...drive(p, t) }); top = Math.max(top, p.speed);
    for (const e of p.events.splice(0)) { ev[e.type] = (ev[e.type] ?? 0) + 1; if (e.type === 'land') { ev[e.quality] = (ev[e.quality] ?? 0) + 1; jumps.push([Math.round(-p.p.z), f1(e.trick.air), f1(e.impact), e.quality[0], e.trick.name]); } if (e.type === 'crash') falls.push(`${zoneAt(-p.p.z)}@${Math.round(-p.p.z)}:${e.why}`); }
    if (p.crashed) { t += 2.5; p.recover(); }
    split[zoneAt(-p.p.z)] = (split[zoneAt(-p.p.z)] ?? 0) + 1 / 120;
    if (![p.p.x, p.p.y, p.v.x, p.yaw, p.lean, p.flip].every(Number.isFinite)) { bad = true; break; }
    if (p.speed < 0.6 && !p.finished) { stuck += 1 / 120; if (stuck > 6) { console.log('  STUCK', name, Math.round(-p.p.z), 'u', f1(p.p.x - m.centre(-p.p.z)), p.surf); break; } } else stuck = 0;
  }
  if (!quiet) { console.log(name.padEnd(16), 'secs', f1(t), 'end', f1(-p.p.z), 'top', f1(top * 3.6), JSON.stringify(ev), 'NaN', bad); if (falls.length) console.log('   falls', falls.join(' ')); console.log('   air', jumps.filter(j => j[1] > .7).map(j => j.join('/')).join('  ')); console.log('   zones', Object.entries(split).map(([k, v]) => k + ' ' + Math.round(v)).join(', ')); }
  return { t, falls, bad, d: -p.p.z };
}
const safe = (ex = {}) => p => { const d = -p.p.z, L = 12 + p.speed * .9; return { steer: to(p, d < 230 ? m.centre(d + L) : m.groomCentre(d + L), L), ...ex }; };
const hid = (ex = {}) => p => { const d = -p.p.z, L = 12 + p.speed * .7; return { steer: to(p, d > 1330 && d < 2330 ? m.hiddenCentre(Math.min(d + L, 2228)) : d < 230 ? m.centre(d + L) : m.groomCentre(d + L), L), ...ex }; };
const fast = p => { const d = -p.p.z, L = 12 + p.speed * .9; return { steer: to(p, m.centre(d + L), L), tuck: 1 }; };
if (!process.argv[2]) {
  ride('safe', safe()); ride('safe + tuck', safe({ tuck: 1 }));
  ride('safe carving', (p, t) => ({ steer: lim(safe()(p).steer * .6 + Math.sin(t * 2.2) * .8) }));
  ride('straight fast', fast); ride('hidden', hid()); ride('hidden + tuck', hid({ tuck: 1 }));
  ride('hands off', () => ({})); ride('only tuck', () => ({ tuck: 1 }));
  let worst = 0, falls = 0, bad = 0, n = 40, T = 0; const why = {}, ends = [];
  for (let k = 0; k < n; k++) { let r = 7 + k * 131; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647); let c = {}, next = 0; const o = ride('random', (p, t) => { if (t >= next) { next = t + .15 + rnd() * .8; c = { steer: rnd() < .35 ? 0 : rnd() < .5 ? -1 : 1, tuck: rnd() < .4 ? 1 : 0, brake: rnd() < .1 ? 1 : 0, jump: rnd() < .3 ? 1 : 0 }; } return c; }, true); worst = Math.max(worst, o.t); falls += o.falls.length; for (const x of o.falls) { const w = x.split(':')[1]; why[w] = (why[w] ?? 0) + 1; } ends.push(Math.round(o.d)); bad += o.bad; T += o.t; }
  console.log('random keys x' + n, { broken: bad, longest: f1(worst), average: f1(T / n), fallsPerRun: f1(falls / n), why, shortest: Math.min(...ends) });
}
await s.close(); process.exit(0);
