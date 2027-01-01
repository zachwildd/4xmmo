import { ALOFT, breakAt, rigMet } from './breakage.ts';
import { byId, create, each, remove } from '../entities.ts';
import { ownerOf } from '../game.ts';
import type { Game } from '../game.ts';
import { distanceToNearestShoreline } from '../islands.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { arcDown, heightOf, older, spent } from './flight.ts';
import type { Flight } from './flight.ts';
import { firstObstacleBetween } from './footprint.ts';
import { shift } from './pos.ts';
import { damageShip, hullMetBetween, sameOwner, ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Cannonball: shot from a ship's gun. It rises and falls on its way to where it was aimed, or as
// far off as its gun throws, and holes the first ship whose side it meets, other than the one
// that fired it and the others of the same player, which it passes through. One that is higher than a ship's side as it crosses her goes over her,
// unless it meets a mast. It flies
// over land and sea alike, and whatever stands in the way of shot stops it, however high.

export interface CannonballDef {
  /** What one takes off the hull of a ship it hits, from a gun that makes no more of it than that. */
  damage: number;
  /** How big a hole it makes in her, in metres from the middle. */
  hole: number;
}

export interface Cannonball {
  /** The ship that fired it, by id: it cannot hit her or any other ship of her owner's, and her owner is credited with what it sinks. */
  from: number;
  /** What it takes off the hull of a ship it hits: the damage of its kind, times the power of the gun it came from. */
  damage: number;
}

/** A gun goes off: a ball leaves this point at this speed, from the height of the ship's side, to come down after `life` seconds. `power` is the gun's: how much it makes of its shot. `down` is how far below the top of her side it leaves from, for a gun on a lower deck: less than 0 for one that is higher. */
export function fireCannonball(game: Game, from: Ship, x: number, y: number, vx: number, vy: number, life: number, kind: KindId = 'cannonball', power = 1, down = 0): void {
  const damage = kindDef(kind).cannonball!.damage * power;
  create(game, kind, { pos: { x, y }, motion: { vx, vy }, flight: { age: 0, life, arc: arcDown(def(from, 'hull').height - down, life) }, cannonball: { from: from.id, damage } });
}

/** Where a ball meets a ship on its way through one step, and how high, or null if it misses her or goes over. Above her side it may still meet a mast. The flight is as it is at the end of the step. */
function met(s: Ship, flight: Flight, dt: number, x0: number, y0: number, x1: number, y1: number): { x: number; y: number; z: number } | null {
  const side = hullMetBetween(s, x0, y0, x1, y1);
  if (!side) return null;
  const { height } = def(s, 'hull');
  const whole = Math.hypot(x1 - x0, y1 - y0) || 1;
  const along = Math.hypot(side.x - x0, side.y - y0) / whole;
  const z = heightOf(flight, flight.age - dt * (1 - along));
  if (z <= height) return { ...side, z };
  // Over her side, but it may have come down on her deck by the end of the step.
  if (heightOf(flight) <= height && hullMetBetween(s, x1, y1, x1, y1)) return { x: x1, y: y1, z: heightOf(flight) };
  const mast = rigMet(s, x0, y0, x1, y1, z);
  return mast && { ...mast, z };
}

/** Every cannonball flies on, and stops at the first ship it meets, at land, at anything in its way, or when it is spent. */
export function stepCannonballs(game: Game, dt: number): void {
  // Looked for only when there is a ball to ask for, and once for all of them.
  let all: Ship[] | null = null;
  for (const e of each(game, 'pos', 'motion', 'flight', 'cannonball')) {
    older(e.flight, dt);
    const x0 = e.pos.x;
    const y0 = e.pos.y;
    const x1 = x0 + e.motion.vx * dt;
    const y1 = y0 + e.motion.vy * dt;
    // Anything that stops shot, in the stretch it crosses this step, stops it there.
    const wall = firstObstacleBetween(game, x0, y0, x1, y1);
    const dir = Math.atan2(e.motion.vy, e.motion.vx);
    if (wall) {
      game.events.push({ type: 'impact', x: wall.x, y: wall.y, shot: e.kind, surface: 'structure', dir, on: byId(game, wall.id)?.kind });
      remove(e);
      continue;
    }
    shift(e.pos, e.motion.vx * dt, e.motion.vy * dt);

    // The first ship along the stretch it crossed, other than the one that fired it and the rest of her owner's.
    all ??= ships(game);
    const from = all.find((o) => o.id === e.cannonball.from);
    let struck: Ship | null = null;
    let at = { x: x1, y: y1, z: 0 };
    let nearest = Infinity;
    for (const s of all) {
      if (s.id === e.cannonball.from || s.hull.sinking > 0 || (from && sameOwner(s, from))) continue;
      const there = met(s, e.flight, dt, x0, y0, x1, y1);
      if (!there) continue;
      const gone = (there.x - x0) ** 2 + (there.y - y0) ** 2;
      if (gone < nearest) {
        nearest = gone;
        struck = s;
        at = there;
      }
    }

    if (struck) {
      game.events.push({ type: 'impact', x: at.x, y: at.y, shot: e.kind, surface: 'hull', dir, ship: struck.id, z: at.z });
      const { damage } = e.cannonball;
      breakAt(game, struck, at.x, at.y, at.z, damage, def(e, 'cannonball').hole);
      damageShip(game, struck, at.z > def(struck, 'hull').height ? damage * ALOFT : damage, from ? ownerOf(game, from) : null);
    } else if (spent(e.flight)) {
      // It comes down where it was aimed, on the land or in the sea; that is the one time the shoreline is asked.
      game.events.push({ type: 'impact', x: x1, y: y1, shot: e.kind, surface: distanceToNearestShoreline(x1, y1) < 0 ? 'land' : 'water', dir });
    } else continue;
    remove(e);
  }
}
