import { breakAt } from './breakage.ts';
import { create, each, remove } from '../entities.ts';
import { ownerOf } from '../game.ts';
import type { Game } from '../game.ts';
import { distanceToNearestShoreline } from '../islands.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { older, spent } from './flight.ts';
import { shift } from './pos.ts';
import { damageShip, hullMetBetween, sameOwner, ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Torpedo: launched from a ship's tube. It runs straight through the water at a steady speed,
// and holes the first ship it meets, other than the one that fired it and the others of the same
// player, which it passes under. It stays in the water:
// where a cannonball flies over land, a torpedo is stopped by the shore. It runs as far as its tube sends it, wherever
// it was aimed, and is then gone. Its `flight` is its run: how long it has been in the water,
// and how long it lasts.

export interface TorpedoDef {
  /** What one takes off the hull of a ship it hits, from a tube that makes no more of it than that. */
  damage: number;
  /** How big a hole it makes in her, in metres from the middle. */
  hole: number;
}

export interface Torpedo {
  /** The ship that fired it, by id: it cannot hit her or any other ship of her owner's, and her owner is credited with what it sinks. */
  from: number;
  /** What it takes off the hull of a ship it hits: the damage of its kind, times the power of the tube it came from. */
  damage: number;
}

/** A tube is fired: a torpedo leaves this point at this speed, to run for `life` seconds. `power` is the tube's: how much it makes of its torpedo. */
export function fireTorpedo(game: Game, from: Ship, x: number, y: number, vx: number, vy: number, life: number, kind: KindId = 'torpedo', power = 1): void {
  const damage = kindDef(kind).torpedo!.damage * power;
  create(game, kind, { pos: { x, y }, motion: { vx, vy }, flight: { age: 0, life }, torpedo: { from: from.id, damage } });
}

/**
 * Every torpedo runs on, and stops at the first thing in the stretch of water it crosses this
 * step: a ship, the shore, or the end of its run.
 * Only a ship is hurt by it. What it met is told as an `impact`, as a cannonball's is.
 */
export function stepTorpedoes(game: Game, dt: number): void {
  // Looked for only when there is a torpedo to ask for, and once for all of them.
  let all: Ship[] | null = null;
  for (const e of each(game, 'pos', 'motion', 'flight', 'torpedo')) {
    older(e.flight, dt);
    const x0 = e.pos.x;
    const y0 = e.pos.y;
    const x1 = x0 + e.motion.vx * dt;
    const y1 = y0 + e.motion.vy * dt;
    const dir = Math.atan2(e.motion.vy, e.motion.vx);
    shift(e.pos, e.motion.vx * dt, e.motion.vy * dt);

    // The first ship along the stretch it crossed, other than the one that fired it and the rest of her owner's.
    all ??= ships(game);
    const from = all.find((o) => o.id === e.torpedo.from);
    let struck: Ship | null = null;
    let at = { x: x1, y: y1 };
    let nearest = Infinity;
    for (const s of all) {
      if (s.id === e.torpedo.from || s.hull.sinking > 0 || (from && sameOwner(s, from))) continue;
      const met = hullMetBetween(s, x0, y0, x1, y1);
      if (!met) continue;
      const gone = (met.x - x0) ** 2 + (met.y - y0) ** 2;
      if (gone < nearest) {
        nearest = gone;
        struck = s;
        at = met;
      }
    }

    if (struck) {
      game.events.push({ type: 'impact', x: at.x, y: at.y, shot: e.kind, surface: 'hull', dir, ship: struck.id });
      breakAt(game, struck, at.x, at.y, 0.2, e.torpedo.damage, def(e, 'torpedo').hole);
      damageShip(game, struck, e.torpedo.damage, from ? ownerOf(game, from) : null);
    } else if (distanceToNearestShoreline(x1, y1) <= 0) {
      // It has run onto the shore, and goes no further: it does not cross land.
      game.events.push({ type: 'impact', x: x1, y: y1, shot: e.kind, surface: 'land', dir });
    } else if (spent(e.flight)) {
      // Its run is over, and it sinks where it is.
      game.events.push({ type: 'impact', x: x1, y: y1, shot: e.kind, surface: 'water', dir });
    } else continue;
    remove(e);
  }
}
