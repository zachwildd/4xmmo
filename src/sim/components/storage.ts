import { each } from '../entities.ts';
import type { With } from '../entities.ts';
import type { Player, World } from '../game.ts';
import type { Storage } from '../items.ts';
import { kindDef } from '../kinds.ts';
import { ships } from './hull.ts';
import { speed } from './motion.ts';
import { isAboard, isSwimming } from './place.ts';

// Storage: room to keep goods in. What an entity holds for it is a Storage (see items.ts):
// how much it has room for, and what is in it.

export interface StorageDef {
  /** How much it holds, in the units every item's volume is in. */
  capacity: number;
  /** Anyone may open it, so everyone is told what is inside. Without this, only whoever it belongs to is. */
  open?: true;
}

/** Something built that goods can be kept in. */
export type Container = With<'pos' | 'building' | 'storage'>;

/** How close a person must stand to a container's edge to open it, in metres. */
const OPEN_REACH = 1.8;

/** The built chest or storehouse the player is standing at, if any. */
export function nearContainer(world: World, who: Player): Container | null {
  const c = who.person;
  if (isAboard(c) || isSwimming(c)) return null;
  let best: Container | null = null;
  let bestD = Infinity;
  for (const e of each(world, 'pos', 'building', 'storage')) {
    if (!e.building.built) continue;
    const d = Math.hypot(e.pos.x - c.pos.x, e.pos.y - c.pos.y) - (kindDef(e.kind).footprint?.radius ?? 1);
    if (d < OPEN_REACH && d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * What a container trades with when the player opens it. A storehouse serves
 * its whole area, so it loads and unloads the player's ship when she lies
 * stopped anywhere in it; otherwise, and for a chest, it is the player's pack.
 */
export function counterpart(world: World, e: Container, who: Player): { storage: Storage; name: string } {
  const range = kindDef(e.kind).supply?.range;
  // The ship they sail if she is in reach, otherwise any other of theirs that is.
  const theirs = [who.ship, ...ships(world).filter((o) => o.owner === who.id && o !== who.ship)];
  for (const ship of theirs) {
    if (range && ship.hull.sinking === 0 && speed(ship.motion) <= 1 && Math.hypot(ship.pos.x - e.pos.x, ship.pos.y - e.pos.y) <= range) return { storage: ship.storage, name: `${kindDef(ship.kind).name}'s hold` };
  }
  return { storage: who.person.storage, name: 'On you' };
}
