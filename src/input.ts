// Keyboard, gamepad and touch, all turned into the same four controls.
import type { Controls } from './rider/physics';

export type Device = 'keys' | 'pad' | 'touch';
export class Input implements Controls {
  steer = 0; tuck = 0; brake = 0; jump = 0; device: Device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'keys';
  /** True while riding. Otherwise keys belong to the menus. */
  active = false;
  onRestart = () => {}; onPress = () => {}; onPause = () => {}; onMove = (_x: number, _y: number) => false; onOk = () => {}; onBack = () => {}; onDevice = () => {};
  private keys = new Set<string>(); private was: Record<string, boolean> = {}; private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null; private thumb = -1;
  constructor(private ring: HTMLElement, surface: HTMLElement) {
    const used = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.use('keys');
      if (e.code === 'Escape') { if (!e.repeat) this.active ? this.onPause() : this.onBack(); return; }
      if (e.code === 'KeyP' && !e.repeat && this.active) return this.onPause();
      if (!this.active) { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code]; if (d && this.onMove(d[0], d[1])) e.preventDefault(); return; }
      if (used.includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code); if (e.code === 'Space' || e.code === 'Enter') this.onPress(); if (e.code === 'KeyR') this.onRestart();
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    // Left thumb steers from wherever it lands; right thumb crouches, jumps and grabs.
    surface.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || !this.active) return; this.use('touch'); e.preventDefault(); surface.setPointerCapture(e.pointerId);
      if (e.clientX < innerWidth / 2 && !this.stick) { this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; this.draw(); } else if (this.thumb < 0) { this.thumb = e.pointerId; this.onPress(); }
    });
    surface.addEventListener('pointermove', e => {
      const s = this.stick; if (!s || e.pointerId !== s.id) return; const R = 54; s.dx = (e.clientX - s.x) / R; s.dy = (e.clientY - s.y) / R;
      // The ring follows a thumb that slides too far, so turning back is always instant.
      const l = Math.hypot(s.dx, s.dy); if (l > 1) { const k = (l - 1) / l; s.x += s.dx * R * k; s.y += s.dy * R * k; s.dx /= l; s.dy /= l; } this.draw();
    });
    const up = (e: PointerEvent) => { if (this.stick?.id === e.pointerId) { this.stick = null; this.draw(); } if (this.thumb === e.pointerId) this.thumb = -1; };
    surface.addEventListener('pointerup', up); surface.addEventListener('pointercancel', up);
  }
  private use(d: Device) { if (this.device !== d) { this.device = d; this.onDevice(); } }
  private draw() { const s = this.stick, r = this.ring; r.classList.toggle('on', !!s); if (s) { r.style.transform = `translate(${s.x}px,${s.y}px)`; (r.firstElementChild as HTMLElement).style.transform = `translate(${s.dx * 34}px,${s.dy * 34}px)`; } }
  /** Forget everything held down, for example when a menu opens. */
  release() { this.keys.clear(); this.stick = null; this.thumb = -1; this.draw(); this.steer = this.tuck = this.brake = this.jump = 0; }
  poll() {
    const k = (...c: string[]) => (c.some(x => this.keys.has(x)) ? 1 : 0);
    this.steer = k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA'); this.tuck = k('ArrowUp', 'KeyW'); this.brake = k('ArrowDown', 'KeyS'); this.jump = k('Space');
    const s = this.stick; if (s) { const dead = 0.10, a = Math.abs(s.dx); this.steer = a > dead ? Math.sign(s.dx) * ((a - dead) / (1 - dead)) ** 1.2 : 0; if (s.dy < -0.45) this.tuck = 1; if (s.dy > 0.5) this.brake = 1; }
    if (this.thumb >= 0) this.jump = 1;
    const pad = navigator.getGamepads?.().find(p => p?.connected); if (!pad) return;
    const b = (i: number) => !!pad.buttons[i]?.pressed, edge = (n: string, v: boolean) => { const e = v && !this.was[n]; this.was[n] = v; return e; }, x = pad.axes[0] ?? 0, y = pad.axes[1] ?? 0, dead = 0.12;
    if (pad.buttons.some(q => q.pressed) || Math.abs(x) > 0.4 || Math.abs(y) > 0.4) this.use('pad');
    const a = edge('a', b(0)), back = edge('b', b(1)), again = edge('y', b(3)), start = edge('start', b(9)), l = edge('l', b(14) || x < -0.6), r = edge('r', b(15) || x > 0.6), u = edge('u', b(12) || y < -0.6), d = edge('d', b(13) || y > 0.6);
    if (!this.active) { if (l) this.onMove(-1, 0); if (r) this.onMove(1, 0); if (u) this.onMove(0, -1); if (d) this.onMove(0, 1); if (a) this.onOk(); if (back || start) this.onBack(); this.steer = this.tuck = this.brake = this.jump = 0; return; }
    if (Math.abs(x) > dead) this.steer = Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** 1.35;
    this.tuck = Math.max(this.tuck, pad.buttons[7]?.value ?? 0, y < -0.5 ? -y : 0); this.brake = Math.max(this.brake, pad.buttons[6]?.value ?? 0, y > 0.5 ? y : 0);
    if (b(0)) this.jump = 1; if (a) this.onPress(); if (again) this.onRestart(); if (start) this.onPause();
  }
}
