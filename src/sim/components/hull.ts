import { create, each } from '../entities.ts';
import type { With } from '../entities.ts';
import { ownerOf } from '../game.ts';
import type { Game, Player, World } from '../game.ts';
import { directionAwayFromNearestLand, distanceToNearestShoreline } from '../islands.ts';
import { clamp } from '../math.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { BOUNTY, earn, purse } from './gold.ts';
import { loaded } from './guns.ts';
import { hurt, mend, unhurt } from './health.ts';
import { idle } from './intent.ts';
import { push, slow } from './motion.ts';
import { shift } from './pos.ts';
import { furled, lower, setSail, standardParts } from './sails.ts';

import { unbroken } from './breakage.ts';

// Hull: the body of a ship, and the room she takes up on the water. What she runs into, what
// can hit her, and her going down when she has taken all she can, are here.

export interface HullDef {
  /** Length and beam, in metres. */
  length: number;
  beam: number;
  /** How high her side stands out of the water, in metres. Shot that is higher than this as it crosses her goes over. Her guns fire from here. */
  height: number;
  /**
   * What she takes up, as circles in her own frame: [metres forward of midships, metres to
   * starboard, radius]. Shot and clicks ask about these. Left out, her hull is an oval
   * of her length and beam. A ship with something that sticks out, such as a gun bastion or a
   * ram, gives the circles that cover it.
   */
  circles?: [number, number, number][];
  /** What a player pays for one, in gold. Left out for a kind that is not for sale. */
  price?: number;
}

/** A hull as its questions need it: the circles, and how far from midships anything of her reaches. */
interface HullShape {
  circles: readonly (readonly [number, number, number])[];
  reach: number;
}

/** Across the length of an oval hull, where the circles stand, as fractions of half her length. */
const OVAL_AT = [-0.8, -0.533, -0.267, 0, 0.267, 0.533, 0.8];

/** The circles of an oval hull: each as wide as the oval is at that point along her. */
function ovalCircles(length: number, beam: number): [number, number, number][] {
  return OVAL_AT.map((f) => [(f * length) / 2, 0, (beam / 2) * Math.sqrt(1 - f * f)]);
}

/** What is worked out from a hull's numbers is kept with them, since they never change. */
const shapes = new WeakMap<HullDef, HullShape>();

/** The circles of a hull, and how far from midships anything of her reaches. */
export function hullShape(d: HullDef): HullShape {
  let shape = shapes.get(d);
  if (!shape) {
    const circles = d.circles ?? ovalCircles(d.length, d.beam);
    shape = { circles, reach: Math.max(...circles.map(([x, y, r]) => Math.hypot(x, y) + r)) };
    shapes.set(d, shape);
  }
  return shape;
}

export interface Hull {
  /** Touching land this tick. */
  aground: boolean;
  /** 0 while afloat; seconds since she started going down otherwise. */
  sinking: number;
}

/** A ship: an entity with a hull, and everything every ship has along with one. */
export type Ship = With<'pos' | 'heading' | 'motion' | 'health' | 'hull' | 'sails' | 'guns' | 'breakage' | 'gold'>;

/** Seconds a ship takes to go down. After that she is gone. */
export const SINK_TIME = 5;

/** Every ship in the world, whoever's she is, oldest first. */
export function ships(world: World): Ship[] {
  return [...each(world, 'pos', 'heading', 'motion', 'health', 'hull', 'sails', 'guns', 'breakage', 'gold')];
}

/** Do two ships belong to the same player? Their shot passes through each other. */
export function sameOwner(a: Ship, b: Ship): boolean {
  return a.owner !== undefined && a.owner === b.owner;
}

/** Put a new ship of a kind into the world: heading north, stopped, whole and with no gold. `owner` is the player she belongs to, if anyone. */
export function createShip(game: World & { nextId: number }, kind: KindId, x: number, y: number, owner?: number): Ship {
  const d = kindDef(kind);
  return create(game, kind, {
    ...(owner === undefined ? {} : { owner }),
    pos: { x, y },
    heading: -Math.PI / 2,
    motion: { vx: 0, vy: 0 },
    health: unhurt(d.health!),
    hull: { aground: false, sinking: 0 },
    sails: furled(d.sails!),
    guns: loaded(d.guns!),
    breakage: unbroken(kind),
    gold: 0,
    intent: idle(),
    ...(d.orders ? { orders: [] } : {}),
  }) as Ship;
}

/** A ship of a kind that is in no world: one that is laid up, or only to be looked at. */
export function shipApart(kind: KindId, id = 0, owner?: number): Ship {
  return createShip({ time: 0, players: [], entities: [], nextId: id }, kind, 0, 0, owner);
}

/** Why a player cannot buy a ship of a kind, or '' if they can. She takes the place of the one they are sailing, wherever that is, so not while it is sinking. */
export function buyBlock(kind: KindId, by: Player): string {
  const { price } = kindDef(kind).hull ?? {};
  if (price === undefined) return 'Not for sale';
  if (!by.ship) return 'You are not at the helm of a ship';
  if ([by.ship, ...by.laidUp].some((s) => s.kind === kind)) return 'You have one already';
  if (by.ship.hull.sinking > 0) return 'Your ship is sinking';
  if (purse(by) < price) return 'Not enough gold';
  return '';
}

