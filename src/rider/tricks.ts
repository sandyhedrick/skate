// Works out what a trick is called.
export type Grab = 'Indy' | 'Melon' | 'Nose' | 'Tail' | 'Stalefish';
export interface Trick { name: string; spin: number; flips: number; grab: Grab | null; hold: number; air: number }
/** spin > 0 turns right. A regular rider turning right goes backside; riding switch it is the other way round. */
export function nameTrick(spin: number, flip: number, grab: Grab | null, hold: number, air: number, sw: boolean): Trick {
  const half = Math.round(Math.abs(spin) / Math.PI), deg = half * 180, flips = Math.round(Math.abs(flip) / (2 * Math.PI)), w: string[] = [];
  if (sw && (deg || flips)) w.push('Switch');
  if (deg) w.push((spin > 0) !== sw ? 'Backside' : 'Frontside');
  if (flips) w.push((flips > 1 ? 'Double ' : '') + (deg >= 360 ? (flip > 0 ? 'Rodeo' : 'Misty') : flip > 0 ? 'Backflip' : 'Frontflip'));
  if (deg) w.push(String(deg));
  const g = grab && hold > 0.18 ? grab : null; if (g) w.push(g);
  return { name: w.join(' '), spin: deg, flips, grab: g, hold, air };
}
