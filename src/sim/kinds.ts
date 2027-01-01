import type { CannonballDef } from './components/cannonball.ts';
import type { FootprintDef } from './components/footprint.ts';
import type { GunsDef, MountType } from './components/guns.ts';
import type { HullDef } from './components/hull.ts';
import type { HealthDef } from './components/health.ts';
import type { OrderSort } from './components/orders.ts';
import type { PatrolDef } from './components/patrol.ts';
import type { SailsDef } from './components/sails.ts';
import type { BreakageDef } from './components/breakage.ts';
import type { TorpedoDef } from './components/torpedo.ts';
import type { Entity } from './entities.ts';
import { each } from './entities.ts';
import type { Component, With } from './entities.ts';
import type { World } from './game.ts';
import { FLOTSAM } from './kinds/flotsam.ts';
import { NATURE } from './kinds/nature.ts';
import { AMMO, GUNS } from './kinds/guns.ts';
import type { GunDef } from './kinds/guns.ts';
import { partDef, RUDDERS, SAILCLOTH } from './kinds/parts.ts';
import { SHIPS } from './kinds/ships.ts';

// Kinds: the sorts of entity there are. A kind is data, written once and never changed while
// the game runs. It says which components that sort of thing has, and gives each its numbers.
// A new kind is a new row in one of the tables in kinds/; no rule needs to change for it.

/** Which painter draws it, on the client. Nothing else about how a kind looks is kept here. */
export type Family = 'cannonball' | 'shell' | 'rocket' | 'torpedo' | 'ship' | 'tree' | 'rock' | 'chest';

export interface KindDef {
  /** What to call one of them. */
  name: string;
  family: Family;

  // One optional field for each component that has numbers. Each is described in its own file in components/.
  breakage?: BreakageDef;
  cannonball?: CannonballDef;
  footprint?: FootprintDef;
  guns?: GunsDef;
  health?: HealthDef;
  hull?: HullDef;
  /** The sorts of order it takes. One with none cannot be told to do anything. */
  orders?: OrderSort[];
  patrol?: PatrolDef;
  sails?: SailsDef;
  torpedo?: TorpedoDef;
}

/** Every kind there is, by id. */
export const KINDS = { ...AMMO, ...FLOTSAM, ...NATURE, ...SHIPS } satisfies Record<string, KindDef>;
export type KindId = keyof typeof KINDS;

/** The most circles a hull may have: every question asked of a hull goes through each of them. */
export const MAX_HULL_CIRCLES = 16;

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

/** Every sort of mount and of gun there is, for `checkKinds` to hold a row against. */
const MOUNT_TYPES: readonly MountType[] = ['gun', 'turret', 'tube', 'battery', 'bow'];

/**
 * What is wrong with the kinds as written, one line each; nothing if all is well. The server
 * will not start with a kind that fails, so a mistake is found then and not when one first appears.
 */
