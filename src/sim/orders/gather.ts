import { byId, each } from '../entities.ts';
import type { Entity, With } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { nearLand } from '../islands.ts';
import { ITEMS, storageUsed } from '../items.ts';
import { clamp, wrapAngle } from '../math.ts';
import type { Ship } from '../components/hull.ts';
import type { Intent } from '../components/intent.ts';
import { castOff } from '../components/mooring.ts';
import { avoidLand } from '../components/patrol.ts';
import { orderSail, SAIL_NOTCHES } from '../components/sails.ts';

// The gather order: take loose goods out of the sea. Only a ship can carry it out so far.
// She casts off if she is tied up, sails to the goods she was pointed at and runs over them,
// which takes them into her hold. Then she goes on to whatever else floats close by, nearest
// first, so one order clears the cargo of a wreck. The order is done when nothing she has
// room for is left near her.
//
// She does not bring what she gathers home: that is a move order given after this one.
// Like the move order, she does not find her way round an island.

export interface GatherOrder {
  do: 'gather';
  /** The loose goods to start with, by id. */
  from: number;
}

type Goods = With<'pos' | 'stack'>;

/** Once the goods she was sent for are aboard, she goes on to others no further off than this, in metres. */
const NEARBY = 70;
/** Goods must float this clear of land for her to go after them, in metres. */
const CLEAR = 20;
/** From this far off she comes in under easy sail, so she does not run past. */
const SLOW = 60;

/** Could she take these aboard? They must float clear of land, and she must have room for at least one. */
function gatherable(world: World, ship: Entity, goods: Entity): goods is Goods {
  if (!goods.pos || !goods.stack || !ship.storage) return false;
  if (ship.storage.capacity - storageUsed(ship.storage) < ITEMS[goods.stack.item].volume) return false;
  return !nearLand(world.harbors, goods.pos.x, goods.pos.y, CLEAR);
}

/** The goods a gather order has her after now: those it names while they are there, then the nearest close by. Null when there is nothing left for her. */
export function gatherTarget(world: World, e: Entity, order: GatherOrder): Goods | null {
  const named = byId(world, order.from);
  if (named && gatherable(world, e, named)) return named;
  if (!e.pos) return null;
  let best: Goods | null = null;
  let bestD = NEARBY;
  for (const goods of each(world, 'pos', 'stack')) {
    const d = Math.hypot(goods.pos.x - e.pos.x, goods.pos.y - e.pos.y);
    if (d < bestD && gatherable(world, e, goods)) {
      bestD = d;
      best = goods;
    }
  }
  return best;
}

/** May this be ordered at all? Checked when the order is given, and again each tick it is carried out. */
export function canGather(world: World, e: Entity, order: GatherOrder): boolean {
  return !!e.sails && !!e.hull && !!e.storage && gatherTarget(world, e, order) !== null;
}

/** Carry the order out for one tick, by writing the unit's intent. True when there is no more to do. */
export function stepGather(game: Game, e: Entity & { intent: Intent }, order: GatherOrder): boolean {
  if (!canGather(game, e, order)) return true;
  const ship = e as Ship;
  const goods = gatherTarget(game, e, order)!;
  if (ship.mooring) castOff(ship);
  const dx = goods.pos.x - ship.pos.x;
  const dy = goods.pos.y - ship.pos.y;
  const dist = Math.hypot(dx, dy);
  orderSail(ship.sails, dist < SLOW ? 1 : SAIL_NOTCHES);
  const dodge = avoidLand(ship, game.harbors, dist);
  e.intent.anchor = false;
  e.intent.gather = true;
  e.intent.turn = dodge !== 0 ? dodge : clamp(wrapAngle(Math.atan2(dy, dx) - ship.heading) * 2, -1, 1);
  return false;
}
