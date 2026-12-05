import { each } from '../entities.ts';
import type { Entity } from '../entities.ts';
import { crewed } from '../game.ts';
import type { Game } from '../game.ts';
import { canMove, stepMove } from '../orders/move.ts';
import type { MoveOrder } from '../orders/move.ts';
import type { Ship } from './hull.ts';

// Orders: what a player has told a unit to do, the current order first. A unit works through
// them one at a time, and when there are none it does nothing. Each kind of order is a file
// of its own in ../orders/, which says whether it may be given and how it is carried out.
// Only the unit's owner is told what its orders are.

/** One thing a unit can be told to do. A new kind of order is a new file in ../orders/ and a new line in each list below. */
export type Order = MoveOrder;

export type Orders = Order[];

/** The most a unit will remember at once. */
export const MAX_ORDERS = 8;

/** Read an order from something a client sent. Null if it is not one. */
export function readOrder(raw: unknown): Order | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (o.do === 'move' && num(o.x) && num(o.y)) return { do: 'move', x: o.x, y: o.y };
  return null;
}

/** May this unit be given this order now? */
export function canOrder(game: Game, e: Entity, order: Order): boolean {
  if (!e.orders || !e.intent || (e.hull && e.hull.sinking > 0)) return false;
  // A ship with her owner aboard is theirs to sail.
  if (e.hull && crewed(game, e as Ship)) return false;
  switch (order.do) {
    case 'move':
      return canMove(game, e, order);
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
    }
    if (done) e.orders.shift();
  }
}
