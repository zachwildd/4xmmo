import { byId } from '../entities.ts';
import type { Entity } from '../entities.ts';
import type { Game, World } from '../game.ts';
import { def } from '../kinds.ts';
import { clamp, wrapAngle } from '../math.ts';
import { GUN_RANGE, MUZZLE_SPEED, orderFire } from '../components/guns.ts';
import type { Ship } from '../components/hull.ts';
import type { Intent } from '../components/intent.ts';
import { castOff } from '../components/mooring.ts';
import { avoidLand } from '../components/patrol.ts';
import { speed } from '../components/motion.ts';
import { orderSail, SAIL_NOTCHES, topSpeed } from '../components/sails.ts';

// The attack order: sink a ship. Only a ship with guns can carry it out so far. She casts
// off if she is tied up, chases under full sail, and as she comes into range turns to put
// the other ship on her beam and shortens sail. Each broadside fires when the other ship
// lies in front of its guns. The order is done when the other ship goes down or is gone.
//
// She does not keep clear of ships in her line of fire, does not give up a chase she is
// losing, and like the move order does not find her way round an island.

export interface AttackOrder {
  do: 'attack';
  /** The ship to sink, by id. */
  target: number;
}

// These three are parts of the range of a gun.
/** Further off than this she chases bow on; nearer, she starts to turn her side to the other ship. */
const CLOSE = 0.75;
/** From this near she holds the other ship square on her beam. */
const ABEAM = 0.5;
/** In range she carries sail for this much more than the other ship is making, in metres a second. */
const KEEP_UP = 0.5;
/** She fires from no further than this, so that shot does not fall short. */
const FIRE = 0.9;

/** The ship an attack order names, if she is still there to be attacked by this unit. */
export function attackTarget(world: World, e: Entity, order: AttackOrder): Ship | null {
  const t = byId(world, order.target);
  if (!t?.hull || !t.health || !t.pos || t === e || t.hull.sinking > 0) return null;
  // Not one of her own side.
  if (t.owner !== undefined && t.owner === e.owner) return null;
  return t as Ship;
}

/** May this be ordered at all? Checked when the order is given, and again each tick it is carried out. */
export function canAttack(world: World, e: Entity, order: AttackOrder): boolean {
  return !!e.sails && !!e.hull && !!e.guns && attackTarget(world, e, order) !== null;
}

/** Carry the order out for one tick, by writing the unit's intent and firing what bears. True when there is no more to do. */
export function stepAttack(game: Game, e: Entity & { intent: Intent }, order: AttackOrder): boolean {
  if (!canAttack(game, e, order)) return true;
  const ship = e as Ship;
  const target = attackTarget(game, e, order)!;
  if (ship.mooring) castOff(ship);

  // Aim at where the other ship will be when shot gets there, as seen from this one: shot keeps the way of the ship that fired it.
  const gap = Math.hypot(target.pos.x - ship.pos.x, target.pos.y - ship.pos.y);
  const flight = gap / MUZZLE_SPEED;
  const dx = target.pos.x + (target.motion.vx - ship.motion.vx) * flight - ship.pos.x;
  const dy = target.pos.y + (target.motion.vy - ship.motion.vy) * flight - ship.pos.y;
  const range = Math.hypot(dx, dy) / GUN_RANGE;

  // In the ship's own frame: how far ahead of midships the aim point lies, and how far out to starboard.
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const ahead = dx * fx + dy * fy;
  const abeam = -dx * fy + dy * fx;
  const side = abeam > 0 ? 1 : 0;
  // A broadside goes straight out from her side, so it bears when the other ship is level with her guns.
  if (Math.abs(abeam) < FIRE * GUN_RANGE && Math.abs(ahead) < def(target, 'hull').length * 0.35) orderFire(ship, side);

  // Chasing, all the sail she has. In range, the least that keeps up with the other ship, so she neither runs past nor is left behind.
  let notch = SAIL_NOTCHES;
  if (range <= CLOSE) {
    const pace = speed(target.motion) + KEEP_UP;
    notch = 1;
    while (notch < SAIL_NOTCHES && topSpeed(def(ship, 'sails'), notch / SAIL_NOTCHES) < pace) notch++;
  }
  orderSail(ship.sails, notch);
  e.intent.anchor = false;
  const dodge = avoidLand(ship, game.harbors, range * GUN_RANGE);
  if (dodge !== 0) {
    e.intent.turn = dodge;
    return false;
  }
  // Far off she steers for the other ship. As the range closes she turns away, to whichever side is the shorter turn, until she is beam on.
  const swing = (clamp((CLOSE - range) / (CLOSE - ABEAM), 0, 1) * Math.PI) / 2;
  const bearing = Math.atan2(dy, dx);
  const want = bearing + (abeam > 0 ? -swing : swing);
  e.intent.turn = clamp(wrapAngle(want - ship.heading) * 2, -1, 1);
  return false;
}
