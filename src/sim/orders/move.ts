import type { Entity } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { nearLand } from '../islands.ts';
import { clamp, wrapAngle } from '../math.ts';
import type { Intent } from '../components/intent.ts';
import { castOff } from '../components/mooring.ts';
import type { Ship } from '../components/hull.ts';
import { avoidLand } from '../components/patrol.ts';
import { orderSail, SAIL_NOTCHES } from '../components/sails.ts';

// The move order: go to a point and stop there. Only a ship can carry it out so far. She
// casts off if she is tied up, steers straight for the point, turns away from land in her
// way, shortens sail as she comes near, and takes it all in when she arrives.
//
// She does not find her way round an island that lies between: she will turn along its
// shore and may not get past. That wants a map of the sea to plan on, which there is not yet.

export interface MoveOrder {
  do: 'move';
  x: number;
  y: number;
}

/** Close enough to the point to count as there, in metres. */
export const ARRIVE = 25;
/** From this far off she comes in under easy sail. */
const SLOW = 90;
/** A point must be this clear of land to be sailed to, in metres. */
const CLEAR = 20;

/** May this be ordered at all? Checked when the order is given, and again each tick it is carried out. */
export function canMove(world: World, e: Entity, order: MoveOrder): boolean {
  return !!e.sails && !!e.hull && !nearLand(world.harbors, order.x, order.y, CLEAR);
}

/** Carry the order out for one tick, by writing the unit's intent. True when there is no more to do. */
export function stepMove(game: Game, e: Entity & { intent: Intent }, order: MoveOrder): boolean {
  if (!canMove(game, e, order)) return true;
  const ship = e as Ship;
  if (ship.mooring) castOff(ship);
  const dx = order.x - ship.pos.x;
  const dy = order.y - ship.pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist < ARRIVE) {
    orderSail(ship.sails, 0);
    return true;
  }
  orderSail(ship.sails, dist < SLOW ? 1 : SAIL_NOTCHES);
  // Land ahead is only in the way if it is nearer than where she is going.
  const dodge = avoidLand(ship, game.harbors, dist);
  e.intent.anchor = false;
  e.intent.turn = dodge !== 0 ? dodge : clamp(wrapAngle(Math.atan2(dy, dx) - ship.heading) * 2, -1, 1);
  return false;
}
