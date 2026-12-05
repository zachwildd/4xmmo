import type { GameEvent, World } from '../sim/game.ts';
import { Effects } from './effects.ts';
import { Wake } from './wake.ts';
import { ships } from '../sim/components/hull.ts';

// The scenery: what is drawn of the world that the world does not hold. Smoke, splashes and
// wakes are kept from frame to frame and moved along here. Nothing but drawing reads them.

export interface Scenery {
  effects: Effects;
  /** The wake behind each ship, by ship id. */
  wakes: Map<number, Wake>;
}

export function createScenery(): Scenery {
  return { effects: new Effects(), wakes: new Map() };
}

/** Answer what has happened in the world with splashes and smoke, and move everything along by this frame's time. */
export function updateScenery(sc: Scenery, world: World, events: GameEvent[], dt: number): void {
  for (const e of events) sc.effects.spawn(e);
  sc.effects.update(dt);
  for (const ship of ships(world)) {
    let wake = sc.wakes.get(ship.id);
    if (!wake) sc.wakes.set(ship.id, (wake = new Wake()));
    wake.update(ship, dt);
  }
  for (const id of sc.wakes.keys()) if (!ships(world).some((ship) => ship.id === id)) sc.wakes.delete(id);
}
