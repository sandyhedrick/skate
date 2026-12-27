// Serves the finished build from a sub-folder, like GitHub Pages does, and times it until the menu is up. Run "npm run build" first.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css' }, asked = [];
const srv = createServer((q, r) => { const u = q.url.split('?')[0]; asked.push(u); const f = join('dist', u.replace(/^\/my-game\//, '') || 'index.html'); if (!u.startsWith('/my-game/') || u.includes('..') || !existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(5190, '127.0.0.1');
const exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync), sleep = ms => new Promise(r => setTimeout(r, ms));
for (const gpu of ['low_power', 'high_performance']) {
  const port = gpu === 'low_power' ? 9371 : 9372, child = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`, '--no-first-run', `--force_${gpu}_gpu`, '--window-size=1536,864', 'about:blank'], { stdio: 'ignore' });
  try {
    let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r)); let id = 0, errors = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); if (m.method === 'Runtime.exceptionThrown' || (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')) { errors++; console.log(JSON.stringify(m.params).slice(0, 300)); } };
    const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }), js = async x => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result.result.value;
    await send('Runtime.enable'); await send('Log.enable'); await send('Page.navigate', { url: 'http://127.0.0.1:5190/my-game/' }); let ms = 0; for (let i = 0; i < 300 && !ms; i++) { await sleep(50); if ((await js("document.body?.dataset.state")) === 'menu') ms = Math.round(await js('performance.now()')); }
    await sleep(1200); await js("document.querySelector('#goFree').click()"); await sleep(2500); console.log(gpu, 'menu after', ms, 'ms; riding at', await js("document.querySelector('#speed b').textContent"), 'km/h; errors', errors, '; test hooks left in:', await js('!!window.game')); await send('Browser.close');
  } finally { child.kill(); }
}
console.log('files asked for:', new Set(asked).size, 'outside the game:', asked.filter(u => !u.startsWith('/my-game/')).length); srv.close(); process.exit(0);
