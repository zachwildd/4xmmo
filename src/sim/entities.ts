import type { Breakage } from './components/breakage.ts';
import type { Cannonball } from './components/cannonball.ts';
import type { Flight } from './components/flight.ts';
import type { Gold } from './components/gold.ts';
import type { Guns } from './components/guns.ts';
import type { Heading } from './components/heading.ts';
import type { Health } from './components/health.ts';
import type { Hull } from './components/hull.ts';
import type { Intent } from './components/intent.ts';
import type { Motion } from './components/motion.ts';
import type { Orders } from './components/orders.ts';
import type { Patrol } from './components/patrol.ts';
import type { Pos } from './components/pos.ts';
import type { Sails } from './components/sails.ts';
import type { Torpedo } from './components/torpedo.ts';
import type { FactionId } from './factions.ts';
import type { World } from './game.ts';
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
  /** The faction it belongs to, if it is a ship that sails herself. */
  faction?: FactionId;

  // One optional field for each component that has state. Each is described in its own file in components/.
  breakage?: Breakage;
  cannonball?: Cannonball;
  flight?: Flight;
  gold?: Gold;
  guns?: Guns;
  heading?: Heading;
  health?: Health;
  hull?: Hull;
  intent?: Intent;
  motion?: Motion;
  orders?: Orders;
  patrol?: Patrol;
  pos?: Pos;
  sails?: Sails;
  torpedo?: Torpedo;
}

/** The name of a component an entity may have. */
export type Component = Exclude<keyof Entity, 'id' | 'kind' | 'removed' | 'owner' | 'faction'>;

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

/**
 * Components an entity is made with or never has. Nothing gives one to an entity later or takes
 * it away, so the entities that have one can be kept in a list. A component that comes and goes,
 * as `patrol` does, must not be named here.
 */
const LASTING = ['cannonball', 'flight', 'gold', 'guns', 'hull', 'orders', 'sails', 'torpedo'] as const satisfies Component[];
type Lasting = (typeof LASTING)[number];
const lasts = (k: Component): k is Lasting => (LASTING as readonly Component[]).includes(k);

/** What is worked out from a world's entities, to save looking through them all. */
interface Kept {
  /** How many entities there were when it was worked out. */
  count: number;
  byId: Map<number, Entity>;
  /** The entities with a lasting component, oldest first. Each list is made when it is first asked for. */
  having: Map<Lasting, Entity[]>;
}

/**
 * Kept beside the list of entities it was worked out from. `create` makes that list longer and
 * `sweep` puts another in its place, and either way this is worked out again. So nothing has to
 * remember to keep it up to date.
 */
const kept = new WeakMap<Entity[], Kept>();

function keptOf(world: World): Kept {
  const all = world.entities;
  let k = kept.get(all);
  if (!k || k.count !== all.length) kept.set(all, (k = { count: all.length, byId: new Map(all.map((e) => [e.id, e])), having: new Map() }));
  return k;
}

/** Every entity with a lasting component, those marked to leave among them. */
function having(world: World, component: Lasting): Entity[] {
  const lists = keptOf(world).having;
  let list = lists.get(component);
  if (!list) lists.set(component, (list = world.entities.filter((e) => e[component] !== undefined)));
  return list;
}

/** The entity with this id, if it is in the world. */
export function byId(world: World, id: number): Entity | undefined {
  const entity = keptOf(world).byId.get(id);
  return entity?.removed ? undefined : entity;
}

/**
 * Every entity that has all of these components, oldest first. Of the lists kept for the
 * components asked for, the shortest is gone through; if none is kept, every entity is.
 * One made while this is going on may not be reached until the next time it is asked.
 */
export function* each<K extends Component>(world: World, ...has: K[]): Generator<With<K>> {
  let from = world.entities;
  for (const k of has) {
    if (!lasts(k)) continue;
    const list = having(world, k);
    if (list.length < from.length) from = list;
  }
  next: for (const e of from) {
    if (e.removed) continue;
    for (const k of has) if (e[k] === undefined) continue next;
    yield e as With<K>;
  }
}
