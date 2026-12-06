import type { Game } from '../game.ts';
import { def } from '../kinds.ts';
import { fireCannonball } from './cannonball.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Guns: a ship's two broadsides. A side fires as a ripple, one gun after another from the
// bow, and is then loaded again before it can fire.

export interface GunsDef {
  /** Where the guns stand along each side, in metres forward of midships, bow first. */
  at: number[];
  /** Seconds to load a broadside again. */
  reload: number;
}

/** One broadside. */
export interface Battery {
  /** Seconds until the guns are loaded again (0 = ready). */
  reload: number;
  /** Index of the next gun to fire in the current ripple, or -1 if not firing. */
  next: number;
  /** Seconds until that gun fires. */
  timer: number;
}

/** A ship's guns: the port broadside, then the starboard. */
export type Guns = [Battery, Battery];

export type Side = 0 | 1; // 0 = port, 1 = starboard

/** How fast shot leaves a gun, in metres a second. */
export const MUZZLE_SPEED = 120;
const FLIGHT_TIME = 1.9;
export const GUN_RANGE = MUZZLE_SPEED * FLIGHT_TIME;
/** Half-angle of the random scatter per shot. */
export const GUN_SPREAD = 0.035;

/** Guns for a ship new to the world: both sides loaded. */
export function loaded(): Guns {
  return [
    { reload: 0, next: -1, timer: 0 },
    { reload: 0, next: -1, timer: 0 },
  ];
}

/** Both sides loaded and nothing firing, at once: for a ship made new again. */
export function makeReady(guns: Guns): void {
  for (const b of guns) {
    b.reload = 0;
    b.next = -1;
  }
}

/** Order a broadside. Returns false if that side isn't loaded. */
export function orderFire(ship: Ship, side: Side): boolean {
  const b = ship.guns[side];
  if (b.reload > 0 || b.next >= 0 || ship.hull.sinking > 0) return false;
  b.next = 0;
  b.timer = 0;
  return true;
}

/** Every ship's guns: a side that is loading loads, and one that is firing fires each gun as it comes due. */
export function stepGuns(game: Game, dt: number): void {
  for (const s of ships(game)) stepShipGuns(game, s, dt);
}

function stepShipGuns(game: Game, ship: Ship, dt: number): void {
  const d = def(ship, 'guns');
  for (let side = 0; side < 2; side++) {
    const b = ship.guns[side];
    if (b.reload > 0) b.reload = Math.max(0, b.reload - dt);
    if (b.next < 0) continue;
    // Guns go off one after another down the side rather than all at once.
    b.timer -= dt;
    while (b.next >= 0 && b.timer <= 0) {
      fireGun(game, ship, side as Side, d.at[b.next]);
      b.timer += 0.06 + game.rng() * 0.06;
      if (++b.next >= d.at.length) {
        b.next = -1;
        b.reload = d.reload;
      }
    }
  }
}

function fireGun(game: Game, ship: Ship, side: Side, at: number): void {
  const sign = side === 0 ? -1 : 1;
  const halfBeam = def(ship, 'hull').beam / 2;
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const x = ship.pos.x + fx * at - fy * sign * halfBeam;
  const y = ship.pos.y + fy * at + fx * sign * halfBeam;
  const dir = ship.heading + (sign * Math.PI) / 2 + (game.rng() * 2 - 1) * GUN_SPREAD;
  const speed = MUZZLE_SPEED * (1 + (game.rng() - 0.5) * 0.08);
  fireCannonball(game, ship, x, y, ship.motion.vx + Math.cos(dir) * speed, ship.motion.vy + Math.sin(dir) * speed, FLIGHT_TIME * (1 + (game.rng() - 0.5) * 0.1));
  game.events.push({ type: 'fire', x, y, dir });
}
