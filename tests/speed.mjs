// Measures frame cost in a real browser. Needs the dev server running.
// node tests/speed.mjs [low|high] [width] [height] [dpr]   low = built-in graphics, high = NVIDIA
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [gpu = 'low', w = '1536', h = '864', dpr = '1.25', port = gpu === 'low' ? '9341' : '9342'] = process.argv.slice(2);
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const child = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`, '--no-first-run',
  gpu === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu', `--window-size=${w},${h}`, `--force-device-scale-factor=${dpr}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws; try {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
  ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
  let id = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); const x = m.params; if (m.method === 'Log.entryAdded') console.log('  log:', x.entry.level, x.entry.text.slice(0, 300)); if (m.method === 'Runtime.consoleAPICalled' && x.type !== 'debug') console.log('  console:', x.type, x.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)); };
  const send = (method, params) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Log.enable', {}); await send('Runtime.enable', {});
  await send('Page.navigate', { url: 'http://localhost:5178/' });
  const expression = `(async()=>{ while(!window.game?.loadMs||!window.put) await new Promise(r=>setTimeout(r,100));
    const g=game,gl=g.renderer.getContext(),px=new Uint8Array(4),out={};
    const e=gl.getExtension('WEBGL_debug_renderer_info'); out.start={scale:g.scale,lite:g.lite};out.gpu=gl.getParameter(e.UNMASKED_RENDERER_WEBGL); out.loadMs=g.loadMs; out.phases=g.phases; out.pixels=gl.drawingBufferWidth+'x'+gl.drawingBufferHeight;
    g.renderer.domElement.addEventListener('webglcontextlost',e=>console.error('CONTEXT LOST: '+(e.statusMessage||'no reason given')+' at '+Math.round(-g.phys.p.z)+' m, frame '+g.renderer.info.render.frame));
    const M=await import('/src/world/mountain.ts');
    let T=0; const f=p=>{T+=1/60;const d=-p.p.z,L=14+p.speed,a=Math.atan2(M.groomCentre(d+L)-p.p.x,L)-Math.atan2(p.v.x,-p.v.z||1e-6);return{steer:Math.max(-1,Math.min(1,a*2+Math.sin(T*2.1)*.95))}};
    for(const [n,at] of [['peak',5],['bowl',450],['forest',1050],['gully',1700],['cliffs',2180],['park',2650],['glades',3500],['gorge',4150],['ridge',4700],['chute',5100],['village',5560]]){ if(at>5) put(at,0,16);
      const ts=[]; for(let i=0;i<50;i++){const t=performance.now(); g.run(1/60,f); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); ts.push(performance.now()-t)} ts.sort((a,b)=>a-b); out[n]={ms:+ts[25].toFixed(1),slow:+ts[47].toFixed(1)}; }
    // Take turns frame by frame, so other programs running affect every variant equally.
    const T2=await import('/src/world/tracks.ts'),far=new Float32Array(2),sets={full(){},noSpray(){g.spray.mesh.visible=false},noRider(){g.rider.root.visible=false},noTrackShader(){T2.trackUniforms.uTrackC.value.set(1e6,1e6)}},ab={};
    for(let i=0;i<30;i++)for(const k in sets){(i%30==0||g.phys.crashed)&&put(1000,0,15);g.run(1/60,f);const c=T2.trackUniforms.uTrackC.value.clone();sets[k]();const t=performance.now();g.composer.render();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);(ab[k]??=[]).push(performance.now()-t);g.spray.mesh.visible=g.rider.root.visible=true;T2.trackUniforms.uTrackC.value.copy(c)}
    out.fair={};for(const k in ab){ab[k].sort((a,b)=>a-b);out.fair[k]=+ab[k][10].toFixed(1)}
    for(const s of [.8,.64,.55]){g.setScale(s);const ts=[];for(let i=0;i<40;i++){const t=performance.now();g.run(1/60,f);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);ts.push(performance.now()-t)}ts.sort((a,b)=>a-b);out['scale'+s]=+ts[20].toFixed(1)} g.renderer.info.autoReset=false; g.renderer.info.reset(); g.composer.render(); out.tris=g.renderer.info.render.triangles; out.calls=g.renderer.info.render.calls; out.contextLost=gl.isContextLost(); return out })()`;
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  console.log(gpu, JSON.stringify(r.result.result.value ?? r.result));
  await send('Browser.close');
} finally { ws?.close(); child.kill(); }
process.exit(0);
