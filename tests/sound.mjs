// Renders the game's sound without speakers and measures loudness and harshness of each situation. Needs the dev server.
import { execFileSync } from 'node:child_process';
const code = `sound=(async()=>{
  const { Sound } = await import('/src/audio.ts'), sr = 44100, base = { speed:0, lean:0, skid:0, powder:1, groom:0, ice:0, ground:true, rail:'', air:0, height:1, storm:0, night:0, riding:true, pace:1 };
  const parts = { menu:[.12,{riding:false}], powder:[.4,{speed:13,lean:.6}], groomed:[.8,{speed:24,lean:.8,powder:0,groom:1}], braking:[.5,{speed:16,skid:1,powder:0,groom:1}], ice:[.7,{speed:24,lean:.6,powder:0,ice:1}], air:[.8,{speed:24,ground:false,air:1.2}], rail:[.7,{speed:16,ground:false,rail:'rail'}], topSpeed:[1,{speed:33,lean:.3,powder:0,groom:1}], storm:[1,{speed:30,storm:1,lean:.9}], hits:[.8,{speed:20}], musicOnly:[1,{speed:33},0,.8], soundOnly:[1,{speed:33,lean:.9},.8,0] };
  const out = {};
  await Promise.all(Object.entries(parts).map(async ([name,[drive,r,s=.8,m=.6]]) => {
    const c = new OfflineAudioContext(2, sr*7, sr), a = new Sound(c); a.volumes(s,m); a.setDrive(drive); const st = {...base,...r};
    for (let t=0;t<6.9;t+=.1) c.suspend(t+.001).then(()=>{ a.setDrive(drive); a.ride(st); a.ahead(c.currentTime+.3); if (name==='hits'){ const k=Math.round(t*10); if(k===20)a.land(9,0); if(k===28)a.land(9,1); if(k===36)a.thud(12); if(k===42)a.near(); if(k===48)a.chime(1); if(k===54)a.knock(); if(k===60)a.pop(); } c.resume(); });
    const b = await c.startRendering(), d = b.getChannelData(0); let pk=0, e=0, hi=0, bad=0, l1=0, l2=0, jump=0; const n0=sr*2;
    for (let i=n0;i<d.length;i++){ const v=d[i]; if(!Number.isFinite(v)){bad++;continue} pk=Math.max(pk,Math.abs(v)); e+=v*v; l1+=(v-l1)*.45; l2+=(l1-l2)*.45; const h=v-l2; hi+=h*h; jump=Math.max(jump,Math.abs(v-d[i-1])); }
    const N=d.length-n0; out[name]={ loudDb:+(10*Math.log10(e/N+1e-12)).toFixed(1), peak:+pk.toFixed(2), sharpPct:+(100*Math.sqrt(hi/e)).toFixed(0), jump:+jump.toFixed(2), bad };
  })); return out })()`;
const o = execFileSync('node', ['tests/look.mjs', process.argv[2] ?? 'node_modules/.sound', '320x200', code], { encoding: 'utf8' });
const j = JSON.parse(o.split('\n').find(l => l.startsWith('sound ')).slice(6)); console.table(j);
const wrong = Object.entries(j).filter(([, v]) => v.bad || v.peak > 0.99 || v.loudDb > -9); console.log(wrong.length ? 'PROBLEM ' + wrong.map(w => w[0]) : 'Sound OK: nothing broken or too loud');
