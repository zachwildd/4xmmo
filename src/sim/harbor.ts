import type { HullDef } from './components/hull.ts';
import { def } from './kinds.ts';
import { wrapAngle } from './math.ts';
import type { Ship } from './ship.ts';
import { getHarbor, pierClosest } from './islands.ts';
import type { Berth, Harbor } from './islands.ts';

// Harbours: buildings with a fixed number of berths. A ship that comes close
// can dock if a berth is free and long enough for it. A docked ship is moored:
// it stays put in its berth until it casts off.

/** A ship can ask to dock once it is this close to the harbour's pier. */
export const DOCK_RANGE = 45;
/** Seconds the ship takes to be warped into its berth. */
export const DOCK_TIME = 2.5;

/** A ship's tie to a berth. Occupancy is read from the ships, so a sunk ship frees its berth. */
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

export function berthTaken(ships: Ship[], harbor: Harbor, berth: number): boolean {
  return ships.some((s) => s.sinking === 0 && s.mooring?.harbor === harbor.id && s.mooring.berth === berth);
}

export function freeBerths(ships: Ship[], harbor: Harbor): number {
  return harbor.berths.filter((_, i) => !berthTaken(ships, harbor, i)).length;
}

/**
 * The nearest harbour within range of an unmoored ship, and the berth it would
 * get there: the nearest free one that is long enough. Null if no harbour is in range.
 */
export function dockCheck(harbors: Harbor[], ships: Ship[], ship: Ship): DockCheck | null {
  if (ship.mooring || ship.sinking > 0) return null;
  let harbor: Harbor | null = null;
  let best = DOCK_RANGE;
  for (const h of harbors) {
    const d = pierClosest(h.pier, ship.x, ship.y).d;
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
    if (berthTaken(ships, harbor, i)) continue;
    anyFree = true;
    const b = harbor.berths[i];
    if (def(ship, 'hull').length > b.maxLength) continue;
    const p = berthPose(b, def(ship, 'hull'));
    const d = Math.hypot(p.x - ship.x, p.y - ship.y);
    if (d < nearest) {
      nearest = d;
      berth = i;
    }
  }
  return { harbor, berth, refusal: berth >= 0 ? null : anyFree ? 'too-big' : 'full' };
}

/** Moor a ship in a specific berth. `instant` puts it there at once (for ships that start docked). */
export function moor(ship: Ship, harbor: Harbor, berth: number, instant = false): void {
  ship.mooring = { harbor: harbor.id, berth, t: instant ? 1 : 0, fromX: ship.x, fromY: ship.y, fromHeading: ship.heading };
  ship.sailNotch = 0;
  stepMooring(ship, [harbor], 0);
}

export function castOff(ship: Ship): void {
  ship.mooring = null;
}

/** Hold a moored ship in its berth, hauling it in first if it has just docked. */
export function stepMooring(ship: Ship, harbors: Harbor[], dt: number): void {
  const m = ship.mooring;
  if (!m) return;
  const harbor = getHarbor(harbors, m.harbor);
  if (!harbor || !harbor.berths[m.berth]) {
    // The harbour is gone: the ship is adrift.
    ship.mooring = null;
    return;
  }
  const pose = berthPose(harbor.berths[m.berth], def(ship, 'hull'));
  m.t = Math.min(1, m.t + dt / DOCK_TIME);
  const k = m.t * m.t * (3 - 2 * m.t); // ease in and out
  ship.x = m.fromX + (pose.x - m.fromX) * k;
  ship.y = m.fromY + (pose.y - m.fromY) * k;
  ship.heading = wrapAngle(m.fromHeading + wrapAngle(pose.heading - m.fromHeading) * k);
  ship.vx = 0;
  ship.vy = 0;
  ship.angVel = 0;
  ship.rudder = 0;
  ship.sailNotch = 0;
  ship.sail = Math.max(0, ship.sail - dt);
  ship.aground = false;
}
