// Runs small scripts in the game and saves pictures. Needs the dev server.
// PHONE=1 pretends to be a phone. node tests/look.mjs <out folder> [WxH] "name=javascript" ...
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [out, size, ...shots] = process.argv.slice(2), [w, h] = size.split('x'), port = 9400 + (process.pid % 90); mkdirSync(out, { recursive: true });
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const child = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`, '--no-first-run', '--force_high_performance_gpu', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let ws;
const stop = setTimeout(() => { console.log('TIMED OUT'); child.kill(); process.exit(1); }, 100000);
try {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
  ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); if (m.method === 'Runtime.exceptionThrown') console.log('  EXCEPTION', m.params.exceptionDetails.exception?.description?.slice(0, 600)); if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.log('  ', m.params.type, m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 900)); };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) console.log('  THROWN', r.exceptionDetails.exception?.description?.slice(0, 400)); return r.result.value; };
  await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', process.env.PHONE ? { width: +w, height: +h, deviceScaleFactor: 2, mobile: true, screenWidth: +w, screenHeight: +h } : { width: +w, height: +h, deviceScaleFactor: 1, mobile: false }); if (process.env.PHONE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await send('Page.navigate', { url: 'http://localhost:5178/' });
  for (let i = 0; i < 200 && !(await js('window.game?.loadMs && !!window.go')); i++) await sleep(200);
  console.log('loadMs', await js('game.loadMs'), JSON.stringify(await js('game.phases')));
  const r0 = Date.now(); await js('game.world.ready'); console.log('rest of mountain after', Date.now() - r0, 'ms'); await js('begin()'); await sleep(1300);
  for (const s of shots) { const k = s.indexOf('='), r = await js(s.slice(k + 1)); await sleep(60); console.log(s.slice(0, k), JSON.stringify(r)); writeFileSync(join(out, s.slice(0, k) + '.jpg'), Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 })).result.data, 'base64')); }
  await send('Browser.close');
} finally { clearTimeout(stop); ws?.close(); child.kill(); }
process.exit(0);
