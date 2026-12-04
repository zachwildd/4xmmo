import { each } from '../entities.ts';
import type { World } from '../game.ts';
import { def, has } from '../kinds.ts';
import { slow } from './motion.ts';
import { shift } from './pos.ts';

// Drift: something set moving that nothing drives, which carries on and comes to a stop.
// It is only numbers: an entity holds nothing for it beyond its position and motion.

export interface DriftDef {
  /** How quickly it loses its speed: the fraction lost in a second, while it is still moving fast. */
  drag: number;
}

/** Everything adrift moves on by its speed, and loses some of it. */
export function stepDrift(world: World, dt: number): void {
  for (const e of each(world, 'pos', 'motion')) {
    if (!has(e, 'drift')) continue;
    shift(e.pos, e.motion.vx * dt, e.motion.vy * dt);
    slow(e.motion, Math.max(0, 1 - def(e, 'drift').drag * dt));
  }
}
