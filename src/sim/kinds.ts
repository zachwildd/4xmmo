import type { BodyDef } from './components/body.ts';
import type { BuildingDef } from './components/building.ts';
import type { BurstDef } from './components/burst.ts';
import type { CannonballDef } from './components/cannonball.ts';
import type { CreatureDef } from './components/creature.ts';
import type { DriftDef } from './components/drift.ts';
import type { FootprintDef } from './components/footprint.ts';
import type { GunsDef } from './components/guns.ts';
import type { HullDef } from './components/hull.ts';
import type { HealthDef } from './components/health.ts';
import type { LootDef } from './components/loot.ts';
import type { PatrolDef } from './components/patrol.ts';
import type { PierDef } from './components/pier.ts';
import type { SailsDef } from './components/sails.ts';
import type { StorageDef } from './components/storage.ts';
import type { SupplyDef } from './components/supply.ts';
import type { StackDef } from './components/stack.ts';
import type { Entity } from './entities.ts';
import { each } from './entities.ts';
import type { Component, With } from './entities.ts';
import type { World } from './game.ts';
import { ITEMS } from './items.ts';
import { BUILDINGS } from './kinds/buildings.ts';
import { CREATURES } from './kinds/creatures.ts';
import { DROPS } from './kinds/drops.ts';
import { PEOPLE } from './kinds/people.ts';
import { PROJECTILES } from './kinds/projectiles.ts';
import { SHIPS } from './kinds/ships.ts';

// Kinds: the sorts of entity there are. A kind is data, written once and never changed while
// the game runs. It says which components that sort of thing has, and gives each its numbers.
// A new kind is a new row in one of the tables in kinds/; no rule needs to change for it.

/** Which painter draws it, on the client. Nothing else about how a kind looks is kept here. */
export type Family = 'drop' | 'cannonball' | 'shot' | 'grenade' | 'creature' | 'building' | 'ship' | 'person';

export interface KindDef {
  /** What to call one of them. */
  name: string;
  family: Family;

  // One optional field for each component that has numbers. Each is described in its own file in components/.
  body?: BodyDef;
  building?: BuildingDef;
  burst?: BurstDef;
  cannonball?: CannonballDef;
  creature?: CreatureDef;
  drift?: DriftDef;
  footprint?: FootprintDef;
  guns?: GunsDef;
  health?: HealthDef;
  hull?: HullDef;
  loot?: LootDef;
  patrol?: PatrolDef;
  pier?: PierDef;
  sails?: SailsDef;
  storage?: StorageDef;
  supply?: SupplyDef;
  stack?: StackDef;
}

/** Every kind there is, by id. */
export const KINDS = { ...DROPS, ...PROJECTILES, ...CREATURES, ...BUILDINGS, ...SHIPS, ...PEOPLE } satisfies Record<string, KindDef>;
export type KindId = keyof typeof KINDS;

/** A kind, by id, as any kind: every component it might have is there to ask for. */
export function kindDef(kind: KindId): KindDef {
  return KINDS[kind];
}

/**
 * A component's numbers for this entity's kind. For a system that has asked for entities with
 * that component, so the kind is known to have it; anything else is a mistake in a kind, and throws.
 */
export function def<K extends Exclude<keyof KindDef, 'name' | 'family'>>(entity: { kind: KindId }, component: K): NonNullable<KindDef[K]> {
  const found = (KINDS[entity.kind] as KindDef)[component];
  if (!found) throw new Error(`kind '${entity.kind}' has no ${component}`);
  return found;
}

/** Does this entity's kind have the component? For components that are only numbers, which an entity holds nothing for. */
export function has(entity: Entity, component: Exclude<keyof KindDef, 'name' | 'family'>): boolean {
  return (KINDS[entity.kind] as KindDef)[component] !== undefined;
}

/** Every entity of a family that has all of these components, oldest first. For the client, which draws by family. */
export function* eachOf<K extends Component>(world: World, family: Family, ...has: K[]): Generator<With<K>> {
  for (const e of each(world, ...has)) if ((KINDS[e.kind] as KindDef).family === family) yield e;
}

/**
 * What is wrong with the kinds as written, one line each; nothing if all is well. The server
 * will not start with a kind that fails, so a mistake is found then and not when one first appears.
 */
