import { create } from '../entities.ts';
import type { With } from '../entities.ts';
import type { Game } from '../game.ts';
import { islandRadius, nearIsland, onLand } from '../islands.ts';
import type { Harbor } from '../islands.ts';
import { addItem, createStorage, ITEMS, removeItem, storageStacks } from '../items.ts';
import { def, KINDS } from '../kinds.ts';
import { approach } from '../math.ts';
import { newFighter } from './fighter.ts';
import { face } from './heading.ts';
import { unhurt } from './health.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';
import { drive } from './motion.ts';
import { place as putAt, shift } from './pos.ts';
import { newThrower } from './thrower.ts';

// Place: where a person is. A person lives in the same world, at the same scale, as the
// ships: there is no separate "land map". They are always in one of four places:
//
//   at the helm  - steering a ship
//   on deck      - walking around aboard; where they stand is kept in the SHIP's frame,
//                  so they are carried along as she moves and turns
//   ashore       - walking on an island or a pier
//   swimming     - everywhere else
//
// Their `pos` and `motion` are in the world and always kept up to date, whichever it is.
// Walking, and getting on and off a ship, are here.

export type Place =
  | { at: 'helm'; ship: number }
  /** Where they stand on deck and how fast they are walking, in the ship's frame: x forward, y to starboard. */
  | { at: 'deck'; ship: number; x: number; y: number; vx: number; vy: number }
  | { at: 'ashore' }
  | { at: 'swimming' };

/** A person: an entity with a place, and everything every person has along with one. */
export type Person = With<'pos' | 'heading' | 'motion' | 'health' | 'storage' | 'place' | 'fighter' | 'thrower'>;

export const WALK_SPEED = 6.5; // m/s
export const SWIM_SPEED = 2.2;
export const DECK_SPEED = 3; // decks are small; a slower pace is easier to control
const WALK_ACCEL = 30; // m/s^2 - feet grip
const SWIM_ACCEL = 6; // water doesn't
export const PERSON_RADIUS = KINDS.person.body.radius;
/** How far from the hull you can be and still climb aboard. */
export const BOARD_RANGE = 4;
/** How close to the wheel you must stand to take it. */
export const HELM_RANGE = 1.8;
const MAST_RADIUS = 0.75;

export interface MoveInput {
  /** -1 = west, 1 = east. */
  moveX: number;
  /** -1 = north, 1 = south. */
  moveY: number;
}

/** What pressing the interact key would do right now. */
export type Action = 'leave-helm' | 'take-helm' | 'overboard' | 'board';

/** Aboard a ship, whether at the helm or walking the deck? */
export function isAboard(c: { place: Place }): boolean {
  return c.place.at === 'helm' || c.place.at === 'deck';
}

/** Steering? */
export function isAtHelm(c: { place: Place }): boolean {
  return c.place.at === 'helm';
}

export function isSwimming(c: { place: Place }): boolean {
  return c.place.at === 'swimming';
}

/** Put a new person into the world, at the helm of a ship. `owner` is the player whose body it is. */
export function createPerson(game: Game, owner: number, ship: Ship): Person {
  const d = KINDS.person;
  const c = create(game, 'person', {
    owner,
    pos: { x: 0, y: 0 },
    heading: 0,
    motion: { vx: 0, vy: 0 },
    health: unhurt(d.health),
    storage: createStorage(d.storage.capacity),
    place: { at: 'helm', ship: ship.id },
    fighter: newFighter(),
    thrower: newThrower(),
  }) as Person;
  standAtHelm(c, ship);
  return c;
}

/** Where the wheel is, in the ship's frame. */
export function helmPosition(ship: Ship): { x: number; y: number } {
  return { x: -def(ship, 'hull').length * 0.3, y: 0 };
}

