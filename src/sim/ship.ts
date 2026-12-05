import { approach, wrapAngle } from './math.ts';
import type { SailsDef } from './components/sails.ts';
import { def, kindDef } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { createStorage } from './items.ts';
import type { Mooring } from './harbor.ts';
import type { Storage } from './items.ts';

// World units are metres, seconds, radians. Heading 0 = east, clockwise on screen (y down).

export const SAIL_NOTCHES = 3;

// --- Tuning ---------------------------------------------------------------
// Arcade handling: there is no wind. The sails are a throttle: the ship works
// up to a speed set by how much sail is raised, at a steady rate, and slows at
// a steady rate when sail comes in. Class multipliers scale both.
const TOP_SPEED = 10; // m/s at full sail for a ship with speed 1
const ACCEL = 1.6; // m/s^2 gaining speed, for a ship with accel 1
const DECEL = 1.6; // m/s^2 losing speed
const KEEL = 4; // sideways drag (1/s) - how hard the hull resists sliding in turns
const MAX_TURN = 0.55; // rad/s at full rudder with good way on
const STEER_SPEED = 3; // m/s needed for full rudder authority
const MIN_STEER = 0.5; // rudder authority when dead in the water
const RUDDER_RATE = 5; // how fast the rudder goes over (1/s)
const RUDDER_RETURN = 4; // how fast it centres when released (1/s)
const SAIL_RATE = 1; // how fast sails are set or furled (1/s)
const HELM_RESPONSE = 5; // how quickly turn rate follows the rudder (1/s)

/** The speed a ship settles at with this much sail raised (0..1). */
export function topSpeed(sails: SailsDef, sail = 1): number {
  return TOP_SPEED * sails.speed * sail;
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

export interface Ship {
  id: number;
  /** The player she belongs to, by id. Null for a ship nobody owns, which sails herself. */
  owner: number | null;
  /** Which sort of ship she is (see kinds/ships.ts). */
  kind: KindId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  heading: number;
  angVel: number;
  /** Rudder position, -1 (port) .. 1 (starboard). */
  rudder: number;
  /** Ordered sail setting, 0..SAIL_NOTCHES. */
  sailNotch: number;
  /** Sail actually set right now, 0..1 (lags behind the order). */
  sail: number;
  aground: boolean;
  hp: number;
  maxHp: number;
  /** 0 while afloat; seconds since the ship started going down otherwise. */
  sinking: number;
  /** [port, starboard] */
  batteries: [Battery, Battery];
  /** Cargo. Spills into the sea when the ship sinks. */
  hold: Storage;
  /** The harbour berth the ship is tied up in, if any. A moored ship does not move. */
  mooring: Mooring | null;
}

export interface ShipInput {
  /** -1 = turn to port, 1 = turn to starboard. */
  turn: number;
}

export function createShip(x: number, y: number, id = 0, kind: KindId = 'brig'): Ship {
  const { health, storage } = kindDef(kind);
  return {
    id,
    owner: null,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    heading: -Math.PI / 2,
    angVel: 0,
    rudder: 0,
    sailNotch: 2,
    sail: 0,
    aground: false,
    hp: health!.max,
    maxHp: health!.max,
    sinking: 0,
    batteries: [
      { reload: 0, next: -1, timer: 0 },
      { reload: 0, next: -1, timer: 0 },
    ],
    hold: createStorage(storage!.capacity),
    mooring: null,
  };
}

export function shipSpeed(s: Ship): number {
  return Math.hypot(s.vx, s.vy);
}

export function stepShip(s: Ship, input: ShipInput, dt: number): void {
  // A little lag on the wheel and sails so the ship still has some weight.
  s.rudder = approach(s.rudder, input.turn, (input.turn === 0 ? RUDDER_RETURN : RUDDER_RATE) * dt);
  s.sail = approach(s.sail, s.sailNotch / SAIL_NOTCHES, SAIL_RATE * dt);

  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const rx = -fy;
  const ry = fx;

  // Velocity in the ship's frame: u = forward, l = sideways (to starboard).
  let u = s.vx * fx + s.vy * fy;
  let l = s.vx * rx + s.vy * ry;

  // Work up (or down) to the speed the raised sail gives, at a constant rate.
  const target = topSpeed(def(s, 'sails'), s.sail);
  u = approach(u, target, (u < target ? ACCEL * def(s, 'sails').accel : DECEL) * dt);
  l -= l * KEEL * dt;

  // The rudder only bites when water is flowing past it.
  const authority = Math.max(MIN_STEER, Math.min(1, Math.abs(u) / STEER_SPEED));
  const targetAngVel = s.rudder * MAX_TURN * def(s, 'sails').turn * authority;
  s.angVel += (targetAngVel - s.angVel) * Math.min(1, HELM_RESPONSE * dt);

  s.vx = fx * u + rx * l;
  s.vy = fy * u + ry * l;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.heading = wrapAngle(s.heading + s.angVel * dt);
}
