import type { Day, Weather } from './world/day';
export type Quality = 'auto' | 'low' | 'medium' | 'high';
/** Everything the game remembers on this device. */
export const saved = { day: 'sunrise' as Day, weather: 'clear' as Weather, quality: 'auto' as Quality, sound: 8, music: 6, best: 0, runs: 0 };
const KEY = 'first-light';
try {
  const got = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>, ok: Record<string, readonly unknown[]> = { day: ['sunrise', 'noon', 'sunset', 'night'], weather: ['clear', 'snow', 'storm'], quality: ['auto', 'low', 'medium', 'high'] };
  for (const k in saved) { const v = got[k], s = saved as Record<string, unknown>; if (ok[k] ? ok[k].includes(v) : typeof v === 'number' && Number.isFinite(v) && v >= 0) s[k] = v; }
} catch { /* private mode: play without saving */ }
saved.sound = Math.min(10, saved.sound); saved.music = Math.min(10, saved.music);
export function save() { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* nothing to do */ } }