export function checkKinds(): string[] {
  const wrong: string[] = [];
  for (const [id, kind] of Object.entries(KINDS) as [string, KindDef][]) {
    const say = (what: string) => wrong.push(`${id}: ${what}`);
    if (!kind.name) say('has no name');
    if (kind.health && !(kind.health.max > 0)) say('health.max must be more than 0');
    if (kind.hull && !(kind.hull.length > 0 && kind.hull.beam > 0)) say('hull.length and hull.beam must be more than 0');
    if (kind.hull && !(kind.hull.height > 0)) say('hull.height must be more than 0');
    if (kind.hull?.circles) {
      const { circles } = kind.hull;
      if (!circles.length || circles.length > MAX_HULL_CIRCLES) say(`hull.circles must have from 1 to ${MAX_HULL_CIRCLES} circles`);
      if (!circles.every(([x, y, r]) => Number.isFinite(x) && Number.isFinite(y) && r > 0)) say('every circle of a hull needs a place and a radius of more than 0');
    }
    if (kind.hull?.price !== undefined && !(Number.isFinite(kind.hull.price) && kind.hull.price >= 0)) say(`hull.price must be a number, 0 or more: ${kind.hull.price}`);
    if (kind.sails) {
      if (!kind.hull) say('sails need a hull');
      const { speed, accel, turn, masts } = kind.sails;
      if (![speed, accel, turn].every((n) => n > 0)) say('sails.speed, sails.accel and sails.turn must be more than 0');
      // A ship with no masts is one that is driven by an engine: her sails row is then how she steams.
      if (!masts.every((m) => m.yard > 0)) say('every yard needs a width of more than 0');
      const { standard } = kind.sails;
      if (standard && !partDef('cloth', standard.cloth)) say(`sails.standard names a cloth that does not exist: ${standard.cloth}`);
      if (standard && !partDef('rudder', standard.rudder)) say(`sails.standard names a rudder that does not exist: ${standard.rudder}`);
    }
    if (kind.guns) {
      if (!kind.hull) say('guns need a hull');
      for (const m of kind.guns.mounts) {
        // A mount that names no standard gun is empty on a new ship, and there is nothing of it to check.
        if (m.standard !== undefined) {
          if (!(m.standard in GUNS)) say(`a mount names a gun that does not exist: ${m.standard}`);
          else if ((GUNS[m.standard] as GunDef).type !== m.type) say(`a mount carries as standard a gun that is not the sort it takes: ${m.standard}`);
          else if (GUNS[m.standard].size > m.takes) say(`a mount has no room for the gun it carries as standard: ${m.standard}`);
        }
        if (!MOUNT_TYPES.includes(m.type)) say(`every mount takes a gun, a turret, a tube, a battery or a bow battery: ${m.type}`);
        if (![1, 2, 3].includes(m.takes)) say('every mount takes a gun of size 1, 2 or 3');
        if (![m.x, m.y, m.face].every(Number.isFinite) || !(m.arc > 0 && m.arc <= Math.PI)) say('every mount needs a place, a way it faces, and an arc of more than 0 and at most half a turn');
      }
    }
    if (kind.orders?.includes('move') && !kind.sails) say('takes a move order, but has nothing to move it');
    if (kind.orders?.includes('attack') && !(kind.sails && kind.guns)) say('takes an attack order, but has nothing to move it or no guns');
    if (kind.patrol) {
      if (!kind.sails || !kind.health) say('a ship that patrols needs sails and health');
      if (!(kind.patrol.weight > 0)) say('patrol.weight must be more than 0');
    }
    if (kind.footprint && !(kind.footprint.across > 0)) say('footprint.across must be more than 0');
    if (kind.cannonball && !(kind.cannonball.damage > 0 && kind.cannonball.hole > 0)) say('cannonball.damage and cannonball.hole must be more than 0');
    if (kind.torpedo && !(kind.torpedo.damage > 0 && kind.torpedo.hole > 0)) say('torpedo.damage and torpedo.hole must be more than 0');
    if (kind.breakage && !kind.hull) say('only a ship has breakage');
    if (!(kind.breakage?.also ?? []).every((s) => s.health > 0 && s.r > 0 && s.top > 0)) say('everything in breakage.also needs a radius, a top and a health of more than 0');
  }
  for (const [id, gun] of Object.entries(GUNS) as [string, GunDef][]) {
    if (!gun.name) wrong.push(`gun ${id}: it needs a name`);
    if (!MOUNT_TYPES.includes(gun.type)) wrong.push(`gun ${id}: it must be a gun, a turret, a tube, a battery or a bow battery: ${gun.type}`);
    if (gun.barrels !== undefined && !(Number.isInteger(gun.barrels) && gun.barrels >= 1)) wrong.push(`gun ${id}: its barrels must be a whole number, 1 or more: ${gun.barrels}`);
    if (gun.gap !== undefined && !(gun.gap > 0)) wrong.push(`gun ${id}: its barrels must be more than 0 m apart: ${gun.gap}`);
    if (gun.decks !== undefined && !(Number.isInteger(gun.decks) && gun.decks >= 1 && Number.isInteger((gun.barrels ?? 1) / gun.decks))) wrong.push(`gun ${id}: its barrels must share out evenly over a whole number of decks: ${gun.decks}`);
    if (gun.round !== undefined && !(gun.round > (((gun.barrels ?? 1) / (gun.decks ?? 1) - 1) / 2) * (gun.gap ?? 1))) wrong.push(`gun ${id}: the curve its barrels stand along is too tight for them: ${gun.round}`);
    if (![1, 2, 3].includes(gun.size)) wrong.push(`gun ${id}: its size must be 1, 2 or 3`);
    if (!(Number.isFinite(gun.length) && gun.length > 0)) wrong.push(`gun ${id}: its length must be a number above 0`);
    const better = gun.upgradeTo !== undefined ? (GUNS as Record<string, GunDef>)[gun.upgradeTo] : undefined;
    if (gun.upgradeTo !== undefined && (!better || better.size !== gun.size || gun.upgradeTo === id)) wrong.push(`gun ${id}: what it is changed for must be another gun of the same size: ${gun.upgradeTo}`);
    if (!(Number.isFinite(gun.price) && gun.price >= 0)) wrong.push(`gun ${id}: its price must be a number, 0 or more: ${gun.price}`);
    if (!(gun.reload > 0 && gun.speed > 0 && gun.range > 0 && gun.power > 0 && gun.spread >= 0)) wrong.push(`gun ${id}: reload, speed, range and power must be more than 0, and spread 0 or more`);
    if (gun.swing !== undefined && !(gun.swing > 0)) wrong.push(`gun ${id}: how fast it swings must be more than 0: ${gun.swing}`);
    const shot = (KINDS as Record<string, KindDef>)[gun.shot];
    if (!shot?.cannonball && !shot?.torpedo) wrong.push(`gun ${id}: it fires a kind that is neither a cannonball nor a torpedo: ${gun.shot}`);
  }
  for (const [id, cloth] of Object.entries(SAILCLOTH)) {
    if (!cloth.name) wrong.push(`sailcloth ${id}: it needs a name`);
    if (!(Number.isFinite(cloth.price) && cloth.price >= 0)) wrong.push(`sailcloth ${id}: its price must be a number, 0 or more: ${cloth.price}`);
    if (!(cloth.speed > 0 && cloth.accel > 0)) wrong.push(`sailcloth ${id}: speed and accel must be more than 0`);
  }
  for (const [id, rudder] of Object.entries(RUDDERS)) {
    if (!rudder.name) wrong.push(`rudder ${id}: it needs a name`);
    if (!(Number.isFinite(rudder.price) && rudder.price >= 0)) wrong.push(`rudder ${id}: its price must be a number, 0 or more: ${rudder.price}`);
    if (!(rudder.turn > 0)) wrong.push(`rudder ${id}: turn must be more than 0`);
  }
  return wrong;
}
