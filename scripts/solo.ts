import { createCharacter } from '../src/sim/character.ts';
import { buildings } from '../src/sim/components/building.ts';
import type { Building, BuildingEntity } from '../src/sim/components/building.ts';
import type { Character } from '../src/sim/character.ts';
import { addPlayer, createWorld } from '../src/sim/game.ts';
import type { Game, Player, World } from '../src/sim/game.ts';
import { STARTING_GRENADES } from '../src/sim/grenades.ts';
import { addItem } from '../src/sim/items.ts';
import { remove } from '../src/sim/entities.ts';
import { createShip, ships } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import type { KindId } from '../src/sim/kinds.ts';

// The world has no viewpoint: the rules treat every player alike, and a client keeps who it is
// beside the world. The checks mostly follow one player about, so here a world is given one.

/** A building with what the checks read of it laid out flat on it: where it is, and how its job stands. */
export type FlatBuilding = BuildingEntity & Readonly<Building> & { readonly x: number; readonly y: number; readonly rot: number };

/** The same building, readable flat. What is added is not part of it: it is not saved, sent or copied. */
export function flatBuilding(e: BuildingEntity): FlatBuilding {
  if ('rot' in e) return e as FlatBuilding;
  const b = (k: keyof Building) => ({ get: () => e.building[k] });
  return Object.defineProperties(e, {
    x: { get: () => e.pos.x },
    y: { get: () => e.pos.y },
    rot: { get: () => e.heading },
    built: b('built'),
    delivered: b('delivered'),
    upgrade: b('upgrade'),
    demolish: b('demolish'),
    missing: b('missing'),
    fixed: b('fixed'),
  }) as FlatBuilding;
}

/** Everything built or planned in a world, oldest first, each readable flat. */
export function buildingsOf(world: World): FlatBuilding[] {
  return [...buildings(world)].map(flatBuilding);
}

/** One player to follow: `local` is them, `player` the ship they sail, `character` their body. */
export interface Viewpoint {
  readonly local: Player;
  /** Follows them from ship to ship. Setting it puts them in another. */
  player: Ship;
  readonly character: Character;
  /** Every ship in the world. Setting it takes every other ship out of the world. */
  ships: Ship[];
}

/** The same world, with one of its players to follow. */
export function seenBy<W extends World>(world: W, who: Player): W & Viewpoint {
  return Object.defineProperties(world, {
    local: { value: who },
    player: { get: () => who.ship, set: (ship: Ship) => { who.ship = ship; } },
    character: { get: () => who.character },
    ships: {
      get: () => ships(world),
      set: (keep: Ship[]) => {
        for (const s of ships(world)) if (!keep.includes(s)) remove(s);
        world.entities = world.entities.filter((e) => !e.removed);
      },
    },
  }) as W & Viewpoint;
}

/** A ship on her own, in no world: for checks of how one handles, and for making one to put somewhere by hand. */
export function loneShip(kind: KindId = 'brig', x = 0, y = 0): Ship {
  return createShip({ entities: [], nextId: 1 } as unknown as Game, kind, x, y);
}

/** Put a ship that is nobody's into a world at a point, with this id if one is given. */
export function shipAt(g: Game, x: number, y: number, kind: KindId = 'brig', id?: number): Ship {
  const ship = createShip(g, kind, x, y);
  if (id !== undefined) ship.id = id;
  return ship;
}

/**
 * A world with one player in it, for the checks. It is built as a server builds one, and the
 * player joins as anyone does: on the beach, their ship in a berth. Given a point instead of
 * 'home', they are put at the helm of a fresh ship there.
 */
export function soloGame(seed = 1, start: 'home' | { x: number; y: number } = 'home', kind: KindId = 'brig'): Game & Viewpoint {
  const g = createWorld(seed);
  const p = addPlayer(g, 'You', kind);
  if (start !== 'home') {
    delete p.ship.mooring;
    Object.assign(p.ship, loneShip(kind, start.x, start.y), { id: p.ship.id, owner: p.id });
    Object.assign(p.character, createCharacter(p.ship));
    addItem(p.character.pack, 'grenade', STARTING_GRENADES);
  }
  return seenBy(g, p);
}
