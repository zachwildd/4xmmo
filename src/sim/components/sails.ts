import type { With } from '../entities.ts';
import { def } from '../kinds.ts';
import { approach, wrapAngle } from '../math.ts';
import { face } from './heading.ts';
import type { World } from '../game.ts';
import { ships } from './hull.ts';
import { IDLE } from './intent.ts';
import { isMoored } from './mooring.ts';
import { drive, slow } from './motion.ts';
import { shift } from './pos.ts';

// Sails: what moves a ship, and how handily. There is no wind: the sails are a throttle.
// She works up to a speed set by how much sail is raised, at a steady rate, and slows at a
// steady rate when sail comes in. The wheel is here too, since a rudder only bites when she
// is moving.
//
// World units are metres, seconds, radians. Heading 0 = east, clockwise on screen (y down).

export interface SailsDef {
  /** Top speed, as a multiple of a brig's. */
  speed: number;
  /** How quickly she gains speed, as a multiple of a brig's. */
  accel: number;
  /** How quickly she turns, as a multiple of a brig's. */
  turn: number;
  /** Where each mast stands, in metres forward of midships, and half the width of its yard. */
  masts: { x: number; yard: number }[];
}

export interface Sails {
  /** Where the rudder is, -1 (port) .. 1 (starboard). */
  rudder: number;
  /** How much sail has been ordered, 0..SAIL_NOTCHES. */
  notch: number;
  /** How much sail is set right now, 0..1. It lags behind the order. */
  set: number;
  /** How fast she is turning, in radians a second. */
  turning: number;
}

export const SAIL_NOTCHES = 3;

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

/** The speed a ship settles at with this much sail set (0..1). */
export function topSpeed(sails: SailsDef, set = 1): number {
  return TOP_SPEED * sails.speed * set;
}

/** Sails for a ship new to the world: nothing set yet, and most of it ordered. */
export function furled(): Sails {
  return { rudder: 0, notch: 2, set: 0, turning: 0 };
}

/** Order this much sail, 0..SAIL_NOTCHES. It is set or taken in over the next second or so. */
export function orderSail(sails: Sails, notch: number): void {
  sails.notch = Math.max(0, Math.min(SAIL_NOTCHES, notch));
}

/** Have what was ordered set at once, for a ship that arrives already under way. */
export function fill(sails: Sails): void {
  sails.set = sails.notch / SAIL_NOTCHES;
}

/** Take in what is set, at this many seconds' worth, whatever has been ordered. */
export function lower(sails: Sails, dt: number): void {
  sails.set = Math.max(0, sails.set - dt);
}

/** Put the wheel amidships and stop her turning. */
export function centre(sails: Sails): void {
  sails.rudder = 0;
  sails.turning = 0;
}

/** Everything in and the wheel amidships, at once: a ship laid up. */
export function stow(sails: Sails): void {
  centre(sails);
  sails.notch = 0;
  sails.set = 0;
}

/** Every ship that is free to move sails on, with her wheel where her intent holds it. One told to lie at anchor takes in sail and loses way. */
export function stepSails(world: World, dt: number): void {
  for (const s of ships(world)) {
    if (isMoored(s)) continue;
    const intent = s.intent ?? IDLE;
    if (intent.anchor) {
      orderSail(s.sails, 0);
      slow(s.motion, Math.max(0, 1 - 1.5 * dt));
    }
    sail(s, intent.turn, dt);
  }
}

/** A ship sails for this long with the wheel held at `turn`: -1 to port, 1 to starboard. */
export function sail(s: With<'pos' | 'heading' | 'motion' | 'sails'>, turn: number, dt: number): void {
  const d = def(s, 'sails');
  const sails = s.sails;
  // A little lag on the wheel and sails so the ship still has some weight.
  sails.rudder = approach(sails.rudder, turn, (turn === 0 ? RUDDER_RETURN : RUDDER_RATE) * dt);
  sails.set = approach(sails.set, sails.notch / SAIL_NOTCHES, SAIL_RATE * dt);

  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const rx = -fy;
  const ry = fx;

  // Velocity in the ship's frame: u = forward, l = sideways (to starboard).
  let u = s.motion.vx * fx + s.motion.vy * fy;
  let l = s.motion.vx * rx + s.motion.vy * ry;

  // Work up (or down) to the speed the raised sail gives, at a constant rate.
  const target = topSpeed(d, sails.set);
  u = approach(u, target, (u < target ? ACCEL * d.accel : DECEL) * dt);
  l -= l * KEEL * dt;

  // The rudder only bites when water is flowing past it.
  const authority = Math.max(MIN_STEER, Math.min(1, Math.abs(u) / STEER_SPEED));
  const targetTurning = sails.rudder * MAX_TURN * d.turn * authority;
  sails.turning += (targetTurning - sails.turning) * Math.min(1, HELM_RESPONSE * dt);

  drive(s.motion, fx * u + rx * l, fy * u + ry * l);
  shift(s.pos, s.motion.vx * dt, s.motion.vy * dt);
  face(s, wrapAngle(s.heading + sails.turning * dt));
}