/**
 * Change a ship for one of another kind, where she lies. She is the same entity: she keeps her
 * id, her owner, her place, her heading, her way, the sail she has set
 * and the gold she carries.
 * Everything her kind decides is the new kind's: she is unhurt,
 * she carries its standard guns, loaded, its standard sailcloth and rudder, and nothing fitted to
 * her before. `buyShip` calls this, once she has been laid up as she was.
 *
 * Her hull may now lie over land or another ship: the systems that ground ships and
 * part them push her clear over the ticks that follow.
 */
export function rebuild(ship: Ship, to: KindId): void {
  const d = kindDef(to);
  ship.kind = to;
  mend(ship.health, d.health!);
  ship.guns = loaded(d.guns!);
  ship.breakage = unbroken(to);
  standardParts(ship.sails, d.sails!);
}

/**
 * Is a point within a ship's hull, with every circle of it `grow` metres bigger than it is?
 * Anything further from her middle than the reach of her hull is turned away first, so most
 * of the ships in the world cost one comparison.
 */
export function pointInHull(s: Ship, x: number, y: number, grow = 0.5): boolean {
  const { circles, reach } = hullShape(def(s, 'hull'));
  const dx = x - s.pos.x;
  const dy = y - s.pos.y;
  const near = reach + grow;
  if (dx * dx + dy * dy >= near * near) return false;
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const lx = dx * fx + dy * fy;
  const ly = -dx * fy + dy * fx;
  for (const [cx, cy, r] of circles) {
    const ex = lx - cx;
    const ey = ly - cy;
    const reachOfThis = r + grow;
    if (ex * ex + ey * ey < reachOfThis * reachOfThis) return true;
  }
  return false;
}

/**
 * Where a straight run from one point to another first meets a ship's hull, with every circle
 * of it `grow` metres bigger: the place, or nothing if the run misses her. For what moves a
 * few metres in a step: asking only where it ends could miss a part of her that it crossed.
 */
export function hullMetBetween(s: Ship, x0: number, y0: number, x1: number, y1: number, grow = 0.5): { x: number; y: number } | null {
  const { circles, reach } = hullShape(def(s, 'hull'));
  const ax = x0 - s.pos.x;
  const ay = y0 - s.pos.y;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const a = dx * dx + dy * dy;
  // The nearest the run comes to her middle: if that is beyond her reach, it misses her.
  const along = a > 0 ? clamp(-(ax * dx + ay * dy) / a, 0, 1) : 0;
  const nx = ax + dx * along;
  const ny = ay + dy * along;
  const near = reach + grow;
  if (nx * nx + ny * ny >= near * near) return null;

  // In her own frame, a run meets each circle where a quadratic in how far along it is has its first root.
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const px = ax * fx + ay * fy;
  const py = -ax * fy + ay * fx;
  const vx = dx * fx + dy * fy;
  const vy = -dx * fy + dy * fx;
  let first = Infinity;
  for (const [cx, cy, r] of circles) {
    const ex = px - cx;
    const ey = py - cy;
    const c = ex * ex + ey * ey - (r + grow) * (r + grow);
    if (c < 0) return { x: x0, y: y0 };
    if (a === 0) continue;
    const b = ex * vx + ey * vy;
    const disc = b * b - a * c;
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / a;
    if (t >= 0 && t <= 1 && t < first) first = t;
  }
  return first <= 1 ? { x: x0 + dx * first, y: y0 + dy * first } : null;
}

/**
 * A ship takes damage. If that is the end of her she starts to sink, and `by`, the ship whose doing it was, if any's, is paid the bounty. Her owner, if she has one, is credited with the kill.
 */
export function damageShip(game: Game, s: Ship, damage: number, by: Ship | null): void {
  if (!hurt(s.health, damage)) return;
  s.hull.sinking = 1e-6;
  game.events.push({ type: 'sunk', x: s.pos.x, y: s.pos.y });
  if (by) {
    earn(by, BOUNTY);
    const owner = ownerOf(game, by);
    if (owner) owner.kills++;
  }
}

/** Every ship that is going down goes down a little further: her sails come in and she loses her way. */
export function stepSinking(world: World, dt: number): void {
  for (const s of ships(world)) {
    if (s.hull.sinking === 0) continue;
    s.hull.sinking += dt;
    slow(s.motion, Math.max(0, 1 - 1.5 * dt));
    setSail(s.sails, 0);
    lower(s.sails, dt);
  }
}

/** Afloat again and off the bottom, at once: for a ship made new. */
export function raise(hull: Hull): void {
  hull.sinking = 0;
  hull.aground = false;
}

/** Where each circle of a ship's hull is in the world: [x, y, radius]. */
function circlesInWorld(s: Ship): [number, number, number][] {
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  return hullShape(def(s, 'hull')).circles.map(([cx, cy, r]) => [s.pos.x + fx * cx - fy * cy, s.pos.y + fy * cx + fx * cy, r]);
}

