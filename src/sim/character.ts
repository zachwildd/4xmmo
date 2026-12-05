import { addItem, createStorage, ITEMS, PACK_CAPACITY, removeItem, storageStacks } from './items.ts';
import type { Storage } from './items.ts';
import { approach } from './math.ts';
import type { Ship } from './components/hull.ts';
import { islandRadius, nearIsland, onLand } from './islands.ts';
import type { Harbor } from './islands.ts';
import { def } from './kinds.ts';

// The player's own body. It lives in the same world, at the same scale, as the
// ships: there is no separate "land map". It is always in one of three places:
//
//   at the helm  - steering the ship
//   on deck      - walking around aboard; position is kept in the SHIP's frame,
//                  so the character is carried along as the ship moves and turns
//   in the world - walking on islands and swimming everywhere else

export const WALK_SPEED = 6.5; // m/s
export const SWIM_SPEED = 2.2;
export const DECK_SPEED = 3; // decks are small; a slower pace is easier to control
const WALK_ACCEL = 30; // m/s^2 - feet grip
const SWIM_ACCEL = 6; // water doesn't
export const CHARACTER_RADIUS = 0.6;
/** How far from the hull you can be and still climb aboard. */
export const BOARD_RANGE = 4;
/** How close to the wheel you must stand to take it. */
export const HELM_RANGE = 1.8;
const MAST_RADIUS = 0.75;

export interface Character {
  /** World position and velocity. Always kept up to date, whatever the mode. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  swimming: boolean;
  /** True while on the player's ship, whether at the helm or walking the deck. */
  aboard: boolean;
  /** True while steering. Implies `aboard`. */
  atHelm: boolean;
  /** Position and velocity on deck, in the ship's frame (x forward, y to starboard). */
  lx: number;
  ly: number;
  lvx: number;
  lvy: number;
  /** What they carry on them. Tiny next to a ship's hold. */
  pack: Storage;
  hp: number;
  maxHp: number;
  /** Seconds until they can swing again, since the last swing, and since last being hit. */
  swingCooldown: number;
  sinceSwing: number;
  /** How many swings so far. Fists alternate: even swings are the right hand, odd the left. */
  swings: number;
  sinceHurt: number;
  /** Seconds until they can throw another grenade. */
  throwCooldown: number;
}

export interface MoveInput {
  /** -1 = west, 1 = east. */
  moveX: number;
  /** -1 = north, 1 = south. */
  moveY: number;
}

/** What pressing the interact key would do right now. */
export type Action = 'leave-helm' | 'take-helm' | 'overboard' | 'board';

export function createCharacter(ship: Ship): Character {
  const c: Character = {
    x: 0, y: 0, vx: 0, vy: 0, facing: 0, swimming: false,
    aboard: true, atHelm: true, lx: 0, ly: 0, lvx: 0, lvy: 0,
    pack: createStorage(PACK_CAPACITY),
    hp: 100, maxHp: 100, swingCooldown: 0, sinceSwing: 99, swings: 0, sinceHurt: 99, throwCooldown: 0,
  };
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
    a: (def(ship, 'hull').length / 2) * 0.88 - CHARACTER_RADIUS,
    b: (def(ship, 'hull').beam / 2) * 0.74 - CHARACTER_RADIUS,
  };
}

function toLocal(ship: Ship, x: number, y: number): { lx: number; ly: number } {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const dx = x - ship.pos.x;
  const dy = y - ship.pos.y;
  return { lx: dx * fx + dy * fy, ly: -dx * fy + dy * fx };
}

/** Recompute world position and velocity from the deck position. */
function syncToShip(c: Character, ship: Ship): void {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  c.x = ship.pos.x + fx * c.lx - fy * c.ly;
  c.y = ship.pos.y + fy * c.lx + fx * c.ly;
  c.vx = ship.motion.vx + fx * c.lvx - fy * c.lvy;
  c.vy = ship.motion.vy + fy * c.lvx + fx * c.lvy;
  c.swimming = false;
}

