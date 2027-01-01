import { countOf } from '../inventory.ts';
import { driveLeft, isBroken } from './breakage.ts';
import { def } from '../kinds.ts';
import { approach, wrapAngle } from '../math.ts';
import { face } from './heading.ts';
import type { Player, World } from '../game.ts';
import { partDef, RUDDERS, SAILCLOTH } from '../kinds/parts.ts';
import type { ClothId, PartSlot, RudderId } from '../kinds/parts.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';
import { IDLE } from './intent.ts';
import { drive } from './motion.ts';
import { shift } from './pos.ts';

// Sails: what moves a ship, and how handily. There is no wind: the sails are a throttle.
// She works up to a speed set by how much sail is raised, at a steady rate, and slows at a
// steady rate when sail comes in. The wheel is here too, since a rudder only bites when she
// is moving.
//
// What her sails are made of, and her rudder, are parts fitted to her: rows in `kinds/parts.ts`,
// each multiplying what her kind gives. Everything that asks how fast she is or how handily she
// turns asks `handling`, which is the one place the two are put together.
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
  /** The cloth of her sails and the rudder she has when she is new. Canvas and a plain rudder where this is left out. */
  standard?: Fitted;
}

/** The parts fitted to a ship's sails and steering, each by its id in `kinds/parts.ts`. */
export interface Fitted {
  cloth: ClothId;
  rudder: RudderId;
}

export interface Sails {
  /** Where the rudder is, -1 (port) .. 1 (starboard). */
  rudder: number;
  /** How much sail she is to carry, 0..SAIL_NOTCHES. */
  notch: number;
  /** How much sail is set right now, 0..1. It lags behind `notch`. */
  set: number;
  /** How fast she is turning, in radians a second. */
  turning: number;
  /** What her sails are made of now, and which rudder she has. They start as her kind's standard ones, and may be changed for others. */
  fitted: Fitted;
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
const LIMPS = 0.3; // how much of her speed is left with every mast or funnel down
const ADRIFT = 0.4; // how much of her turning is left without her rudder
const HELM_RESPONSE = 5; // how quickly turn rate follows the rudder (1/s)

/** The parts a ship of this kind has when she is new. */
function standard(d: SailsDef): Fitted {
  return { cloth: d.standard?.cloth ?? 'canvas', rudder: d.standard?.rudder ?? 'plain' };
}

/**
 * How a ship sails as she is fitted now: her top speed, how quickly she gains speed and how
 * quickly she turns, each as a multiple of a brig's with standard parts. It is her kind's
 * number times that of the part fitted.
 */
export function handling(ship: Ship): { speed: number; accel: number; turn: number } {
  const d = def(ship, 'sails');
  const cloth = SAILCLOTH[ship.sails.fitted.cloth];
  const rudder = RUDDERS[ship.sails.fitted.rudder];
  // With nothing left to drive her she still makes a little way, and with her rudder gone she is steered with her sails.
  const drive = LIMPS + (1 - LIMPS) * driveLeft(ship);
  const steers = isBroken(ship, 'rudder') ? ADRIFT : 1;
  return { speed: d.speed * cloth.speed * drive, accel: d.accel * cloth.accel * drive, turn: d.turn * rudder.turn * steers };
}

/** The speed a ship settles at with this much sail set (0..1), as she is fitted now. */
export function topSpeed(ship: Ship, set = 1): number {
  return TOP_SPEED * handling(ship).speed * set;
}

/** Sails for a ship new to the world: nothing set yet, most of it about to be, and her kind's standard parts. `d` is her kind's sails. */
export function furled(d: SailsDef): Sails {
  return { rudder: 0, notch: 2, set: 0, turning: 0, fitted: standard(d) };
}

/** Why a player cannot have a part fitted to a ship, or '' if they can. `by` is the player. It may be done wherever she is, and the part comes out of the player's inventory. */
export function partBlock(ship: Ship, slot: PartSlot, part: string, by: Player): string {
  if (ship.owner !== by.id) return 'Not your ship';
  if (ship.hull.sinking > 0) return 'She is sinking';
  if (!partDef(slot, part)) return 'There is no such part';
  if (ship.sails.fitted[slot] === part) return 'That is fitted already';
  if (!countOf(by.inventory, slot, part)) return 'You have none to fit';
  return '';
}

/**
 * Fit a part to her, in place of the one she has in that slot. Anything that
 * is not a part for that slot is left out. Besides `furled`, `standardParts` and `restoreParts`,
 * this is the only place that says which parts she has. The `fit-part` command calls it, once
 * `partBlock` has nothing against it.
 */
export function fitPart(sails: Sails, slot: PartSlot, part: string): void {
  if (!partDef(slot, part)) return;
  if (slot === 'cloth') sails.fitted.cloth = part as ClothId;
  else sails.fitted.rudder = part as RudderId;
}

/** Give her the parts her kind has when new, in place of whatever is fitted: for a ship changed for one of another kind. `d` is the sails of the kind she now is. */
export function standardParts(sails: Sails, d: SailsDef): void {
  sails.fitted = standard(d);
}

/**
 * Put back the parts a ship had when she was saved: `saved` holds the id of her cloth and of her
 * rudder. Each is left as her kind has it where the save says nothing of it or names a part
 * that no longer exists.
 */
export function restoreParts(sails: Sails, saved: unknown): void {
  if (typeof saved !== 'object' || saved === null) return;
  const { cloth, rudder } = saved as Record<string, unknown>;
  if (typeof cloth === 'string') fitPart(sails, 'cloth', cloth);
  if (typeof rudder === 'string') fitPart(sails, 'rudder', rudder);
}

/** Have her carry this much sail, 0..SAIL_NOTCHES. It is set or taken in over the next second or so. */
export function setSail(sails: Sails, notch: number): void {
  sails.notch = Math.max(0, Math.min(SAIL_NOTCHES, notch));
}

/** Have all she is to carry set at once, for a ship that arrives already under way. */
export function fill(sails: Sails): void {
  sails.set = sails.notch / SAIL_NOTCHES;
}

/** Take in what is set, at this many seconds' worth, however much she is to carry. */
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

/** Every ship sails on, with her wheel where her intent holds it. */
export function stepSails(world: World, dt: number): void {
  for (const s of ships(world)) sail(s, (s.intent ?? IDLE).turn, dt);
}

/** A ship sails for this long with the wheel held at `turn`: -1 to port, 1 to starboard. */
export function sail(s: Ship, turn: number, dt: number): void {
  const now = handling(s);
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
  const target = topSpeed(s, sails.set);
  u = approach(u, target, (u < target ? ACCEL * now.accel : DECEL) * dt);
  l -= l * KEEL * dt;

  // The rudder only bites when water is flowing past it.
  const authority = Math.max(MIN_STEER, Math.min(1, Math.abs(u) / STEER_SPEED));
  const targetTurning = sails.rudder * MAX_TURN * now.turn * authority;
  sails.turning += (targetTurning - sails.turning) * Math.min(1, HELM_RESPONSE * dt);

  drive(s.motion, fx * u + rx * l, fy * u + ry * l);
  shift(s.pos, s.motion.vx * dt, s.motion.vy * dt);
  face(s, wrapAngle(s.heading + sails.turning * dt));
}
