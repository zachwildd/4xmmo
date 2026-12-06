import { each } from '../entities.ts';
import type { Entity } from '../entities.ts';
import { crewed } from '../game.ts';
import type { Game, World } from '../game.ts';
import { attackTarget, canAttack, stepAttack } from '../orders/attack.ts';
import type { AttackOrder } from '../orders/attack.ts';
import { canGather, gatherTarget, stepGather } from '../orders/gather.ts';
import type { GatherOrder } from '../orders/gather.ts';
import { canMove, stepMove } from '../orders/move.ts';
import type { MoveOrder } from '../orders/move.ts';
import type { Ship } from './hull.ts';

// Orders: what a player has told a unit to do, the current order first. A unit works through
// them one at a time, and when there are none it does nothing. Each kind of order is a file
// of its own in ../orders/, which says whether it may be given and how it is carried out.
// Only the unit's owner is told what its orders are.

/** One thing a unit can be told to do. A new kind of order is a new file in ../orders/ and a new line in each list below. */
export type Order = MoveOrder | AttackOrder | GatherOrder;

export type Orders = Order[];

/** The most a unit will remember at once. */
export const MAX_ORDERS = 8;

/** Read an order from something a client sent. Null if it is not one. */
export function readOrder(raw: unknown): Order | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (o.do === 'move' && num(o.x) && num(o.y)) return { do: 'move', x: o.x, y: o.y };
  if (o.do === 'attack' && num(o.target)) return { do: 'attack', target: o.target };
  if (o.do === 'gather' && num(o.from)) return { do: 'gather', from: o.from };
  return null;
}

/** May this unit be given this order now? */
export function canOrder(world: World, e: Entity, order: Order): boolean {
  if (!e.orders || !e.intent || (e.hull && e.hull.sinking > 0)) return false;
  // A ship with her owner aboard is theirs to sail.
  if (e.hull && crewed(world, e as Ship)) return false;
  switch (order.do) {
    case 'move':
      return canMove(world, e, order);
    case 'attack':
      return canAttack(world, e, order);
    case 'gather':
      return canGather(world, e, order);
  }
}

/** Where an order takes a unit: the point it names, or where the thing it names is now. Null if that thing is gone. */
export function orderPoint(world: World, e: Entity, order: Order): { x: number; y: number } | null {
  switch (order.do) {
    case 'move':
      return order;
    case 'attack':
      return attackTarget(world, e, order)?.pos ?? null;
    case 'gather':
      return gatherTarget(world, e, order)?.pos ?? null;
  }
}

/** Give a unit an order: after those it already has, or in place of them. */
export function giveOrder(e: Entity & { orders: Orders }, order: Order, after: boolean): void {
  if (!after) e.orders = [order];
  else if (e.orders.length < MAX_ORDERS) e.orders.push(order);
}

/** Forget every order a unit has. */
export function clearOrders(e: Entity): void {
  if (e.orders?.length) e.orders = [];
}

/** Every unit under orders works at the first of them, and goes on to the next when that is done. */
export function stepOrders(game: Game): void {
  for (const e of each(game, 'orders', 'intent')) {
    if (e.orders.length === 0) continue;
    // Going down, or with her owner aboard, she is under no orders.
    if ((e.hull && e.hull.sinking > 0) || (e.hull && crewed(game, e as Ship))) {
      clearOrders(e);
      continue;
    }
    const order = e.orders[0];
    let done: boolean;
    switch (order.do) {
      case 'move':
        done = stepMove(game, e, order);
        break;
      case 'attack':
        done = stepAttack(game, e, order);
        break;
      case 'gather':
        done = stepGather(game, e, order);
        break;
    }
    if (done) e.orders.shift();
  }
}
