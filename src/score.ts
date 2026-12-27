// Points for style. Tricks done close together build a combo; a fall loses whatever is not yet banked.
import type { Trick } from './rider/tricks';
const HOLD = 4.2;                     // seconds on the snow before a combo is banked
export const landPoints = (t: Trick, q: 'clean' | 'ok' | 'sketchy') => {
  const spin = t.spin ? 60 * (t.spin / 180) ** 1.45 : 0, flip = t.flips * 380 * (t.flips > 1 ? 1.35 : 1), grab = t.grab ? 120 + 160 * Math.min(1.5, t.hold) : 0, air = t.air > 0.8 ? 90 * (t.air - 0.4) : 0;
  return ((spin + flip + grab) * (t.name.startsWith('Switch') ? 1.2 : 1) + air) * (q === 'clean' ? 1.3 : q === 'ok' ? 1 : 0.55);
};
export class Score {
  total = 0; pot = 0; links = 0; left = 0; best = { name: '', points: 0 }; private done = new Map<string, number>();
  reset() { this.total = this.pot = this.links = this.left = 0; this.best = { name: '', points: 0 }; this.done.clear(); }
  get times() { return Math.min(8, Math.max(1, this.links)); }
  get hold() { return Math.max(0, this.left / HOLD); }
  /** `link` = counts as another trick in the combo. Repeating the same trick pays less each time. */
  add(name: string, points: number, link = true) {
    const n = this.done.get(name) ?? 0; if (link) this.done.set(name, n + 1);
    const p = Math.round((points * 0.72 ** n) / 5) * 5; if (p <= 0) return 0;
    this.pot += p; if (link) this.links++; this.left = HOLD; if (link && p > this.best.points) this.best = { name, points: p }; return p;
  }
  /** Returns the points banked this moment, if any. */
  tick(dt: number, onSnow: boolean) { if (!this.pot) return 0; if (onSnow) this.left -= dt; return this.left <= 0 ? this.bank() : 0; }
  bank() { const b = this.pot * this.times; this.total += b; this.pot = this.links = this.left = 0; return b; }
  drop() { const lost = this.pot; this.pot = this.links = this.left = 0; return lost; }
}
