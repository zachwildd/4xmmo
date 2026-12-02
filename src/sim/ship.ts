import { approach, clamp, wrapAngle } from './math.ts';
import { BRIG } from './classes.ts';
import type { ShipClass } from './classes.ts';
import { createStorage } from './items.ts';
import type { Storage } from './items.ts';
import type { Wind } from './wind.ts';

// World units are metres, seconds, radians. Heading 0 = east, clockwise on screen (y down).

export const SAIL_NOTCHES = 3;

// --- Tuning ---------------------------------------------------------------
// Arcade handling: the ship goes where you point it. Wind is a speed bonus
// or penalty, never a wall, and the helm answers at any speed.
const THRUST = 0.39; // forward accel per (m/s of wind) at full sail with the wind astern
const DRAG = 0.35; // forward water drag (1/s) - higher = snappier speed changes
const TURN_DRAG = 0.2; // extra forward drag per rad/s of turn
const KEEL = 4; // sideways drag (1/s) - how hard the hull resists sliding in turns
const LEEWAY = 0; // sideways push from wind on the sails (0 = none)
const MAX_TURN = 0.55; // rad/s at full rudder with good way on
const STEER_SPEED = 3; // m/s needed for full rudder authority
const MIN_STEER = 0.5; // rudder authority when dead in the water
const RUDDER_RATE = 5; // how fast the rudder goes over (1/s)
const RUDDER_RETURN = 4; // how fast it centres when released (1/s)
const SAIL_RATE = 1; // how fast sails are set or furled (1/s)
const HELM_RESPONSE = 5; // how quickly turn rate follows the rudder (1/s)
const MAX_BRACE = (55 * Math.PI) / 180; // how far the yards can swing

/** Speed factor by angle off the wind (degrees; 0 = bow into the wind). */
const POLAR: [number, number][] = [
  [0, 0.55],
  [45, 0.65],
  [90, 0.85],
  [135, 1.0],
  [180, 0.95],
];

export function polar(offWind: number): number {
  const deg = (clamp(offWind, 0, Math.PI) * 180) / Math.PI;
  for (let i = 1; i < POLAR.length; i++) {
    const [d1, v1] = POLAR[i];
    if (deg <= d1) {
      const [d0, v0] = POLAR[i - 1];
      return v0 + ((v1 - v0) * (deg - d0)) / (d1 - d0);
    }
  }
  return POLAR[POLAR.length - 1][1];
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
  cls: ShipClass;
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
  /** Yard angle relative to athwartships (visual, but derived in sim). */
  brace: number;
  /** Angle between bow and the direction the wind comes from, 0..PI. */
  offWind: number;
  /** Current sail efficiency 0..1 from the polar. */
  drive: number;
  aground: boolean;
  hp: number;
  maxHp: number;
  /** 0 while afloat; seconds since the ship started going down otherwise. */
  sinking: number;
  /** [port, starboard] */
  batteries: [Battery, Battery];
  /** Cargo. Spills into the sea when the ship sinks. */
  hold: Storage;
}

export interface ShipInput {
  /** -1 = turn to port, 1 = turn to starboard. */
  turn: number;
}

export function createShip(x: number, y: number, id = 0, cls: ShipClass = BRIG): Ship {
  return {
    id,
    cls,
    x,
    y,
    vx: 0,
    vy: 0,
    heading: -Math.PI / 2,
    angVel: 0,
    rudder: 0,
    sailNotch: 2,
    sail: 0,
    brace: 0,
    offWind: Math.PI,
    drive: 0,
    aground: false,
    hp: cls.maxHp,
    maxHp: cls.maxHp,
    sinking: 0,
    batteries: [
      { reload: 0, next: -1, timer: 0 },
      { reload: 0, next: -1, timer: 0 },
    ],
    hold: createStorage(cls.holdCapacity),
  };
}

export function shipSpeed(s: Ship): number {
  return Math.hypot(s.vx, s.vy);
}

export function stepShip(s: Ship, input: ShipInput, wind: Wind, dt: number): void {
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

  // Wind relative to the bow: 0 = from dead astern, +-PI = from dead ahead.
  const rel = wrapAngle(wind.dir - s.heading);
  s.offWind = Math.PI - Math.abs(rel);
  s.drive = polar(s.offWind);

  u += s.sail * s.drive * wind.speed * THRUST * s.cls.speed * dt;
  l += s.sail * Math.sin(rel) * wind.speed * LEEWAY * dt;

  u -= u * (DRAG + TURN_DRAG * Math.abs(s.angVel)) * dt;
  l -= l * KEEL * dt;

  // The rudder only bites when water is flowing past it.
  const authority = Math.max(MIN_STEER, Math.min(1, Math.abs(u) / STEER_SPEED));
  const targetAngVel = s.rudder * MAX_TURN * s.cls.turn * authority;
  s.angVel += (targetAngVel - s.angVel) * Math.min(1, HELM_RESPONSE * dt);

  s.vx = fx * u + rx * l;
  s.vy = fy * u + ry * l;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.heading = wrapAngle(s.heading + s.angVel * dt);

  // Crew braces the yards to roughly bisect the wind and the keel line.
  const braceTarget = clamp(rel / 2, -MAX_BRACE, MAX_BRACE);
  s.brace = approach(s.brace, braceTarget, 0.8 * dt);
}
