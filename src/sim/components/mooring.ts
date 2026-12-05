import type { World } from '../game.ts';
import { getHarbor, pierClosest } from '../islands.ts';
import type { Berth, Harbor } from '../islands.ts';
import { def } from '../kinds.ts';
import { wrapAngle } from '../math.ts';
import { face } from './heading.ts';
import type { HullDef, Ship } from './hull.ts';
import { ships } from './hull.ts';
import { drive } from './motion.ts';
import { place } from './pos.ts';
import { centre, lower, orderSail } from './sails.ts';

// Mooring: a ship's tie to a berth in a harbour. A harbour has a fixed number of berths. A
// ship that comes close can dock if one is free and long enough for her. A ship has a
// mooring only while she is tied up: she stays put in her berth until she casts off.

/** A ship can ask to dock once it is this close to the harbour's pier. */
export const DOCK_RANGE = 45;
/** Seconds the ship takes to be warped into its berth. */
export const DOCK_TIME = 2.5;

/** Which berth she is tied up in. Occupancy is read from the ships, so a sunk ship frees its berth. */
export interface Mooring {
  harbor: number;
  berth: number;
  /** 0..1 progress of being hauled into the berth; 1 = lying alongside. */
  t: number;
  fromX: number;
  fromY: number;
  fromHeading: number;
}

export type DockRefusal = 'full' | 'too-big';

/** What a harbour in range can offer a ship: a berth index, or why not. */
export interface DockCheck {
  harbor: Harbor;
  berth: number;
  refusal: DockRefusal | null;
}

/** Where a ship with this hull lies in a berth: alongside the pier with a small gap. */
export function berthPose(b: Berth, hull: HullDef): { x: number; y: number; heading: number } {
  const off = 0.5 + hull.beam / 2;
  return { x: b.x + b.nx * off, y: b.y + b.ny * off, heading: b.heading };
}

/** The ship lying in a berth, if one is. */
export function mooredAt(world: World, harbor: Harbor, berth: number): Ship | undefined {
  return ships(world).find((s) => s.hull.sinking === 0 && s.mooring?.harbor === harbor.id && s.mooring.berth === berth);
}

export function berthTaken(world: World, harbor: Harbor, berth: number): boolean {
  return !!mooredAt(world, harbor, berth);
}

export function freeBerths(world: World, harbor: Harbor): number {
  return harbor.berths.filter((_, i) => !berthTaken(world, harbor, i)).length;
}

/**
 * The nearest harbour within range of an unmoored ship, and the berth it would
 * get there: the nearest free one that is long enough. Null if no harbour is in range.
 */
export function dockCheck(world: World, ship: Ship): DockCheck | null {
  if (ship.mooring || ship.hull.sinking > 0) return null;
  let harbor: Harbor | null = null;
  let best = DOCK_RANGE;
  for (const h of world.harbors) {
    const d = pierClosest(h.pier, ship.pos.x, ship.pos.y).d;
    if (d < best) {
      best = d;
      harbor = h;
    }
  }
  if (!harbor) return null;

  let berth = -1;
  let nearest = Infinity;
  let anyFree = false;
  for (let i = 0; i < harbor.berths.length; i++) {
    if (berthTaken(world, harbor, i)) continue;
    anyFree = true;
    const b = harbor.berths[i];
    if (def(ship, 'hull').length > b.maxLength) continue;
    const p = berthPose(b, def(ship, 'hull'));
    const d = Math.hypot(p.x - ship.pos.x, p.y - ship.pos.y);
    if (d < nearest) {
      nearest = d;
      berth = i;
    }
  }
  return { harbor, berth, refusal: berth >= 0 ? null : anyFree ? 'too-big' : 'full' };
}

/** Moor a ship in a specific berth. `instant` puts it there at once (for ships that start docked). */
export function moor(ship: Ship, harbor: Harbor, berth: number, instant = false): void {
  ship.mooring = { harbor: harbor.id, berth, t: instant ? 1 : 0, fromX: ship.pos.x, fromY: ship.pos.y, fromHeading: ship.heading };
  stepMooring(ship, [harbor], 0);
}

/** Tied up and afloat, and so held where she is? A ship going down at her berth is not. */
export function isMoored(ship: Ship): boolean {
  return !!ship.mooring && ship.hull.sinking === 0;
}

/** Every ship that is tied up is held in her berth, going nowhere. */
export function stepMoorings(world: World, dt: number): void {
  for (const s of ships(world)) if (isMoored(s)) stepMooring(s, world.harbors, dt);
}

export function castOff(ship: Ship): void {
  delete ship.mooring;
}

/** Hold a moored ship in its berth, hauling it in first if it has just docked. */
function stepMooring(ship: Ship, harbors: Harbor[], dt: number): void {
  const m = ship.mooring;
  if (!m) return;
  const harbor = getHarbor(harbors, m.harbor);
  if (!harbor || !harbor.berths[m.berth]) {
    // The harbour is gone: the ship is adrift.
    castOff(ship);
    return;
  }
  const pose = berthPose(harbor.berths[m.berth], def(ship, 'hull'));
  m.t = Math.min(1, m.t + dt / DOCK_TIME);
  const k = m.t * m.t * (3 - 2 * m.t); // ease in and out
  place(ship.pos, m.fromX + (pose.x - m.fromX) * k, m.fromY + (pose.y - m.fromY) * k);
  face(ship, wrapAngle(m.fromHeading + wrapAngle(pose.heading - m.fromHeading) * k));
  drive(ship.motion, 0, 0);
  centre(ship.sails);
  orderSail(ship.sails, 0);
  lower(ship.sails, dt);
  ship.hull.aground = false;
}
