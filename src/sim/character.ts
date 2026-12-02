import { approach } from './math.ts';
import type { Ship } from './ship.ts';
import { islandRadius, nearIsland } from './world.ts';

// The player's own body. It lives in the same world, at the same scale, as the
// ships: there is no separate "land map". Aboard, it stands at the helm; off the
// ship it walks on islands and swims everywhere else.

export const WALK_SPEED = 5; // m/s
export const SWIM_SPEED = 2.2;
const WALK_ACCEL = 30; // m/s^2 - feet grip
const SWIM_ACCEL = 6; // water doesn't
export const CHARACTER_RADIUS = 0.6;
/** How far from the hull you can be and still climb aboard. */
export const BOARD_RANGE = 4;

export interface Character {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  swimming: boolean;
  /** True while at the helm of the player's ship. */
  aboard: boolean;
}

export interface MoveInput {
  /** -1 = west, 1 = east. */
  moveX: number;
  /** -1 = north, 1 = south. */
  moveY: number;
}

export function createCharacter(ship: Ship): Character {
  const c: Character = { x: 0, y: 0, vx: 0, vy: 0, facing: 0, swimming: false, aboard: true };
  standAtHelm(c, ship);
  return c;
}

export function standAtHelm(c: Character, ship: Ship): void {
  const off = -ship.cls.length * 0.3;
  c.x = ship.x + Math.cos(ship.heading) * off;
  c.y = ship.y + Math.sin(ship.heading) * off;
  c.vx = ship.vx;
  c.vy = ship.vy;
  c.facing = ship.heading;
  c.swimming = false;
}

/**
 * How far outside the hull a point is, in "hull widths": < 1 is inside the hull,
 * 1 is on the rail. Also returns the point in the ship's own frame.
 */
function hullCoords(ship: Ship, x: number, y: number) {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const dx = x - ship.x;
  const dy = y - ship.y;
  const lx = dx * fx + dy * fy;
  const ly = -dx * fy + dy * fx;
  const a = ship.cls.length / 2;
  const b = ship.cls.beam / 2;
  return { lx, ly, k: Math.hypot(lx / a, ly / b), fx, fy };
}

export function canBoard(c: Character, ship: Ship): boolean {
  if (c.aboard || ship.sinking > 0) return false;
  return hullCoords(ship, c.x, c.y).k < 1 + BOARD_RANGE / (ship.cls.beam / 2);
}

/** Go over the side, on whichever side is nearer to land. */
export function disembark(c: Character, ship: Ship): void {
  const rx = -Math.sin(ship.heading);
  const ry = Math.cos(ship.heading);
  const off = ship.cls.beam / 2 + CHARACTER_RADIUS + 0.4;
  let side = 1;
  const isl = nearIsland(ship.x, ship.y, 150);
  if (isl) {
    const shoreGap = (s: number) => {
      const dx = ship.x + rx * off * s - isl.x;
      const dy = ship.y + ry * off * s - isl.y;
      return Math.hypot(dx, dy) - islandRadius(isl, Math.atan2(dy, dx));
    };
    if (shoreGap(-1) < shoreGap(1)) side = -1;
  }
  c.x = ship.x + rx * off * side;
  c.y = ship.y + ry * off * side;
  c.vx = ship.vx;
  c.vy = ship.vy;
  c.facing = Math.atan2(ry * side, rx * side);
  c.aboard = false;
  c.swimming = !nearIsland(c.x, c.y, 0);
}

export function stepCharacter(c: Character, input: MoveInput, ships: Ship[], dt: number): void {
  c.swimming = !nearIsland(c.x, c.y, 0);
  const speed = c.swimming ? SWIM_SPEED : WALK_SPEED;
  const accel = (c.swimming ? SWIM_ACCEL : WALK_ACCEL) * dt;

  const len = Math.hypot(input.moveX, input.moveY);
  const tx = len > 0 ? (input.moveX / len) * speed : 0;
  const ty = len > 0 ? (input.moveY / len) * speed : 0;
  c.vx = approach(c.vx, tx, accel);
  c.vy = approach(c.vy, ty, accel);
  if (len > 0) c.facing = Math.atan2(input.moveY, input.moveX);

  c.x += c.vx * dt;
  c.y += c.vy * dt;

  // Hulls are solid: you swim round a ship, not through it.
  for (const s of ships) {
    if (s.sinking > 0) continue;
    const h = hullCoords(s, c.x, c.y);
    const min = 1 + CHARACTER_RADIUS / (s.cls.beam / 2);
    if (h.k >= min) continue;
    const scale = h.k > 1e-6 ? min / h.k : 0;
    const lx = scale ? h.lx * scale : 0;
    const ly = scale ? h.ly * scale : (s.cls.beam / 2) * min;
    c.x = s.x + h.fx * lx - h.fy * ly;
    c.y = s.y + h.fy * lx + h.fx * ly;
  }
}
