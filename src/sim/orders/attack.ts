import type { OrderRule, Unit } from '../components/orders.ts';
import { fireAt, gunReach, shotSpeed } from '../components/guns.ts';
import type { Ship } from '../components/hull.ts';
import { sameOwner } from '../components/hull.ts';
import { speed } from '../components/motion.ts';
import { avoidLand } from '../components/patrol.ts';
import { SAIL_NOTCHES, setSail, topSpeed } from '../components/sails.ts';
import { byId } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { clamp, wrapAngle } from '../math.ts';

// The attack order: sink a ship. Only a ship with guns can carry it out so far; something that
// drives or flies would fight in a way of its own, and is a line more in `can` and in `step`.
//
// She chases under full sail, and as she comes into range turns to put the other ship on her beam
// and shortens sail. Her guns fire whenever the other ship is in range and they can be swung to
// bear on it. It is done when the other ship goes down or is gone. It is fought with her guns
// alone: torpedoes and RPGs are for whoever is at her helm. A chase she is not winning is given up
// after a while, and whoever gave the order is told.
//
// She does not keep clear of other ships, and like the move order does not find her way round an island.

export interface AttackOrder {
  do: 'attack';
  /** The ship to sink, by id. */
  target: number;
  /** The moment in the world's time since which she has been out of range and not gaining. Left out while she is not. */
  losing?: number;
}

// These are parts of the reach of her guns, which is that of whichever of them throws least far.
/** Further off than this she chases bow on; nearer, she starts to turn her side to the other ship. */
const CLOSE = 0.75;
/** From this near she holds the other ship square on her beam. */
const ABEAM = 0.5;
/** She fires from no further than this, so that shot does not fall short. */
const FIRE = 0.9;
/** In range she carries sail for this much more than the other ship is making, in metres a second. */
const KEEP_UP = 0.5;
/** A chase is being lost if the other ship is making off at no less than this much under her own best speed, in metres a second. */
const GAINING = 0.5;
/** She gives a chase up after losing it for this many seconds on end. */
const GIVE_UP = 30;

export const attack: OrderRule<AttackOrder> = {
  read: ({ target }) => (Number.isInteger(target) ? { do: 'attack', target: target as number } : null),
  can(world, unit, order) {
    const target = targetOf(world, order);
    // Every range below is measured in reaches of her guns, so she must have one fitted.
    return target !== null && target !== unit && !!unit.hull && !!unit.sails && !!unit.guns && !sameOwner(unit as Unit & Ship, target) && gunReach(unit as Unit & Ship) > 0;
  },
  step(game, unit, order) {
    const [ship, target] = [unit as Unit & Ship, targetOf(game, order)!];
    if (!isLosing(ship, target)) delete order.losing;
    else if (game.time - (order.losing ??= game.time) > GIVE_UP) {
      game.events.push({ type: 'gave-up', x: ship.pos.x, y: ship.pos.y, ship: ship.kind, chased: target.kind, to: ship.owner });
      return true;
    }
    fight(game, ship, target);
    return false;
  },
  at: (world, order) => targetOf(world, order)?.pos ?? null,
};

/** The ship an attack order names, if she is still afloat. */
function targetOf(world: World, { target }: AttackOrder): Ship | null {
  const ship = byId(world, target);
  return ship?.hull?.sinking === 0 ? (ship as Ship) : null;
}

/** Is the other ship out of range, and making off as fast as this one can follow? */
function isLosing(ship: Ship, target: Ship): boolean {
  const [dx, dy] = [target.pos.x - ship.pos.x, target.pos.y - ship.pos.y];
  const gap = Math.hypot(dx, dy);
  const away = (target.motion.vx * dx + target.motion.vy * dy) / (gap || 1);
  return gap > gunReach(ship) * FIRE && away > topSpeed(ship) - GAINING;
}

/** A ship fights another for one tick. */
function fight(game: Game, ship: Unit & Ship, target: Ship): void {
  // Aim at where the other ship will be when shot gets there. Shot leaves at the speed of the gun whatever way she is going.
  const reach = gunReach(ship);
  const flight = Math.hypot(target.pos.x - ship.pos.x, target.pos.y - ship.pos.y) / shotSpeed(ship);
  const aim = { x: target.pos.x + target.motion.vx * flight, y: target.pos.y + target.motion.vy * flight };
  const [dx, dy] = [aim.x - ship.pos.x, aim.y - ship.pos.y];
  const range = Math.hypot(dx, dy) / reach;

  // Her turrets are kept on the other ship as she closes, so that they are ready when she is in range.
  ship.intent.aimAt = aim;
  if (range < FIRE) fireAt(game, ship, aim.x, aim.y);

  // Chasing, all the sail she has. In range, the least that keeps up with the other ship, so she neither runs past nor is left behind.
  let notch = SAIL_NOTCHES;
  if (range <= CLOSE) {
    notch = 1;
    while (notch < SAIL_NOTCHES && topSpeed(ship, notch / SAIL_NOTCHES) < speed(target.motion) + KEEP_UP) notch++;
  }
  setSail(ship.sails, notch);

  // Far off she steers for the other ship. As the range closes she turns away, to whichever side is the shorter turn, until she is beam on.
  const toStarboard = -dx * Math.sin(ship.heading) + dy * Math.cos(ship.heading) > 0;
  const swing = (clamp((CLOSE - range) / (CLOSE - ABEAM), 0, 1) * Math.PI) / 2;
  const want = Math.atan2(dy, dx) + (toStarboard ? -swing : swing);
  ship.intent.turn = avoidLand(ship, range * reach) || clamp(wrapAngle(want - ship.heading) * 2, -1, 1);
}
