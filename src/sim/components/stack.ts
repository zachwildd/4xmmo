import { create, each, remove } from '../entities.ts';
import type { Game } from '../game.ts';
import { addItem, removeItem, storageStacks } from '../items.ts';
import type { ItemId, Storage } from '../items.ts';
import { def, KINDS } from '../kinds.ts';
import { TAU } from '../math.ts';
import { pointInHull } from './hull.ts';
import { isAboard } from './place.ts';

// Stack: a bundle of one item lying loose in the world, for whoever passes over it to collect.
// A ship with her player aboard takes it into her hold; a player on their own takes it into
// their pack. Whatever does not fit stays where it is, and in time it is lost.

export interface StackDef {
  /** Seconds it lies there before it is lost for good. */
  life: number;
  /** Seconds before it can be collected, so that it has a moment to scatter first. */
  settle: number;
  /** The most units in one bundle. More than that is set down as several. */
  bundle: number;
}

export interface Stack {
  item: ItemId;
  qty: number;
  /** Seconds since it was set down. */
  age: number;
  /** Game time when a player was last told this would not fit, so they are not told every step. */
  refusedAt: number;
}

/** How close a person on foot or swimming must be to pick something up, in metres. */
const REACH = 1.6;
/** How far outside a ship's hull she still gathers what floats, in metres. */
const SWEEP = 1.5;
/** Seconds between telling the same player again that something will not fit. */
const NAG = 4;

/** Put items into the world at a point, in bundles that scatter outward from it. */
export function dropItems(game: Game, x: number, y: number, item: ItemId, qty: number, scatter = 6): void {
  while (qty > 0) {
    const n = Math.min(qty, KINDS.drop.stack.bundle);
    qty -= n;
    const a = game.rng() * TAU;
    const r = game.rng() * scatter;
    const v = scatter > 0 ? 1 + game.rng() * 3 : 0;
    create(game, 'drop', {
      pos: { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r },
      motion: { vx: Math.cos(a) * v, vy: Math.sin(a) * v },
      stack: { item, qty: n, age: 0, refusedAt: -99 },
    });
  }
}

/** Everything kept in something goes into the world around a point. For when what held it is lost. */
export function spill(game: Game, from: Storage, x: number, y: number, scatter: number): void {
  for (const { id, qty } of storageStacks(from)) dropItems(game, x, y, id, removeItem(from, id, qty), scatter);
}

/** Every stack grows older, is lost when its time is up, and is collected by whoever is over it. */
export function stepStacks(game: Game, dt: number): void {
  for (const e of each(game, 'pos', 'stack')) {
    const { life, settle } = def(e, 'stack');
    const stack = e.stack;
    stack.age += dt;
    if (stack.age > life) {
      remove(e);
      continue;
    }
    if (stack.age < settle) continue;

    // Whoever is over it takes what they can; the rest stays for the next.
    for (const p of game.players) {
      const c = p.person;
      const ship = p.ship;
      let into: 'hold' | 'pack' | null = null;
      if (isAboard(c)) {
        if (ship.hull.sinking === 0 && pointInHull(ship, e.pos.x, e.pos.y, SWEEP)) into = 'hold';
      } else if (Math.hypot(c.pos.x - e.pos.x, c.pos.y - e.pos.y) < REACH) {
        into = 'pack';
      }
      if (!into) continue;

      const took = addItem(into === 'hold' ? ship.storage : c.storage, stack.item, stack.qty);
      if (took > 0) {
        stack.qty -= took;
        game.events.push({ type: 'pickup', item: stack.item, qty: took, into, to: p.id });
      }
      if (stack.qty <= 0) break;
      if (game.time - stack.refusedAt > NAG) {
        stack.refusedAt = game.time;
        game.events.push({ type: 'no-room', item: stack.item, into, to: p.id });
      }
    }
    if (stack.qty <= 0) remove(e);
  }
}
