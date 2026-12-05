import { each } from '../entities.ts';
import type { Entity } from '../entities.ts';
import type { World } from '../game.ts';
import type { Storage } from '../items.ts';
import { kindDef } from '../kinds.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';
import { speed } from './motion.ts';

// Supply: something that keeps building sites around it in materials. A storehouse does,
// from what is stored in it, over a wide area. A ship does too, from her hold, while she
// lies stopped close by. It is only numbers.

export interface SupplyDef {
  /** Building sites within this distance are supplied from what is stored here, in metres. */
  range: number;
}

/** A ship supplies building sites within this distance while she is stopped, in metres. */
export const SUPPLY_RANGE = 90;

/** The ship that can serve a site right now: a player's, stopped within range. */
export function supplier(world: World, at: { x: number; y: number }): Ship | null {
  for (const ship of ships(world)) {
    if (ship.owner !== undefined && ship.hull.sinking === 0 && speed(ship.motion) <= 1 && Math.hypot(ship.pos.x - at.x, ship.pos.y - at.y) <= SUPPLY_RANGE) return ship;
  }
  return null;
}

/**
 * Every store that can serve a site right now, nearest kind first: the ship
 * lying close by, then any built storehouse whose area covers the site.
 */
export function sources(world: World, at: { x: number; y: number }, except: Entity | null = null): Storage[] {
  const out: Storage[] = [];
  const ship = supplier(world, at);
  if (ship) out.push(ship.storage);
  for (const e of each(world, 'pos', 'building', 'storage')) {
    const range = kindDef(e.kind).supply?.range;
    if (e === except || !e.building.built || !range) continue;
    if (Math.hypot(e.pos.x - at.x, e.pos.y - at.y) <= range) out.push(e.storage);
  }
  return out;
}
