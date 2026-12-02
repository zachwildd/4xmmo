import { BRIG } from '../src/sim/classes.ts';
import { clamp } from '../src/sim/math.ts';
import { createShip, SAIL_NOTCHES, stepShip } from '../src/sim/ship.ts';
import type { Ship } from '../src/sim/ship.ts';
import { collideShip, HOME } from '../src/sim/world.ts';
import type { Entity, Player, System, World } from './world.ts';

// Sailing: every player gets a ship, steered by their input. The handling and
// the collision with land are the prototype's own (src/sim), unchanged.

export interface ShipEntity extends Entity {
  kind: 'ship';
  /** Player id of whoever sails her. */
  owner: number;
  ship: Ship;
}

const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

export function registerShips(world: World): void {
  world.registerKind<ShipEntity>({
    name: 'ship',
    publish: (e) => ({
      owner: e.owner,
      cls: e.ship.cls.name,
      x: round(e.ship.x),
      y: round(e.ship.y),
      heading: round(e.ship.heading, 4),
      vx: round(e.ship.vx),
      vy: round(e.ship.vy),
      angVel: round(e.ship.angVel, 4),
      rudder: round(e.ship.rudder),
      sail: round(e.ship.sail),
      sailNotch: e.ship.sailNotch,
      hp: e.ship.hp,
      maxHp: e.ship.maxHp,
      aground: e.ship.aground,
    }),
  });

  const sailing: System = {
    name: 'sailing',
    join(world: World, player: Player) {
      // New arrivals start in a line in open water south of the home harbour, bows to sea.
      const slot = [...world.all<ShipEntity>('ship')].length;
      const x = HOME.pier.x1 + 60 + (slot % 5) * 40;
      const y = HOME.pier.y1 + 60 + Math.floor(slot / 5) * 60;
      const ship = createShip(x, y, 0, BRIG);
      ship.heading = Math.PI / 2;
      ship.sailNotch = 0;
      const e = world.spawn<ShipEntity>({ kind: 'ship', owner: player.id, ship });
      ship.id = e.id;
      player.entity = e.id;
    },
    leave(world: World, player: Player) {
      world.remove(player.entity);
    },
    step(world: World, dt: number) {
      for (const e of world.all<ShipEntity>('ship')) {
        const input = world.players.get(e.owner)?.input;
        // Never trust the client: controls are clamped to what a helm can do.
        e.ship.sailNotch = input ? clamp(Math.round(input.sail), 0, SAIL_NOTCHES) : 0;
        stepShip(e.ship, { turn: input ? clamp(input.turn, -1, 1) : 0 }, dt);
        collideShip(e.ship, dt);
      }
    },
  };
  world.registerSystem(sailing);
}
