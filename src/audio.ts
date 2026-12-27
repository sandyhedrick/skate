// All sound is made here from noise and simple tones. No recordings, so nothing to license or load.
import { clamp, lerp, smooth } from './world/noise';

export interface RideSound { speed: number; lean: number; skid: number; powder: number; groom: number; ice: number; ground: boolean; rail: '' | 'rail' | 'box' | 'log'; air: number; height: number; storm: number; night: number; riding: boolean; pace: number }
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** Four soft chords in D major, two bars each. */
const CHORDS = [{ b: 35, n: [59, 62, 66, 69, 73] }, { b: 31, n: [55, 59, 62, 66, 69] }, { b: 38, n: [57, 62, 64, 66, 69] }, { b: 33, n: [57, 61, 64, 66, 71] }];
const ARP = [0, 2, 4, 1, 3, 2, 4, 3, 0, 3, 2, 4, 1, 4, 3, 2], STEP = 60 / 86 / 4;

export class Sound {
  private out: GainNode; private sfx: GainNode; private mus: GainNode; private musTone: BiquadFilterNode; private hall: ConvolverNode; private white: AudioBuffer; private pink: AudioBuffer;
  private loops = {} as Record<'low' | 'air' | 'powder' | 'groom' | 'ice' | 'rail', { g: GainNode; f: BiquadFilterNode }>;
  private next = 0; private step = 0; private drive = 0.1; private timer: ReturnType<typeof setInterval> | undefined;
  constructor(readonly ctx: BaseAudioContext, dest: AudioNode = ctx.destination) {
    const c = ctx, gain = (v: number, to: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -10; limit.knee.value = 12; limit.ratio.value = 8; limit.attack.value = 0.004; limit.release.value = 0.2; limit.connect(dest);
    // A gentle ceiling over everything: nothing hisses, nothing bites.
    const soft = c.createBiquadFilter(); soft.type = 'highshelf'; soft.frequency.value = 5200; soft.gain.value = -9; soft.connect(limit);
    this.out = gain(0.9, soft); this.sfx = gain(0.8, this.out); this.musTone = c.createBiquadFilter(); this.musTone.type = 'lowpass'; this.musTone.frequency.value = 9000; this.musTone.Q.value = 0.3; this.musTone.connect(this.out); this.mus = gain(0.6, this.musTone);
    this.white = this.noise(3.1, false); this.pink = this.noise(4.3, true);
    this.hall = c.createConvolver(); this.hall.buffer = this.room(); this.hall.connect(gain(0.55, this.mus));
    const loop = (buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, top: number) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const flt = c.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = top; const g = gain(0, this.sfx); s.connect(flt).connect(lp).connect(g); s.start(0, Math.random() * 2); return { g, f: flt }; };
    this.loops.low = loop(this.pink, 'lowpass', 180, 0.4, 900); this.loops.air = loop(this.pink, 'bandpass', 520, 0.5, 2400);
    this.loops.powder = loop(this.pink, 'lowpass', 520, 0.3, 1400); this.loops.groom = loop(this.pink, 'bandpass', 900, 0.5, 2600); this.loops.ice = loop(this.white, 'bandpass', 1700, 0.8, 3000); this.loops.rail = loop(this.white, 'bandpass', 620, 2.2, 2200);
  }
  private noise(secs: number, pink: boolean) {
    const n = Math.floor(secs * this.ctx.sampleRate), b = this.ctx.createBuffer(2, n, this.ctx.sampleRate), fade = Math.floor(0.05 * this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch), raw = new Float32Array(n + fade); let p0 = 0, p1 = 0, p2 = 0; for (let i = 0; i < n + fade; i++) { const w = Math.random() * 2 - 1; if (pink) { p0 = 0.99765 * p0 + w * 0.099; p1 = 0.963 * p1 + w * 0.2965; p2 = 0.57 * p2 + w * 1.0527; raw[i] = (p0 + p1 + p2 + w * 0.1848) * 0.22; } else raw[i] = w * 0.6; } for (let i = 0; i < n; i++) d[i] = i < fade ? raw[i] * (i / fade) + raw[n + i] * (1 - i / fade) : raw[i]; }
    return b;
  }
  private room() { const sr = this.ctx.sampleRate, n = Math.floor(sr * 2.8), b = this.ctx.createBuffer(2, n, sr); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let l = 0; for (let i = 0; i < n; i++) { const t = i / n; l += (Math.random() * 2 - 1 - l) * lerp(0.35, 0.06, t); d[i] = l * (1 - t) ** 2.6 * Math.min(1, i / 400) * 0.5; } } return b; }
  volumes(sound: number, music: number) { const t = this.ctx.currentTime; this.sfx.gain.setTargetAtTime(0.9 * sound ** 1.6, t, 0.05); this.mus.gain.setTargetAtTime(0.85 * music ** 1.6, t, 0.05); }

  // ---- riding ------------------------------------------------------------
  ride(r: RideSound) {
    const t = this.ctx.currentTime, to = (p: AudioParam, v: number, k = 0.07) => p.setTargetAtTime(v, t, k), L = this.loops, v = clamp(r.speed / 32, 0, 1.1), on = r.ground && r.speed > 0.4 ? smooth(0, 6, r.speed) : 0, work = clamp(Math.abs(Math.sin(r.lean)) * 0.8 + r.skid * 0.9, 0, 1.2);
    // In the air the world goes quiet: the board stops and the wind drops to a whisper.
    const hush = r.riding && !r.ground && !r.rail ? smooth(0.08, 0.4, r.air) : 0, slow = lerp(0.6, 1, r.pace), sway = 0.85 + 0.15 * Math.sin(t * 0.7) + 0.1 * Math.sin(t * 1.9 + 1);
    to(L.low.g.gain, (0.10 * r.height + 0.26 * v * v + 0.42 * r.storm) * sway * (1 - 0.72 * hush), 0.12); to(L.low.f.frequency, (150 + 260 * v + 90 * r.storm) * slow, 0.15);
    to(L.air.g.gain, (0.035 * r.height + 0.34 * v ** 1.8 + 0.26 * r.storm) * sway * (1 - 0.80 * hush), 0.12); to(L.air.f.frequency, (380 + 620 * v + 160 * r.storm * sway) * slow, 0.15);
    to(L.powder.g.gain, on * r.powder * (0.16 + 0.75 * work) * (0.35 + 0.65 * v), 0.05); to(L.powder.f.frequency, (300 + 420 * v + 380 * work) * slow);
    to(L.groom.g.gain, on * r.groom * (0.07 + 0.55 * work) * (0.3 + 0.7 * v), 0.045); to(L.groom.f.frequency, (640 + 520 * v + 420 * work) * slow);
    to(L.ice.g.gain, on * r.ice * (0.035 + 0.20 * work) * (0.4 + 0.6 * v), 0.04); to(L.ice.f.frequency, (1250 + 700 * v) * slow);
    to(L.rail.g.gain, r.rail ? (r.rail === 'log' ? 0.26 : 0.16) * (0.4 + 0.6 * v) : 0, 0.03); to(L.rail.f.frequency, (r.rail === 'log' ? 330 : r.rail === 'box' ? 560 : 820) * (0.85 + 0.3 * v) * slow);
    this.drive += ((r.riding ? 0.22 + 0.78 * smooth(4, 26, r.speed) : 0.12) - this.drive) * 0.012;
    to(this.musTone.frequency, r.riding ? lerp(lerp(2600, 11000, this.drive), 620, hush) : 5200, hush > 0.5 ? 0.18 : 0.10);
  }
  quiet() { for (const l of Object.values(this.loops)) l.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); this.musTone.frequency.setTargetAtTime(900, this.ctx.currentTime, 0.2); }
  /** One soft burst of filtered noise. */
  private puff(f0: number, f1: number, vol: number, len: number, q = 0.5, at = 0, rise = 0.012) {
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.pink; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.exponentialRampToValueAtTime(0.0008, t + len); s.connect(f).connect(g).connect(this.sfx); s.start(t, Math.random() * 3, len + 0.05);
  }
  private thump(f0: number, f1: number, vol: number, len: number, at = 0) { const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len * 0.6); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + len); o.connect(g).connect(this.sfx); o.start(t); o.stop(t + len + 0.05); }
  pop() { this.puff(300, 900, 0.30, 0.22); this.thump(120, 70, 0.18, 0.14); }
  land(force: number, powder: number) { const k = clamp(force / 9, 0.15, 1.2); this.thump(lerp(95, 74, powder), 38, 0.62 * k, 0.30); this.puff(lerp(620, 420, powder), 170, 0.62 * k, lerp(0.30, 0.55, powder)); }
  thud(force: number) { const k = clamp(force / 9, 0.1, 1); this.thump(80, 36, 0.5 * k, 0.26); this.puff(480, 150, 0.6 * k, 0.45); }
  near() { this.puff(380, 1100, 0.26, 0.34, 0.9, 0, 0.12); }
  knock() { this.thump(210, 120, 0.22, 0.10); this.thump(330, 240, 0.07, 0.16); }
  click() { this.bell(74, 0.05, 0.16); }
  /** A small answer from the music for something done well: more notes for a better trick. */
  chime(size: number) { const n = CHORDS[Math.floor(this.step / 32) % 4].n; for (let i = 0; i < 1 + Math.round(clamp(size, 0, 1) * 3); i++) this.bell(n[i + 1 > 4 ? 4 : i + 1] + 12, 0.075, 1.2, i * 0.075); }
  private bell(note: number, vol: number, len: number, at = 0) { const c = this.ctx, t = c.currentTime + at; for (const [m, a] of [[1, 1], [2.01, 0.18]]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz(note) * m; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * a, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + len / m); o.connect(g); g.connect(this.sfx); g.connect(this.hall); o.start(t); o.stop(t + len + 0.05); } }

  // ---- music ---------------------------------------------------------------
  play() { if (this.timer) return; this.next = this.ctx.currentTime + 0.1; this.timer = setInterval(() => this.ahead(this.ctx.currentTime + 0.3), 70); }
  stop() { clearInterval(this.timer); this.timer = undefined; }
  setDrive(v: number) { this.drive = v; }
  ahead(until: number) { if (this.next < this.ctx.currentTime - 0.5) this.next = this.ctx.currentTime + 0.05; while (this.next < until) { this.beat(this.next, this.step); this.next += STEP; this.step++; } }
  private tone(type: OscillatorType, f: number, t: number, a: number, len: number, vol: number, cut: number, to: AudioNode[], det = 0, pan = 0) {
    const c = this.ctx, o = c.createOscillator(), l = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); o.type = type; o.frequency.value = f; o.detune.value = det; l.type = 'lowpass'; l.frequency.setValueAtTime(cut, t); l.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.45), t + len); l.Q.value = 0.4; p.pan.value = pan;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + a); g.gain.setTargetAtTime(0, t + Math.max(a, len * 0.55), len * 0.22); o.connect(l).connect(g).connect(p); for (const d of to) p.connect(d); o.start(t); o.stop(t + len * 1.9);
  }
  private beat(t: number, s: number) {
    const d = this.drive, bar = s % 16, ch = CHORDS[Math.floor(s / 32) % 4], phrase = Math.floor(s / 128), both = [this.mus, this.hall], L = (a: number, b: number) => smooth(a, b, d);
    if (s % 32 === 0) ch.n.forEach((n, i) => { for (const e of [-1, 1]) this.tone('sawtooth', hz(n - (i === 0 ? 12 : 0)), t, 1.3, STEP * 34, 0.022, 420 + 900 * d, both, e * 7, e * 0.45); });
    if (bar % 2 === 0) { const k = L(0.14, 0.42), i = ARP[(bar / 2 + phrase * 3 + Math.floor(s / 16) * 5) % 16]; if (k > 0.02 && (bar % 4 === 0 || d > 0.4)) this.tone('triangle', hz(ch.n[i] + 12), t, 0.006, 0.42, 0.075 * k * (bar % 8 === 0 ? 1.2 : 0.85), 1500 + 1700 * d, both, 0, i % 2 ? 0.35 : -0.35); }
    if (bar === 0 || (bar === 10 && d > 0.35) || (bar === 6 && d > 0.7)) this.tone('sine', hz(ch.b + 12), t, 0.02, bar ? 0.5 : 1.3, 0.24 * L(0.2, 0.55) + 0.05, 600, [this.mus]);
    const kick = L(0.42, 0.68); if (kick > 0.02 && (bar === 0 || bar === 8 || (d > 0.75 && bar % 4 === 0))) this.drum(t, 0.42 * kick);
    const hat = L(0.55, 0.85); if (hat > 0.02 && bar % 2 === 0) this.brush(t, 4200, bar % 4 === 2 ? 0.055 * hat : 0.022 * hat, 0.07); if (hat > 0.02 && (bar === 4 || bar === 12)) this.brush(t, 1500, 0.09 * hat, 0.17);
  }
  private drum(t: number, vol: number) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(104, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.09); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.30); o.connect(g).connect(this.mus); o.start(t); o.stop(t + 0.35); }
  private brush(t: number, f: number, vol: number, len: number) { const c = this.ctx, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.white; b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 0.7; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + len); s.connect(b).connect(g); g.connect(this.mus); g.connect(this.hall); s.start(t, Math.random() * 2, len + 0.05); }
}
