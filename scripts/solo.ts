import { createCharacter } from '../src/sim/character.ts';
import { BRIG } from '../src/sim/classes.ts';
import type { ShipClass } from '../src/sim/classes.ts';
import { addPlayer, createWorld } from '../src/sim/game.ts';
import type { Game } from '../src/sim/game.ts';
import { STARTING_GRENADES } from '../src/sim/grenades.ts';
import { addItem } from '../src/sim/items.ts';
import { createShip } from '../src/sim/ship.ts';

/**
 * A world with one player in it, for the checks. It is built as a server builds one, and the
 * player joins as anyone does: on the beach, their ship in a berth. Given a point instead of
 * 'home', they are put at the helm of a fresh ship there. They are also the world's viewpoint.
 */
export function soloGame(seed = 1, start: 'home' | { x: number; y: number } = 'home', cls: ShipClass = BRIG): Game {
  const g = createWorld(seed);
  const p = addPlayer(g, 'You', cls);
  if (start !== 'home') {
    Object.assign(p.ship, createShip(start.x, start.y, p.ship.id, cls), { owner: p.id });
    Object.assign(p.character, createCharacter(p.ship));
    addItem(p.character.pack, 'grenade', STARTING_GRENADES);
  }
  g.local = p;
  g.player = p.ship;
  g.character = p.character;
  return g;
}
