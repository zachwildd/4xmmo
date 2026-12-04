import type { BurstDef } from './components/burst.ts';
import type { CannonballDef } from './components/cannonball.ts';
import type { DriftDef } from './components/drift.ts';
import type { StackDef } from './components/stack.ts';
import type { Entity } from './entities.ts';
import { each } from './entities.ts';
import type { Component, With } from './entities.ts';
import type { World } from './game.ts';
import { DROPS } from './kinds/drops.ts';
import { PROJECTILES } from './kinds/projectiles.ts';

// Kinds: the sorts of entity there are. A kind is data, written once and never changed while
// the game runs. It says which components that sort of thing has, and gives each its numbers.
// A new kind is a new row in one of the tables in kinds/; no rule needs to change for it.

/** Which painter draws it, on the client. Nothing else about how a kind looks is kept here. */
export type Family = 'drop' | 'cannonball' | 'shot' | 'grenade';

export interface KindDef {
  /** What to call one of them. */
  name: string;
  family: Family;

  // One optional field for each component that has numbers. Each is described in its own file in components/.
  burst?: BurstDef;
  cannonball?: CannonballDef;
  drift?: DriftDef;
  stack?: StackDef;
}

/** Every kind there is, by id. */
export const KINDS = { ...DROPS, ...PROJECTILES } satisfies Record<string, KindDef>;
export type KindId = keyof typeof KINDS;

/**
 * A component's numbers for this entity's kind. For a system that has asked for entities with
 * that component, so the kind is known to have it; anything else is a mistake in a kind, and throws.
 */
export function def<K extends Exclude<keyof KindDef, 'name' | 'family'>>(entity: Entity, component: K): NonNullable<KindDef[K]> {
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
