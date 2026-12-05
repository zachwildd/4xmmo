import { clamp, wrapAngle } from './math.ts';
import { SAIL_NOTCHES } from './ship.ts';
import type { Ship } from './ship.ts';
import { nearLand } from './islands.ts';
import type { Harbor } from './islands.ts';
import { def } from './kinds.ts';

/**
 * A patrol: hold a course for a while, dodge islands, never stray far from the player.
 * The ship's class picks the flavour: 'wander' changes course often, 'steady' rarely,
 * and 'flee' piles on sail and runs whenever the player gets close.
 */
export interface AiState {
  course: number;
  timer: number;
}

const LEASH = 450;
const FLEE_RANGE = 180;

/** Returns the rudder order (-1..1) for this step. */
export function aiTurn(
  ship: Ship,
  ai: AiState,
  player: Ship,
  harbors: Harbor[],
  rng: () => number,
  dt: number,
): number {
  const behaviour = def(ship, 'patrol').behaviour;
  const dx = player.x - ship.x;
  const dy = player.y - ship.y;
  const range = Math.hypot(dx, dy);

  ai.timer -= dt;
  if (ai.timer <= 0) {
    ai.timer = behaviour === 'steady' ? 40 + rng() * 30 : 15 + rng() * 15;
    ai.course = range > LEASH ? Math.atan2(dy, dx) + (rng() - 0.5) : rng() * Math.PI * 2 - Math.PI;
  }

  const fleeing = behaviour === 'flee' && range < FLEE_RANGE && player.sinking === 0;
  ship.sailNotch = fleeing ? SAIL_NOTCHES : SAIL_NOTCHES - 1;
  if (fleeing) {
    ai.course = Math.atan2(-dy, -dx);
    ai.timer = Math.max(ai.timer, 8);
  }

  // Land ahead? Turn away from it, and keep the new course for a while.
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  for (const d of [0, 60, 130]) {
    const isl = nearLand(harbors, ship.x + fx * d, ship.y + fy * d, 35);
    if (!isl) continue;
    const toStarboard = fx * (isl.y - ship.y) - fy * (isl.x - ship.x) > 0;
    const turn = toStarboard ? -1 : 1;
    ai.course = ship.heading + turn * 0.8;
    ai.timer = Math.max(ai.timer, 6);
    return turn;
  }

  return clamp(wrapAngle(ai.course - ship.heading) * 2, -1, 1);
}
