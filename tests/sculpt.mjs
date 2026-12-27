// Times the rider sculpting per part. Run: node tests/sculpt.mjs [fine]
import { createServer } from 'vite';
const s = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
let out; globalThis.self = { postMessage: o => (out = o) };
await s.ssrLoadModule('/src/rider/sculpt.worker.ts'); const P = await s.ssrLoadModule('/src/rider/pose.ts'), T = await s.ssrLoadModule('three');
const rest = P.solve(P.NEUTRAL), frames = {};
for (const b of P.BONES) { const e = new T.Matrix4().makeRotationFromQuaternion(rest[b].q).elements; frames[b] = { o: rest[b].p.toArray(), r: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]] }; }
for (const part of ['jacket', 'pants', 'head', 'glove', 'boot']) {
  const t = performance.now(); self.onmessage({ data: { part, frames, len: { THIGH: P.THIGH, SHIN: P.SHIN, UPPER: P.UPPER, FORE: P.FORE }, order: [...P.BONES], fine: +(process.argv[2] ?? 1) } });
  console.log(part, Math.round(performance.now() - t) + 'ms', Object.entries(out).map(([k, m]) => `${k}:${m.idx.length / 3} tris nan=${m.pos.some(v => !Number.isFinite(v)) || m.nor.some(v => !Number.isFinite(v))}`).join(' '));
}
await s.close(); process.exit(0);
