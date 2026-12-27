// Menus: panels that slide over the live scene, usable with mouse, touch, keys and gamepad.
import type { Input } from './input';
import { MIT } from './licence';
import { save, saved, type Quality } from './store';
import type { Day, Weather } from './world/day';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!, $$ = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const SPOT: Record<Day, [number, number]> = { sunrise: [31, 57], noon: [130, 4], sunset: [229, 57], night: [130, 78] };
const NAME: Record<Day, string> = { sunrise: 'Sunrise', noon: 'Noon', sunset: 'Sunset', night: 'Night' };
export const fmt = (n: number) => Math.round(n).toLocaleString('en');
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export interface MenuHooks { start(mode: 'score' | 'free'): void; again(): void; menu(): void; resume(): void; light(): void; quality(): void; volume(): void; click(): void }
export class Menu {
  private base = ''; private over = '';
  constructor(on: MenuHooks, input: Input) {
    $('#mit').textContent = MIT; $('#goScore').onclick = () => on.start('score'); $('#goFree').onclick = () => on.start('free'); $('#resume').onclick = () => on.resume();
    for (const b of $$('[data-day]')) { const [x, y] = SPOT[b.dataset.day as Day]; b.style.left = `${x}px`; b.style.top = `${y + (y < 10 ? 12 : 0)}px`; b.onclick = () => { saved.day = b.dataset.day as Day; this.paint(); save(); on.light(); }; }
    for (const b of $$('[data-w]')) b.onclick = () => { saved.weather = b.dataset.w as Weather; this.paint(); save(); on.light(); };
    for (const b of $$('[data-q]')) b.onclick = () => { saved.quality = b.dataset.q as Quality; this.paint(); save(); on.quality(); };
    for (const b of $$('[data-open]')) b.onclick = () => this.open(b.dataset.open!);
    for (const b of $$('[data-do]')) b.onclick = () => { const d = b.dataset.do; if (d === 'back') this.open(''); else if (d === 'again') on.again(); else on.menu(); };
    for (const [id, k] of [['#vSound', 'sound'], ['#vMusic', 'music']] as const) { const r = $<HTMLInputElement>(id); r.oninput = () => { saved[k] = +r.value; this.paint(); save(); on.volume(); }; }
    const root = document.documentElement; if (!root.requestFullscreen) $('#fullRow').style.display = 'none';
    $('#full').onclick = () => { if (document.fullscreenElement) void document.exitFullscreen(); else root.requestFullscreen().catch(() => {}); }; document.addEventListener('fullscreenchange', () => { $('#full').textContent = document.fullscreenElement ? 'Turn off' : 'Turn on'; });
    document.addEventListener('click', e => { if ((e.target as HTMLElement).closest('button')) on.click(); });
    input.onMove = (x, y) => this.move(x, y); input.onOk = () => (document.activeElement as HTMLElement | null)?.click(); input.onBack = () => { if (this.over) this.open(''); else if (this.base === 'paused') on.resume(); else if (this.base === 'done') on.menu(); };
    this.paint();
  }
  /** Shows one main panel ('' = none, while riding). */
  show(p: '' | 'menu' | 'paused' | 'done') { this.base = p; this.over = ''; this.paint(); this.lay(); }
  open(p: string) { const from = this.over; this.over = p; this.lay(from); }
  private lay(from = '') {
    const now = this.over || this.base; for (const p of $$('.panel')) p.classList.toggle('on', p.id === now); (document.activeElement as HTMLElement | null)?.blur();
    if (now) (from ? $(`#${now} [data-open=${from}]`) : $(`#${now} button`))?.focus({ preventScroll: true });
  }
  paint() {
    const o = $('#orb'), [x, y] = SPOT[saved.day]; o.style.transform = `translate(${x}px,${saved.day === 'night' ? 48 : y + (y < 10 ? 12 : 0)}px)`; $('#arc').classList.toggle('night', saved.day === 'night'); $('#dayName').textContent = NAME[saved.day];
    const mark = (list: HTMLElement[], k: string, v: string) => { for (const b of list) b.setAttribute('aria-checked', String(b.dataset[k] === v)); }; mark($$('[data-day]'), 'day', saved.day); mark($$('[data-w]'), 'w', saved.weather); mark($$('[data-q]'), 'q', saved.quality);
    for (const [id, v] of [['#vSound', saved.sound], ['#vMusic', saved.music]] as const) { const r = $<HTMLInputElement>(id); r.value = String(v); r.style.setProperty('--v', `${v * 10}%`); }
    $('#best').textContent = saved.best ? `Best ${fmt(saved.best)}` : '';
  }
  results(score: number | null, isBest: boolean, facts: [string, string][]) {
    $('#result').textContent = score === null ? 'Good run' : fmt(score); $('#newBest').textContent = isBest ? 'New best' : ''; $('#facts').replaceChildren(...facts.flatMap(([a, b]) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = a; d.textContent = b; return [t, d]; }));
  }
  /** Moves the focus to the nearest control in that direction. */
  private move(x: number, y: number) {
    const now = this.over || this.base; if (!now) return false; const el = document.activeElement as HTMLElement;
    if (el instanceof HTMLInputElement && x) { el.value = String(+el.value + x); el.dispatchEvent(new Event('input')); return true; }
    const all = $$(`#${now} button, #${now} input`).filter(b => b.offsetParent); if (!all.includes(el)) { all[0]?.focus(); return true; }
    const c = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [cx, cy] = c(el); let best: HTMLElement | null = null, bd = 1e9;
    for (const b of all) { if (b === el) continue; const [bx, by] = c(b), dx = bx - cx, dy = by - cy, f = dx * x + dy * y, s = Math.abs(dx * y) + Math.abs(dy * x); if (f < 6 || (x && s > f * 1.6 + 30)) continue; const d = f + s * 0.8; if (d < bd) { bd = d; best = b; } }
    best?.focus(); return true;
  }
}
