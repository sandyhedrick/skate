// Uses the whole game like a player would: taps, keys, gamepad, pause, a complete run, replay, saving. Needs the dev server.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const phone = process.argv[2] === 'phone', port = phone ? 9361 : 9362, exe = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const child = spawn(exe, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'snow-'))}`, '--no-first-run', '--force_high_performance_gpu', '--window-size=1280,720', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let ws, bad = 0; const stop = setTimeout(() => { console.log('TIMED OUT'); child.kill(); process.exit(1); }, 110000);
const ok = (name, v, note = '') => { if (!v) bad++; console.log(v ? '  ok  ' : ' FAIL ', name, note); };
try {
  let tab; for (let i = 0; i < 40 && !tab; i++) { await sleep(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
  ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r)); let id = 0, errors = 0; const wait = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); if (m.method === 'Runtime.exceptionThrown' || (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')) { errors++; console.log('  ERROR', JSON.stringify(m.params).slice(0, 400)); } };
  const send = (method, params = {}) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) console.log('  THROWN', r.exceptionDetails.exception?.description); return r.result.value; };
  const key = async (code, vk, ms = 60, text) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code, windowsVirtualKeyCode: vk, text }); await sleep(ms); await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code, windowsVirtualKeyCode: vk }); await sleep(60); };
  const touch = (type, pts) => send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, i]) => ({ x, y, id: i })) });
  const spot = s => js(`(()=>{const r=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
  const press = async s => { const [x, y] = await spot(s); if (phone) { await touch('touchStart', [[x, y, 1]]); await sleep(40); await touch('touchEnd', []); } else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(800); };
  await send('Runtime.enable'); if (phone) { await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, screenWidth: 390, screenHeight: 844 }); await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); }
  const load = async () => { await send('Page.navigate', { url: 'http://localhost:5178/' }); await sleep(400); for (let i = 0; i < 150 && !(await js('window.game?.loadMs && !!window.go')); i++) await sleep(150); await sleep(1300); };
  await load(); ok('menu shows', (await js('game.state')) === 'menu');
  await press('[data-day=night]'); await press('[data-w=storm]'); ok('time and weather chosen', (await js('game.saved.day+game.saved.weather')) === 'nightstorm');
  await press('[data-open=settings]'); await press('[data-q=low]'); ok('low quality', (await js('game.lite && game.scale===.75'))); await press('[data-q=high]'); ok('high quality', (await js('!game.lite && game.scale===1'))); await press('[data-q=auto]'); await press('#settings [data-do=back]');
  ok('back to menu', await js("document.querySelector('#menu').classList.contains('on')"));
  await sleep(2500); await press('[data-w=clear]'); await press('[data-day=sunrise]'); await sleep(2600);
  await press('#goScore'); ok('ride starts', (await js('game.state')) === 'ride'); ok('sound runs', (await js('game.sound?.ctx.state')) === 'running');
  if (phone) {
    await sleep(700); await touch('touchStart', [[90, 600, 1]]); await touch('touchMove', [[140, 600, 1]]); await sleep(500); ok('left thumb steers', (await js('game.input.steer')) > 0.7, await js('game.input.steer.toFixed(2)')); ok('rider leans', (await js('game.phys.lean')) > 0.1);
    await touch('touchMove', [[90, 545, 1]]); await sleep(200); ok('thumb up tucks', (await js('game.input.tuck')) === 1); await touch('touchMove', [[90, 660, 1]]); await touch('touchMove', [[90, 600, 1]]);
    await touch('touchStart', [[90, 600, 1], [300, 600, 2]]); await sleep(450); ok('right thumb crouches', (await js('game.phys.charge')) > 0.5); await touch('touchEnd', []); await sleep(120); ok('letting go jumps', await js('!game.phys.grounded')); ok('thumbs forgotten', await js('game.input.steer===0&&game.input.jump===0'));
    await press('#pauseBtn'); ok('pause button', (await js('game.state')) === 'pause'); await press('#resume'); ok('resume', (await js('game.state')) === 'ride');
  } else {
    await sleep(700); await key('ArrowRight', 39, 500); ok('keys steer', Math.abs(await js('game.phys.lean')) > 0.03); await key('Escape', 27); await sleep(300); const a = await js('game.phys.p.z'); await sleep(300); ok('Esc pauses', (await js('game.state')) === 'pause' && a === await js('game.phys.p.z'));
    await key('Escape', 27); ok('Esc resumes', (await js('game.state')) === 'ride'); await sleep(600); await key('KeyR', 82); ok('R restarts at once', (await js('game.state==="ride" && -game.phys.p.z')) < 12);
    await js(`window.PAD={connected:true,axes:[0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};navigator.getGamepads=()=>[PAD]`); const pad = async (i, v) => { await js(`PAD.buttons[${i}]={pressed:${v},value:${+v}}`); await sleep(120); };
    await js('PAD.axes[0]=.9'); await sleep(300); ok('gamepad steers', (await js('game.input.steer')) > 0.7); await js('PAD.axes[0]=0'); await pad(9, true); await pad(9, false); ok('gamepad pauses', (await js('game.state')) === 'pause'); await sleep(200); await pad(0, true); await pad(0, false); ok('gamepad picks Resume', (await js('game.state')) === 'ride'); await js('navigator.getGamepads=()=>[]');
  }
  // The rest of the mountain at high speed, by script, then let the game finish on its own.
  const end = await js(`(async()=>{const M=await import('/src/world/mountain.ts');const f=p=>{const d=-p.p.z,L=12+p.speed*.9,x=d<230?M.centre(d+L):M.groomCentre(d+L),a=Math.atan2(x-p.p.x,L)-Math.atan2(p.v.x,-p.v.z||1e-6);return{steer:p.grounded?Math.max(-1,Math.min(1,a*2.5)):(p.hang>1.2&&p.left>.5?1:0),jump:p.grounded&&M.kickers.some(k=>k.d-d>1.5&&k.d-d<14)?1:0}};
    let n=0;const C=game.composer.render;game.composer.render=()=>{};while(!(game.phys.finished&&game.phys.speed<3&&!game.phys.crashed)&&n++<700){game.run(.5,f);if(n%20==0)await new Promise(r=>setTimeout(r,0))}game.composer.render=C;game.pause(false);return {secs:n/2,d:Math.round(-game.phys.p.z),tricks:game.events.filter(e=>e.type==='land'&&e.trick.name).length,falls:game.events.filter(e=>e.type==='crash').length}})()`);
  await sleep(1500); const done = await js('({state:game.state,score:game.score.total,best:game.saved.best,replay:game.replay.ready,name:game.replay.name})'); ok('run finishes with results', done.state === 'done', JSON.stringify({ ...end, ...done })); ok('replay ready', done.replay); ok('best saved', done.best === done.score && done.score > 0);
  await sleep(1500); await press('#done [data-do=menu]'); ok('menu again', (await js('game.state')) === 'menu'); await press('#goFree'); ok('free ride hides score', (await js("game.state==='ride' && getComputedStyle(document.querySelector('#points')).display==='none'")));
  await load(); ok('best remembered after reload', (await js('game.saved.best')) === done.best); ok('no errors', errors === 0); console.log(bad ? `${bad} PROBLEMS` : 'ALL OK', phone ? '(phone)' : '(computer)'); await send('Browser.close');
} finally { clearTimeout(stop); ws?.close(); child.kill(); }
process.exit(bad ? 1 : 0);
