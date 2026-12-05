import type { Building } from './components/building.ts';
import type { Bullet } from './components/bullet.ts';
import type { Cannonball } from './components/cannonball.ts';
import type { Creature } from './components/creature.ts';
import type { Fighter } from './components/fighter.ts';
import type { Flight } from './components/flight.ts';
import type { Guns } from './components/guns.ts';
import type { Heading } from './components/heading.ts';
import type { Health } from './components/health.ts';
import type { Hull } from './components/hull.ts';
import type { Intent } from './components/intent.ts';
import type { Mooring } from './components/mooring.ts';
import type { Motion } from './components/motion.ts';
import type { Orders } from './components/orders.ts';
import type { Patrol } from './components/patrol.ts';
import type { Place } from './components/place.ts';
import type { Pos } from './components/pos.ts';
import type { Sails } from './components/sails.ts';
import type { Stack } from './components/stack.ts';
import type { Thrower } from './components/thrower.ts';
import type { World } from './game.ts';
import type { Storage } from './items.ts';
import type { KindId } from './kinds.ts';

// Entities: the things in the world. An entity is a plain object with an id, a kind, and
// whichever components that sort of thing has. Its kind (see kinds.ts) holds the numbers that
// never change; the entity holds only what does.
//
// A system asks for the entities that have the components it works on:
//
//   for (const e of each(game, 'pos', 'motion')) ...
//
// and the compiler then knows `e.pos` and `e.motion` are there.

export interface Entity {
  id: number;
  kind: KindId;
  /** Marked to leave the world at the next sweep. Until then `each` and `byId` pass over it. */
  removed?: true;
  /** The player it belongs to, by id, if it is anyone's. */
  owner?: number;

  // One optional field for each component that has state. Each is described in its own file in components/.
  building?: Building;
  bullet?: Bullet;
  cannonball?: Cannonball;
  creature?: Creature;
  fighter?: Fighter;
  flight?: Flight;
  guns?: Guns;
  heading?: Heading;
  health?: Health;
  hull?: Hull;
  intent?: Intent;
  mooring?: Mooring;
  motion?: Motion;
  orders?: Orders;
  patrol?: Patrol;
  place?: Place;
  pos?: Pos;
  sails?: Sails;
  stack?: Stack;
  storage?: Storage;
  thrower?: Thrower;
}

/** The name of a component an entity may have. */
export type Component = Exclude<keyof Entity, 'id' | 'kind' | 'removed' | 'owner'>;

/** An entity known to have these components. */
export type With<K extends Component> = Entity & Required<Pick<Entity, K>>;

/** Put a new entity of a kind into the world, with these components to begin with. It is given the next id, unless one is named. */
export function create(game: World & { nextId: number }, kind: KindId, components: Pick<Entity, Component | 'owner'>, id = game.nextId++): Entity {
  const entity: Entity = { id, kind, ...components };
  game.entities.push(entity);
  return entity;
}

/** Take an entity out of the world. It is only marked here, and goes at the next sweep, so that a system part-way through the list is not upset. */
export function remove(entity: Entity): void {
  entity.removed = true;
}

/** Drop every entity that has been removed. One line near the end of the tick. */
export function sweep(world: World): void {
  if (world.entities.some((e) => e.removed)) world.entities = world.entities.filter((e) => !e.removed);
}

/** The entity with this id, if it is in the world. */
export function byId(world: World, id: number): Entity | undefined {
  const entity = world.entities.find((e) => e.id === id);
  return entity?.removed ? undefined : entity;
}

/**
 * Every entity that has all of these components, oldest first. The list is scanned each time:
 * nothing is kept that could fall out of step with the entities themselves.
 */
export function* each<K extends Component>(world: World, ...has: K[]): Generator<With<K>> {
  next: for (const e of world.entities) {
    if (e.removed) continue;
    for (const k of has) if (e[k] === undefined) continue next;
    yield e as With<K>;
  }
}