export function checkKinds(): string[] {
  const wrong: string[] = [];
  for (const [id, kind] of Object.entries(KINDS) as [string, KindDef][]) {
    const say = (what: string) => wrong.push(`${id}: ${what}`);
    if (!kind.name) say('has no name');
    if (kind.body && !(kind.body.radius > 0)) say('body.radius must be more than 0');
    if (kind.health && !(kind.health.max > 0)) say('health.max must be more than 0');
    if (kind.creature) {
      if (!kind.health) say('a creature needs health');
      if (!kind.body) say('a creature needs a body');
      const { speed, damage, reach, windup, cooldown, aggro, leash } = kind.creature;
      if (![speed, damage, reach, windup, cooldown, aggro, leash].every((n) => n > 0)) say('every number of a creature must be more than 0');
    }
    for (const roll of kind.loot?.rolls ?? []) {
      if (!(roll.item in ITEMS)) say(`loot names an item that does not exist: ${roll.item}`);
      if (!(roll.chance > 0 && roll.chance <= 1)) say(`loot of ${roll.item}: chance must be more than 0 and at most 1`);
      if (!(Number.isInteger(roll.min) && Number.isInteger(roll.max) && roll.min >= 1 && roll.max >= roll.min)) say(`loot of ${roll.item}: min and max must be whole numbers, 1 or more, min no more than max`);
    }
    if (kind.building) {
      const { cost, site, upgradeTo } = kind.building;
      for (const [item, n] of Object.entries(cost)) {
        if (!(item in ITEMS)) say(`building.cost names an item that does not exist: ${item}`);
        if (!(Number.isInteger(n) && n! >= 1)) say(`building.cost of ${item} must be a whole number, 1 or more`);
      }
      if (site === 'shore' && !kind.pier) say('a building on a shore needs a pier');
      if (site === 'land' && !kind.footprint) say('a building on land needs a footprint');
      const to = upgradeTo === undefined ? undefined : (KINDS as Record<string, KindDef>)[upgradeTo];
      if (upgradeTo !== undefined && !to?.building) say(`building.upgradeTo names a kind that is not a building: ${upgradeTo}`);
      else if (to && to.building!.site !== site) say(`building.upgradeTo names a kind that stands somewhere else: ${upgradeTo}`);
    }
    if (kind.hull && !(kind.hull.length > 0 && kind.hull.beam > 0)) say('hull.length and hull.beam must be more than 0');
    if (kind.sails) {
      if (!kind.hull) say('sails need a hull');
      const { speed, accel, turn, masts } = kind.sails;
      if (![speed, accel, turn].every((n) => n > 0)) say('sails.speed, sails.accel and sails.turn must be more than 0');
      if (!masts.length || !masts.every((m) => m.yard > 0)) say('sails need a mast, and every yard a width of more than 0');
    }
    if (kind.guns) {
      if (!kind.hull) say('guns need a hull');
      if (!kind.guns.at.length || !(kind.guns.reload > 0)) say('guns need somewhere to stand, and guns.reload must be more than 0');
    }
    if (kind.patrol) {
      if (!kind.sails || !kind.health || !kind.storage) say('a ship that patrols needs sails, health and storage');
      const [least, most] = kind.patrol.cargo;
      if (!(kind.patrol.weight > 0)) say('patrol.weight must be more than 0');
      if (!(least >= 0 && most >= least)) say('patrol.cargo must be the least and then the most, neither below 0');
    }
    if (kind.storage && !(kind.storage.capacity > 0)) say('storage.capacity must be more than 0');
    if (kind.supply && !(kind.supply.range > 0)) say('supply.range must be more than 0');
    if (kind.footprint && !(kind.footprint.radius > 0 && kind.footprint.size.every((n) => n > 0))) say('footprint.size and footprint.radius must be more than 0');
    if (kind.burst && !(kind.burst.radius > 0 && kind.burst.damage > 0)) say('burst.radius and burst.damage must be more than 0');
    if (kind.cannonball && !(kind.cannonball.damage > 0)) say('cannonball.damage must be more than 0');
    if (kind.drift && !(kind.drift.drag >= 0)) say('drift.drag must be 0 or more');
    if (kind.stack) {
      const { life, settle, bundle } = kind.stack;
      if (!(life > 0)) say('stack.life must be more than 0');
      if (!(settle >= 0 && settle < life)) say('stack.settle must be between 0 and stack.life');
      if (!(Number.isInteger(bundle) && bundle >= 1)) say('stack.bundle must be a whole number, 1 or more');
    }
  }
  return wrong;
}