export function standAtHelm(c: Character, ship: Ship): void {
  const helm = helmPosition(ship);
  c.lx = helm.x;
  c.ly = helm.y;
  c.lvx = 0;
  c.lvy = 0;
  c.facing = ship.heading;
  syncToShip(c, ship);
}

/** 1 on the rail, < 1 inside the hull, > 1 outside. */
function hullK(ship: Ship, lx: number, ly: number): number {
  return Math.hypot(lx / (def(ship, 'hull').length / 2), ly / (def(ship, 'hull').beam / 2));
}

export function canBoard(c: Character, ship: Ship): boolean {
  if (c.aboard || ship.hull.sinking > 0) return false;
  const p = toLocal(ship, c.x, c.y);
  return hullK(ship, p.lx, p.ly) < 1 + BOARD_RANGE / (def(ship, 'hull').beam / 2);
}

export function nearHelm(c: Character, ship: Ship): boolean {
  const helm = helmPosition(ship);
  return Math.hypot(c.lx - helm.x, c.ly - helm.y) < HELM_RANGE;
}

export function availableAction(c: Character, ship: Ship): Action | null {
  if (c.atHelm) return 'leave-helm';
  if (c.aboard) return nearHelm(c, ship) ? 'take-helm' : 'overboard';
  return canBoard(c, ship) ? 'board' : null;
}

