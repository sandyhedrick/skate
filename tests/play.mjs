// Plays in real time with real key presses, then forces a graphics reset to check recovery.
// Needs the dev server. node tests/play.mjs [low|high] [seconds]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [gpu = 'low', secs = '32'] = process.argv.slice(2), port = gpu === 'low' ? 9351 : 9352;
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const child = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`, '--no-first-run', gpu === 'low' ? '--force_low_power_gpu' : '--force_high_performance_gpu', '--window-size=1536,864', '--force-device-scale-factor=1.25', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let ws;
try {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
  ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); if (m.method === 'Runtime.exceptionThrown') console.log('  EXCEPTION', m.params.exceptionDetails.exception?.description?.slice(0, 300)); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async x => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result.result.value;
  const key = (type, code, vk) => send('Input.dispatchKeyEvent', { type, code, key: code, windowsVirtualKeyCode: vk });
  await send('Runtime.enable'); await send('Page.navigate', { url: 'http://localhost:5178/' });
  while (!(await js('window.game?.loadMs'))) await sleep(200);
  if (process.env.LIGHT) await js(`game.light(${process.env.LIGHT})`);
  await js(`window.F=[];window.L=0;document.querySelector('#view').addEventListener('webglcontextlost',()=>L++);{let l=0;const f=t=>{F.push([t-l,game.scale]);l=t;requestAnimationFrame(f)};requestAnimationFrame(f)}`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Enter', key: 'Enter', text: '\r', windowsVirtualKeyCode: 13 }); await key('keyUp', 'Enter', 13);
  const end = Date.now() + secs * 1000; let right = true, n = 0;
  while (Date.now() < end) { const [c, v] = right ? ['ArrowRight', 39] : ['ArrowLeft', 37]; await key('keyDown', c, v); await sleep(800); await key('keyUp', c, v); await sleep(120); right = !right;
    if (++n % 4 === 0) { await key('keyDown', 'Space', 32); await sleep(380); await key('keyUp', 'Space', 32); await sleep(250); await key('keyDown', 'ArrowDown', 40); await sleep(300); await key('keyUp', 'ArrowDown', 40); } }
  console.log(gpu, await js(`(()=>{const a=F.slice(30),half=a.slice(a.length>>1).map(x=>x[0]).sort((x,y)=>x-y);return JSON.stringify({loadMs:game.loadMs,phases:game.phases,frames:a.length,resolution:game.scale.toFixed(2),settledMedianMs:+half[half.length>>1].toFixed(1),settledSlow5:+half[Math.floor(half.length*.95)].toFixed(1),metres:Math.round(-game.phys.p.z),kmh:Math.round(game.phys.speed*3.6),state:game.state,sound:game.sound?.ctx.state,events:game.events.map(e=>e.type+(e.trick?.name?':'+e.trick.name:'')+(e.why?':'+e.why:'')).join(' '),contextLosses:L})})()`));
  await js(`(async()=>{const x=game.renderer.getContext().getExtension('WEBGL_lose_context');x.loseContext();await new Promise(r=>setTimeout(r,500));x.restoreContext();await new Promise(r=>setTimeout(r,2500))})()`);
  const a = await js('-game.phys.p.z'); await sleep(700);
  console.log('after forced reset:', await js(`(()=>{const g=game;g.renderer.info.autoReset=false;g.renderer.info.reset();g.composer.render();return JSON.stringify({lost:g.renderer.getContext().isContextLost(),triangles:g.renderer.info.render.triangles,glError:g.renderer.getContext().getError(),moved:+(-g.phys.p.z-${a}).toFixed(1)})})()`));
  const { writeFileSync } = await import('node:fs'); writeFileSync(process.argv[4] ?? join(tmpdir(), 'snow-play.jpg'), Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data, 'base64'));
  await send('Browser.close');
} finally { ws?.close(); child.kill(); }
process.exit(0);