/** Half-length and half-width of the deck area a person can stand on. */
function deckExtent(ship: Ship): { a: number; b: number } {
  return {
    a: (def(ship, 'hull').length / 2) * 0.88 - PERSON_RADIUS,
    b: (def(ship, 'hull').beam / 2) * 0.74 - PERSON_RADIUS,
  };
}

function toLocal(ship: Ship, x: number, y: number): { lx: number; ly: number } {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const dx = x - ship.pos.x;
  const dy = y - ship.pos.y;
  return { lx: dx * fx + dy * fy, ly: -dx * fy + dy * fx };
}

/** Where a person aboard stands, in the ship's frame. Amidships for someone who is not aboard. */
export function deckPosition(c: Person, ship: Ship): { x: number; y: number } {
  if (c.place.at === 'deck') return c.place;
  return c.place.at === 'helm' ? helmPosition(ship) : { x: 0, y: 0 };
}

/** Work out where in the world a person aboard is, and how fast they are going, from where they are on deck. */
function syncToShip(c: Person, ship: Ship): void {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const at = deckPosition(c, ship);
  const v = c.place.at === 'deck' ? c.place : { vx: 0, vy: 0 };
  putAt(c.pos, ship.pos.x + fx * at.x - fy * at.y, ship.pos.y + fy * at.x + fx * at.y);
  drive(c.motion, ship.motion.vx + fx * v.vx - fy * v.vy, ship.motion.vy + fy * v.vx + fx * v.vy);
}

/** Take the wheel of a ship: standing at it, facing the way she heads. */
export function standAtHelm(c: Person, ship: Ship): void {
  c.place = { at: 'helm', ship: ship.id };
  face(c, ship.heading);
  syncToShip(c, ship);
}

/** Stand on a ship's deck at this spot, in her frame. */
export function standOnDeck(c: Person, ship: Ship, x: number, y: number): void {
  c.place = { at: 'deck', ship: ship.id, x, y, vx: 0, vy: 0 };
  syncToShip(c, ship);
}

/** Off any ship and standing at this point of the world, still, facing this way. */
export function putAshore(c: Person, x: number, y: number, facing: number): void {
  c.place = { at: 'ashore' };
  putAt(c.pos, x, y);
  drive(c.motion, 0, 0);
  face(c, facing);
}

/** 1 on the rail, < 1 inside the hull, > 1 outside. */
function hullK(ship: Ship, lx: number, ly: number): number {
  return Math.hypot(lx / (def(ship, 'hull').length / 2), ly / (def(ship, 'hull').beam / 2));
}

export function canBoard(c: Person, ship: Ship): boolean {
  if (isAboard(c) || ship.hull.sinking > 0) return false;
  const p = toLocal(ship, c.pos.x, c.pos.y);
  return hullK(ship, p.lx, p.ly) < 1 + BOARD_RANGE / (def(ship, 'hull').beam / 2);
}

export function nearHelm(c: Person, ship: Ship): boolean {
  const helm = helmPosition(ship);
  const at = deckPosition(c, ship);
  return Math.hypot(at.x - helm.x, at.y - helm.y) < HELM_RANGE;
}

export function availableAction(c: Person, ship: Ship): Action | null {
  if (isAtHelm(c)) return 'leave-helm';
  if (isAboard(c)) return nearHelm(c, ship) ? 'take-helm' : 'overboard';
  return canBoard(c, ship) ? 'board' : null;
}

/** Do whatever `availableAction` says. Returns what was done, or null if nothing could be. */
export function interact(c: Person, ship: Ship, harbors: Harbor[]): Action | null {
  const action = availableAction(c, ship);
  switch (action) {
    case 'leave-helm': {
      const helm = helmPosition(ship);
      standOnDeck(c, ship, helm.x, helm.y);
      break;
    }
    case 'take-helm':
      standAtHelm(c, ship);
      break;
    case 'overboard':
      goOverboard(c, ship, harbors);
      break;
    case 'board':
      climbAboard(c, ship);
      break;
  }
  return action;
}