/** Do whatever `availableAction` says. Returns what was done, or null if nothing could be. */
export function interact(c: Character, ship: Ship, harbors: Harbor[]): Action | null {
  const action = availableAction(c, ship);
  switch (action) {
    case 'leave-helm':
      c.atHelm = false;
      break;
    case 'take-helm':
      c.atHelm = true;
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
export function goOverboard(c: Character, ship: Ship, harbors: Harbor[]): void {
  const rx = -Math.sin(ship.heading);
  const ry = Math.cos(ship.heading);
  const fx = ry;
  const fy = -rx;
  const off = def(ship, 'hull').beam / 2 + CHARACTER_RADIUS + 0.4;
  // Keep the jump point alongside the hull even if they were standing in the bows.
  const along = Math.max(-def(ship, 'hull').length * 0.4, Math.min(def(ship, 'hull').length * 0.4, c.lx));
  const at = (s: number) => ({
    x: ship.pos.x + fx * along + rx * off * s,
    y: ship.pos.y + fy * along + ry * off * s,
  });

  let side = c.ly >= 0 ? 1 : -1;
  if (Math.abs(c.ly) < 0.3) {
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
  c.x = p.x;
  c.y = p.y;
  c.vx = ship.motion.vx;
  c.vy = ship.motion.vy;
  c.facing = Math.atan2(ry * side, rx * side);
  c.aboard = false;
  c.atHelm = false;
  c.swimming = !onLand(harbors, c.x, c.y);
}

/**
 * Coming aboard, empty your pockets into the hold: everything but weapons and grenades
 * (which can be thrown from the deck), as far as it fits. This is how loot gathered on foot becomes cargo.
 */
function stowLoot(c: Character, ship: Ship): void {
  for (const { id, qty } of storageStacks(c.pack)) {
    if (ITEMS[id].weapon || id === 'grenade') continue;
    removeItem(c.pack, id, addItem(ship.storage, id, qty));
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
function climbAboard(c: Character, ship: Ship): void {
  stowLoot(c, ship);
  if (!helmTaken(ship)) {
    c.aboard = true;
    c.atHelm = true;
    standAtHelm(c, ship);
    return;
  }
  const p = toLocal(ship, c.x, c.y);
  const deck = deckExtent(ship);
  const k = Math.hypot(p.lx / deck.a, p.ly / deck.b);
  const scale = k > 0.95 ? 0.95 / k : 1;
  c.lx = p.lx * scale;
  c.ly = p.ly * scale;
  c.lvx = 0;
  c.lvy = 0;
  c.aboard = true;
  c.atHelm = false;
  syncToShip(c, ship);
}

function stepOnDeck(c: Character, input: MoveInput, ship: Ship, dt: number): void {
  // Keys mean screen directions; turn them into the ship's frame.
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const len = Math.hypot(input.moveX, input.moveY);
  const mx = len > 0 ? input.moveX / len : 0;
  const my = len > 0 ? input.moveY / len : 0;
  c.lvx = approach(c.lvx, (mx * fx + my * fy) * DECK_SPEED, WALK_ACCEL * dt);
  c.lvy = approach(c.lvy, (-mx * fy + my * fx) * DECK_SPEED, WALK_ACCEL * dt);
  if (len > 0) c.facing = Math.atan2(my, mx);
  c.lx += c.lvx * dt;
  c.ly += c.lvy * dt;

  // The rail stops you: slide along it rather than fall in.
  const deck = deckExtent(ship);
  const k = Math.hypot(c.lx / deck.a, c.ly / deck.b);
  if (k > 1) {
    c.lx /= k;
    c.ly /= k;
  }
  // Masts are in the way.
  for (const m of def(ship, 'sails').masts) {
    const dx = c.lx - m.x;
    const dy = c.ly;
    const d = Math.hypot(dx, dy);
    const min = MAST_RADIUS + CHARACTER_RADIUS;
    if (d >= min) continue;
    if (d < 1e-6) c.ly += min;
    else {
      c.lx = m.x + (dx / d) * min;
      c.ly = (dy / d) * min;
      // Walking squarely into a mast would stop you dead; sidestep so you slip round it.
      if (Math.abs(dy) < min * 0.3) c.ly += (dy < 0 ? -1 : 1) * DECK_SPEED * 0.6 * dt;
    }
  }
  syncToShip(c, ship);
}

function stepInWorld(c: Character, input: MoveInput, ships: Ship[], harbors: Harbor[], dt: number): void {
  c.swimming = !onLand(harbors, c.x, c.y);
  const speed = c.swimming ? SWIM_SPEED : WALK_SPEED;
  const accel = (c.swimming ? SWIM_ACCEL : WALK_ACCEL) * dt;

  const len = Math.hypot(input.moveX, input.moveY);
  const tx = len > 0 ? (input.moveX / len) * speed : 0;
  const ty = len > 0 ? (input.moveY / len) * speed : 0;
  c.vx = approach(c.vx, tx, accel);
  c.vy = approach(c.vy, ty, accel);
  // Mid-swing they keep facing where they aimed, so you can back away while punching.
  if (len > 0 && c.swingCooldown === 0) c.facing = Math.atan2(input.moveY, input.moveX);

  c.x += c.vx * dt;
  c.y += c.vy * dt;

  // Hulls are solid: you swim round a ship, not through it.
  for (const s of ships) {
    if (s.hull.sinking > 0) continue;
    const p = toLocal(s, c.x, c.y);
    const k = hullK(s, p.lx, p.ly);
    const min = 1 + CHARACTER_RADIUS / (def(s, 'hull').beam / 2);
    if (k >= min) continue;
    const scale = k > 1e-6 ? min / k : 0;
    const lx = scale ? p.lx * scale : 0;
    const ly = scale ? p.ly * scale : (def(s, 'hull').beam / 2) * min;
    const fx = Math.cos(s.heading);
    const fy = Math.sin(s.heading);
    c.x = s.pos.x + fx * lx - fy * ly;
    c.y = s.pos.y + fy * lx + fx * ly;
  }
}

/** `ship` is the player's own ship; `ships` is every hull in the world. */
export function stepCharacter(c: Character, input: MoveInput, ship: Ship, ships: Ship[], harbors: Harbor[], dt: number): void {
  if (c.atHelm) standAtHelm(c, ship);
  else if (c.aboard) stepOnDeck(c, input, ship, dt);
  else stepInWorld(c, input, ships, harbors, dt);
}
