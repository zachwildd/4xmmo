import { createCharacter } from '../src/sim/character.ts';
import type { Character } from '../src/sim/character.ts';
import { BRIG } from '../src/sim/classes.ts';
import type { ShipClass } from '../src/sim/classes.ts';
import { addPlayer, createWorld } from '../src/sim/game.ts';
import type { Game, Player, World } from '../src/sim/game.ts';
import { STARTING_GRENADES } from '../src/sim/grenades.ts';
import { addItem } from '../src/sim/items.ts';
import { createShip } from '../src/sim/ship.ts';
import type { Ship } from '../src/sim/ship.ts';

// The world has no viewpoint: the rules treat every player alike, and a client keeps who it is
// beside the world. The checks mostly follow one player about, so here a world is given one.

/** One player to follow: `local` is them, `player` the ship they sail, `character` their body. */
export interface Viewpoint {
  readonly local: Player;
  /** Follows them from ship to ship. Setting it puts them in another. */
  player: Ship;
  readonly character: Character;
}

/** The same world, with one of its players to follow. */
export function seenBy<W extends World>(world: W, who: Player): W & Viewpoint {
  return Object.defineProperties(world, {
    local: { value: who },
    player: { get: () => who.ship, set: (ship: Ship) => { who.ship = ship; } },
    character: { get: () => who.character },
  }) as W & Viewpoint;
}

/**
 * A world with one player in it, for the checks. It is built as a server builds one, and the
 * player joins as anyone does: on the beach, their ship in a berth. Given a point instead of
 * 'home', they are put at the helm of a fresh ship there.
 */
export function soloGame(seed = 1, start: 'home' | { x: number; y: number } = 'home', cls: ShipClass = BRIG): Game & Viewpoint {
  const g = createWorld(seed);
  const p = addPlayer(g, 'You', cls);
  if (start !== 'home') {
    Object.assign(p.ship, createShip(start.x, start.y, p.ship.id, cls), { owner: p.id });
    Object.assign(p.character, createCharacter(p.ship));
    addItem(p.character.pack, 'grenade', STARTING_GRENADES);
  }
  return seenBy(g, p);
}