/** Jump over the nearest rail. From the centreline, pick whichever side is nearer to land. */
export function goOverboard(c: Person, ship: Ship, harbors: Harbor[]): void {
  const rx = -Math.sin(ship.heading);
  const ry = Math.cos(ship.heading);
  const fx = ry;
  const fy = -rx;
  const off = def(ship, 'hull').beam / 2 + PERSON_RADIUS + 0.4;
  // Keep the jump point alongside the hull even if they were standing in the bows.
  const deck = deckPosition(c, ship);
  const along = Math.max(-def(ship, 'hull').length * 0.4, Math.min(def(ship, 'hull').length * 0.4, deck.x));
  const at = (s: number) => ({
    x: ship.pos.x + fx * along + rx * off * s,
    y: ship.pos.y + fy * along + ry * off * s,
  });

  let side = deck.y >= 0 ? 1 : -1;
  if (Math.abs(deck.y) < 0.3) {
    // Something to step onto on one side only (a pier, a beach)? Go that way.
    const dry = (s: number) => onLand(harbors, at(s).x, at(s).y);
    const isl = nearIsland(ship.pos.x, ship.pos.y, 150);
    if (dry(1) !== dry(-1)) side = dry(1) ? 1 : -1;
    else if (isl) {
      const shoreGap = (s: number) => {
        const p = at(s);
        return Math.hypot(p.x - isl.x, p.y - isl.y) - islandRadius(isl, Math.atan2(p.y - isl.y, p.x - isl.x));
      };
      side = shoreGap(-1) < shoreGap(1) ? -1 : 1;
    }
  }
  const p = at(side);
  putAt(c.pos, p.x, p.y);
  drive(c.motion, ship.motion.vx, ship.motion.vy);
  face(c, Math.atan2(ry * side, rx * side));
  c.place = { at: onLand(harbors, p.x, p.y) ? 'ashore' : 'swimming' };
}

/**
 * Coming aboard, empty your pockets into the hold: everything but weapons and grenades
 * (which can be thrown from the deck), as far as it fits. This is how loot gathered on foot becomes cargo.
 */
function stowLoot(c: Person, ship: Ship): void {
  for (const { id, qty } of storageStacks(c.storage)) {
    if (ITEMS[id].weapon || id === 'grenade') continue;
    removeItem(c.storage, id, addItem(ship.storage, id, qty));
  }
}

/** Is someone already steering? Always false until ships can carry other crew. */
function helmTaken(_ship: Ship): boolean {
  return false;
}

/**
 * Climb back aboard. If nobody is at the wheel, go straight to it; otherwise
 * come over the rail at the nearest point and stand on deck there.
 */
function climbAboard(c: Person, ship: Ship): void {
  stowLoot(c, ship);
  if (!helmTaken(ship)) {
    standAtHelm(c, ship);
    return;
  }
  const p = toLocal(ship, c.pos.x, c.pos.y);
  const deck = deckExtent(ship);
  const k = Math.hypot(p.lx / deck.a, p.ly / deck.b);
  const scale = k > 0.95 ? 0.95 / k : 1;
  standOnDeck(c, ship, p.lx * scale, p.ly * scale);
}