/** The least speed into land that hurts a ship, in metres a second. She can rub along a shore below it. */
const SAFE_IMPACT = 2.5;
/** What each metre a second above that takes off her hull. */
const HURT_PER_IMPACT = 2.5;

/** What driving into land at this speed, straight into it, takes off a ship. None for a gentle knock. */
function impactDamage(impact: number): number {
  return impact > SAFE_IMPACT ? Math.ceil((impact - SAFE_IMPACT) * HURT_PER_IMPACT) : 0;
}

/**
 * She has driven into land at `impact` metres a second straight into it, at the point
 * given. If that is hard enough to hurt her, she loses hull and the knock is reported.
 */
function strikeLand(game: Game, s: Ship, impact: number, x: number, y: number): void {
  const damage = impactDamage(impact);
  if (damage === 0 || s.hull.sinking > 0) return;
  game.events.push({ type: 'collision', x, y, ship: s.id, speed: impact });
  damageShip(game, s, damage, null);
}

/**
 * Keep ships from sailing through each other. They push each other aside and lose the speed they
 * met at, and neither is hurt by it. Two that are further apart than their hulls
 * reach are passed over at once. For the rest, the two circles that overlap most say which way
 * to part them and by how much.
 */
export function separateShips(world: World): void {
  const all = ships(world);
  // Looked up once for each ship, not once for each pair: with 300 ships there are 45,000 pairs.
  const reach = all.map((s) => hullShape(def(s, 'hull')).reach);
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      const apartAtMost = reach[i] + reach[j];
      if ((b.pos.x - a.pos.x) ** 2 + (b.pos.y - a.pos.y) ** 2 >= apartAtMost * apartAtMost) continue;
      let deepest = 0;
      let nx = 0;
      let ny = 0;
      const ofB = circlesInWorld(b);
      for (const [ax, ay, ar] of circlesInWorld(a)) {
        for (const [bx, by, br] of ofB) {
          const dx = bx - ax;
          const dy = by - ay;
          const d = Math.hypot(dx, dy) || 1e-6;
          const overlap = ar + br - d;
          if (overlap <= deepest) continue;
          deepest = overlap;
          nx = dx / d;
          ny = dy / d;
        }
      }
      if (deepest <= 0) continue;
      const apart = deepest / 2;
      shift(a.pos, -nx * apart, -ny * apart);
      shift(b.pos, nx * apart, ny * apart);
      const closing = (a.motion.vx - b.motion.vx) * nx + (a.motion.vy - b.motion.vy) * ny;
      if (closing > 0) {
        push(a.motion, -nx * closing * 0.5, -ny * closing * 0.5);
        push(b.motion, nx * closing * 0.5, ny * closing * 0.5);
      }
    }
  }
}

/**
 * She has touched something at this point of her hull: out of it by `depth` along the way out,
 * no speed into it, and less speed along it. Gives the speed she was making into it.
 */
function ground(s: Ship, nx: number, ny: number, depth: number, dt: number): number {
  shift(s.pos, nx * depth, ny * depth);
  const vn = s.motion.vx * nx + s.motion.vy * ny;
  if (vn < 0) push(s.motion, -vn * nx, -vn * ny);
  // Scraping along the bottom bleeds speed.
  slow(s.motion, Math.max(0, 1 - 2 * dt));
  s.hull.aground = true;
  return Math.max(0, -vn);
}

/** Every ship is pushed out of whatever land she has run into. */
export function stepGrounding(game: Game, dt: number): void {
  for (const s of ships(game)) collideShip(s, game, dt);
}

/** How much of each circle of a hull is below the water: she grounds when that much of it meets the shore, not when her rail does. */
const DRAUGHT = 0.8;

/**
 * Push the ship out of any land she has run into, and say whether she is aground.
 * Out at sea, with nothing within the reach of her hull, that is one question and no more.
 * The hardest knock she takes this step hurts her once, however many of her circles touched.
 */
export function collideShip(s: Ship, game: Game, dt: number): void {
  s.hull.aground = false;
  const { reach } = hullShape(def(s, 'hull'));
  if (distanceToNearestShoreline(s.pos.x, s.pos.y) >= reach) return;

  // Each circle is taken where the ship now is, since grounding the one before may have moved her.
  const x0 = s.pos.x;
  const y0 = s.pos.y;
  let impact = 0;
  let reachX = 0;
  let reachY = 0;
  for (const [cx, cy, r] of circlesInWorld(s)) {
    const px = cx + s.pos.x - x0;
    const py = cy + s.pos.y - y0;
    const depth = r * DRAUGHT - distanceToNearestShoreline(px, py);
    if (depth <= 0) continue;
    const out = directionAwayFromNearestLand(px, py);
    const into = ground(s, out.x, out.y, depth, dt);
    if (into > impact) {
      impact = into;
      reachX = px;
      reachY = py;
    }
  }
  if (impact > 0) strikeLand(game, s, impact, reachX, reachY);
}
