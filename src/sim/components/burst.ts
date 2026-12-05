import { create, each, remove } from '../entities.ts';
import { playerById } from '../game.ts';
import type { Game, Player } from '../game.ts';
import { onLand } from '../islands.ts';
import { def, has } from '../kinds.ts';
import { older, spent } from './flight.ts';
import { shift } from './pos.ts';
import { damageShip, pointInHull, ships } from './hull.ts';

// Burst: something thrown that goes off where it comes down, if that is somewhere solid: a
// deck, a pier, the land. It hurts every ship close by, the thrower's own included, and
// nothing else. One that comes down in the sea only splashes, however near a ship it falls.
// It is only numbers: what is thrown holds nothing for it beyond its flight.

export interface BurstDef {
  /** A ship whose hull comes within this of where it goes off is hurt, in metres. */
  radius: number;
  /** What it takes off each ship it hurts. */
  damage: number;
}

/** Throw one from a point to a point, to be `life` seconds in the air. `by` is credited with whatever it sinks. */
export function lob(game: Game, by: Player, from: { x: number; y: number }, to: { x: number; y: number }, life: number): void {
  create(game, 'grenade', {
    owner: by.id,
    pos: { x: from.x, y: from.y },
    motion: { vx: (to.x - from.x) / life, vy: (to.y - from.y) / life },
    flight: { age: 0, life },
  });
}

/** Everything thrown flies on, and comes down when its time is up. */
export function stepBursts(game: Game, dt: number): void {
  for (const e of each(game, 'pos', 'motion', 'flight')) {
    if (!has(e, 'burst')) continue;
    const step = Math.min(dt, e.flight.life - e.flight.age);
    shift(e.pos, e.motion.vx * step, e.motion.vy * step);
    older(e.flight, dt);
    if (!spent(e.flight)) continue;

    const { x, y } = e.pos;
    const { radius, damage } = def(e, 'burst');
    const afloat = ships(game).filter((s) => s.hull.sinking === 0);
    if (onLand(game.harbors, x, y) || afloat.some((s) => pointInHull(s, x, y, 0))) {
      game.events.push({ type: 'explode', x, y });
      const thrower = e.owner === undefined ? null : playerById(game, e.owner) ?? null;
      for (const s of afloat) if (pointInHull(s, x, y, radius)) damageShip(game, s, damage, thrower);
    } else game.events.push({ type: 'splash', x, y });
    remove(e);
  }
}