function stepOnDeck(c: Person, at: Extract<Place, { at: 'deck' }>, input: MoveInput, ship: Ship, dt: number): void {
  // Keys mean screen directions; turn them into the ship's frame.
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const len = Math.hypot(input.moveX, input.moveY);
  const mx = len > 0 ? input.moveX / len : 0;
  const my = len > 0 ? input.moveY / len : 0;
  at.vx = approach(at.vx, (mx * fx + my * fy) * DECK_SPEED, WALK_ACCEL * dt);
  at.vy = approach(at.vy, (-mx * fy + my * fx) * DECK_SPEED, WALK_ACCEL * dt);
  if (len > 0) face(c, Math.atan2(my, mx));
  at.x += at.vx * dt;
  at.y += at.vy * dt;

  // The rail stops you: slide along it rather than fall in.
  const deck = deckExtent(ship);
  const k = Math.hypot(at.x / deck.a, at.y / deck.b);
  if (k > 1) {
    at.x /= k;
    at.y /= k;
  }
  // Masts are in the way.
  for (const m of def(ship, 'sails').masts) {
    const dx = at.x - m.x;
    const dy = at.y;
    const d = Math.hypot(dx, dy);
    const min = MAST_RADIUS + PERSON_RADIUS;
    if (d >= min) continue;
    if (d < 1e-6) at.y += min;
    else {
      at.x = m.x + (dx / d) * min;
      at.y = (dy / d) * min;
      // Walking squarely into a mast would stop you dead; sidestep so you slip round it.
      if (Math.abs(dy) < min * 0.3) at.y += (dy < 0 ? -1 : 1) * DECK_SPEED * 0.6 * dt;
    }
  }
  syncToShip(c, ship);
}

function stepInWorld(c: Person, input: MoveInput, hulls: Ship[], harbors: Harbor[], dt: number): void {
  const wet = !onLand(harbors, c.pos.x, c.pos.y);
  if (wet !== isSwimming(c)) c.place = { at: wet ? 'swimming' : 'ashore' };
  const speed = wet ? SWIM_SPEED : WALK_SPEED;
  const accel = (wet ? SWIM_ACCEL : WALK_ACCEL) * dt;

  const len = Math.hypot(input.moveX, input.moveY);
  const tx = len > 0 ? (input.moveX / len) * speed : 0;
  const ty = len > 0 ? (input.moveY / len) * speed : 0;
  drive(c.motion, approach(c.motion.vx, tx, accel), approach(c.motion.vy, ty, accel));
  // Mid-swing they keep facing where they aimed, so you can back away while punching.
  if (len > 0 && c.fighter.swingCooldown === 0) face(c, Math.atan2(input.moveY, input.moveX));

  shift(c.pos, c.motion.vx * dt, c.motion.vy * dt);

  // Hulls are solid: you swim round a ship, not through it.
  for (const s of hulls) {
    if (s.hull.sinking > 0) continue;
    const p = toLocal(s, c.pos.x, c.pos.y);
    const k = hullK(s, p.lx, p.ly);
    const min = 1 + PERSON_RADIUS / (def(s, 'hull').beam / 2);
    if (k >= min) continue;
    const scale = k > 1e-6 ? min / k : 0;
    const lx = scale ? p.lx * scale : 0;
    const ly = scale ? p.ly * scale : (def(s, 'hull').beam / 2) * min;
    const fx = Math.cos(s.heading);
    const fy = Math.sin(s.heading);
    putAt(c.pos, s.pos.x + fx * lx - fy * ly, s.pos.y + fy * lx + fx * ly);
  }
}

/** A person for this long, moving as `input` says. `ship` is the one they sail; `hulls` is every ship in the world. */
export function stepPerson(c: Person, input: MoveInput, ship: Ship, hulls: Ship[], harbors: Harbor[], dt: number): void {
  if (c.place.at === 'helm') standAtHelm(c, ship);
  else if (c.place.at === 'deck') stepOnDeck(c, c.place, input, ship, dt);
  else stepInWorld(c, input, hulls, harbors, dt);
}

/** Everyone walks, swims or stands at the wheel, as their controls say. */
export function stepWalking(game: Game, dt: number): void {
  const hulls = ships(game);
  for (const p of game.players) {
    // A direction, not a speed: anything longer than a full push is cut back to one, keeping its heading.
    let moveX = Number.isFinite(p.input.moveX) ? p.input.moveX! : 0;
    let moveY = Number.isFinite(p.input.moveY) ? p.input.moveY! : 0;
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }
    stepPerson(p.person, { moveX, moveY }, p.ship, hulls, game.harbors, dt);
  }
}
