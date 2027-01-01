import type { OrderRule, Unit } from '../components/orders.ts';
import type { Ship } from '../components/hull.ts';
import { avoidLand } from '../components/patrol.ts';
import { setSail, SAIL_NOTCHES } from '../components/sails.ts';
import { nearLand } from '../islands.ts';
import { kindDef } from '../kinds.ts';
import { clamp, wrapAngle } from '../math.ts';

// The move order: go to a point. What that takes depends on what moves the unit. Only ships
// can carry it out so far; something that drives or flies is a line more in `can` and in `step`.
//
// A ship steers straight for the point, turns away from land in her way, and shortens sail as
// she comes near. She does not find her way round an island that lies between: she will turn
// along its shore and may not get past. That wants a map of the sea to plan on, which there is
// not yet (docs/costs.md).

export interface MoveOrder {
  do: 'move';
  x: number;
  y: number;
}

/** Close enough to the point to count as there, in metres. */
export const ARRIVE = 25;
/** From this far off she comes in under easy sail. */
const SLOW = 90;
/** A point must be this clear of land to be sailed to, in metres. */
const CLEAR = 20;
/** Units sent to one point line up this many abreast, with this much water between the ends of the longest two, in metres. */
const ABREAST = 5;
const GAP = 20;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const move: OrderRule<MoveOrder> = {
  read: ({ x, y }) => (num(x) && num(y) ? { do: 'move', x, y } : null),
  can: (_world, unit, { x, y }) => unit.sails !== undefined && !nearLand(x, y, CLEAR),
  step: (_game, unit, { x, y }) => sailTo(unit as Unit & Ship, x, y),
  at: (_world, { x, y }) => ({ x, y }),
  share: lineUp,
};

/** A ship sails on toward a point for one tick. True when she is there. */
function sailTo(ship: Unit & Ship, x: number, y: number): boolean {
  const dx = x - ship.pos.x;
  const dy = y - ship.pos.y;
  const off = Math.hypot(dx, dy);
  if (off < ARRIVE) return true;
  setSail(ship.sails, off < SLOW ? 1 : SAIL_NOTCHES);
  // Land ahead is only in the way if it is nearer than where she is going.
  ship.intent.turn = avoidLand(ship, off) || clamp(wrapAngle(Math.atan2(dy, dx) - ship.heading) * 2, -1, 1);
  return false;
}

/** A place for each of several units sent to one point: in lines across the way they are going, each on the side it is on now so that none has to cross another's path. */
function lineUp(units: Unit[], { x, y }: MoveOrder): MoveOrder[] {
  const middle = (k: 'x' | 'y') => units.reduce((sum, u) => sum + u.pos[k], 0) / units.length;
  const way = Math.atan2(y - middle('y'), x - middle('x'));
  const [fx, fy] = [Math.cos(way), Math.sin(way)];
  const along = (u: Unit) => u.pos.x * fx + u.pos.y * fy;
  const across = (u: Unit) => u.pos.y * fx - u.pos.x * fy;
  const apart = GAP + Math.max(...units.map((u) => kindDef(u.kind).hull?.length ?? 0));
  const places = new Map<Unit, MoveOrder>();
  const foremost = [...units].sort((a, b) => along(b) - along(a));
  for (let line = 0; line * ABREAST < units.length; line++) {
    const abreast = foremost.slice(line * ABREAST, (line + 1) * ABREAST).sort((a, b) => across(a) - across(b));
    abreast.forEach((u, i) => {
      const aside = (i - (abreast.length - 1) / 2) * apart;
      const back = line * apart;
      places.set(u, { do: 'move', x: x - fy * aside - fx * back, y: y + fx * aside - fy * back });
    });
  }
  return units.map((u) => places.get(u)!);
}
