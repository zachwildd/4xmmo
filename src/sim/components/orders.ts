import { byId, each } from '../entities.ts';
import type { Entity, With } from '../entities.ts';
import { atHelm } from '../game.ts';
import type { Game, Player, World } from '../game.ts';
import { def } from '../kinds.ts';
import { attack } from '../orders/attack.ts';
import type { AttackOrder } from '../orders/attack.ts';
import { move } from '../orders/move.ts';
import type { MoveOrder } from '../orders/move.ts';
import { setSail } from './sails.ts';

// Orders: what a player has told a unit to do, the current order first. A unit is any entity
// that can be told: it works through its orders one at a time, and when there are none it stops
// where it is. An order decides, and does not act: it writes the unit's intent, as a player's
// held controls do, and the systems that move and fight do the rest.
//
// Each sort of order is a file of its own in ../orders/, which says whether it may be given and
// how it is carried out. Which sorts a unit takes is in its kind, so an order that only one kind
// of unit has is a file, a line in `ORDERS`, and its name in that kind's row.

/** One thing a unit can be told to do. */
export type Order = MoveOrder | AttackOrder;
/** The name of a sort of order. */
export type OrderSort = Order['do'];

export type Orders = Order[];

/** An entity that can be given orders. */
export type Unit = With<'orders' | 'intent' | 'pos'>;

/** What the file for a sort of order has to say. */
export interface OrderRule<O extends { do: string }> {
  /** Read one from something a client sent. Null if it is not one. */
  read(raw: Record<string, unknown>): O | null;
  /** May this unit be given it? Asked when it is given, and again each tick it is carried out. Its kind is known to take this sort. */
  can(world: World, unit: Unit, order: O): boolean;
  /** Carry it out for one tick, by writing the unit's intent. True when there is no more to do. */
  step(game: Game, unit: Unit, order: O, dt: number): boolean;
  /** Where it is to be done, for showing whoever gave it. Null if that is nowhere they know of. */
  at(world: World, order: O): { x: number; y: number } | null;
  /** What each of several units is to do when all are given it at once, in the same order as the units. Left out, each is given it as it is. */
  share?(units: Unit[], order: O): O[];
}

/** Every sort of order there is. */
export const ORDERS: { [S in OrderSort]: OrderRule<Extract<Order, { do: S }>> } = { move, attack };

/** What the file for this order's sort has to say of it. */
const ruleOf = (order: Order) => ORDERS[order.do] as OrderRule<Order>;

/** The most a unit will remember at once. */
export const MAX_ORDERS = 8;

/** Read an order from something a client sent. Null if it is not one. */
export function readOrder(raw: unknown): Order | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  return typeof o.do === 'string' && Object.hasOwn(ORDERS, o.do) ? ORDERS[o.do as OrderSort].read(o) : null;
}

/** Is it in a state to be under orders? Not while it is going down, and not while its owner is at the helm. */
function free(world: World, unit: Unit): boolean {
  return !(unit.hull && unit.hull.sinking > 0) && !atHelm(world, unit);
}

/** May this unit be given this order now? */
export function canOrder(world: World, unit: Unit, order: Order): boolean {
  return free(world, unit) && def(unit, 'orders').includes(order.do) && ruleOf(order).can(world, unit, order);
}

/** Where an order is to be done, or null if that is not known. */
export function orderedTo(world: World, order: Order): { x: number; y: number } | null {
  return ruleOf(order).at(world, order);
}

/** Of the entities with these ids, the units that are this player's, each once. */
export function unitsOf(world: World, who: Player, ids: number[]): Unit[] {
  return [...new Set(ids)].flatMap((id) => {
    const e: Entity | undefined = byId(world, id);
    return e?.orders && e.intent && e.pos && e.owner === who.id ? [e as Unit] : [];
  });
}

/** Give units an order: after those each already has, or in place of them. One that cannot do its share of it is given the order as it was, and one that cannot do that is left as it is. */
export function giveOrder(world: World, units: Unit[], order: Order, after: boolean): void {
  const able = units.filter((unit) => free(world, unit) && def(unit, 'orders').includes(order.do));
  const shares = (able.length > 1 && ruleOf(order).share?.(able, order)) || able.map(() => order);
  able.forEach((unit, i) => {
    const mine = [shares[i], order].find((o) => canOrder(world, unit, o));
    if (!mine) return;
    // Each has one of its own, since an order may keep count of how it is going.
    if (!after) unit.orders = [{ ...mine }];
    else if (unit.orders.length < MAX_ORDERS) unit.orders.push({ ...mine });
  });
}

/** Forget every order it has, and stop. */
export function standDown(unit: Entity): void {
  if (unit.orders?.length) unit.orders = [];
  if (unit.sails) setSail(unit.sails, 0);
}

/** Every unit under orders works at the first of them, and goes on to the next when that is done. After the last it stops. */
export function stepOrders(game: Game, dt: number): void {
  for (const unit of each(game, 'orders', 'intent', 'pos')) {
    if (!unit.orders.length) continue;
    if (!free(game, unit)) {
      unit.orders = [];
      continue;
    }
    const [order] = unit.orders;
    if (canOrder(game, unit, order) && !ruleOf(order).step(game, unit, order, dt)) continue;
    unit.orders.shift();
    if (!unit.orders.length) standDown(unit);
  }
}
