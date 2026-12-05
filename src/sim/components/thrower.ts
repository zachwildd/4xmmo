import { each } from '../entities.ts';
import type { Game, Player } from '../game.ts';
import { removeItem } from '../items.ts';
import { KINDS } from '../kinds.ts';
import { lob } from './burst.ts';
import { face } from './heading.ts';
import { isAtHelm, isSwimming } from './place.ts';
import type { Person } from './place.ts';

// Thrower: a person throwing grenades: who can, how far, and how often. What a grenade does
// once it has left the hand is in burst.ts.

export interface Thrower {
  /** Seconds until they can throw another. */
  cooldown: number;
}

/** A thrower new to the world, arm rested. */
export function newThrower(): Thrower {
  return { cooldown: 0 };
}

/** How far a grenade can be thrown, in metres. A throw at somewhere further lands this far off, in that direction. */
export const THROW_RANGE = 18;
/** Seconds a grenade is in the air, however far it goes. */
const FLIGHT_TIME = 0.9;
/** Seconds from one throw to the next. */
export const THROW_TIME = 1.5;
/** A ship whose hull comes within this of where a grenade goes off is hurt, in metres. */
export const BLAST_RADIUS = KINDS.grenade.burst.radius;
/** How many grenades everyone starts with. There is no other way to come by them yet. */
export const STARTING_GRENADES = 3;

/** Is the player somewhere they can throw from? On land or walking a deck: not swimming, and not at the wheel. */
export function canThrow(c: Person): boolean {
  return !isSwimming(c) && !isAtHelm(c);
}

/** Where a grenade thrown at a spot would come down: there, or as far that way as an arm can throw. */
export function landing(c: Person, x: number, y: number): { x: number; y: number } {
  const far = Math.hypot(x - c.pos.x, y - c.pos.y);
  const k = far > THROW_RANGE ? THROW_RANGE / far : 1;
  return { x: c.pos.x + (x - c.pos.x) * k, y: c.pos.y + (y - c.pos.y) * k };
}

/**
 * Throw one of a player's grenades at a spot. Returns false, and does nothing, if they have
 * none, cannot throw from where they are, or have only just thrown one.
 */
export function throwGrenade(game: Game, who: Player, x: number, y: number): boolean {
  const c = who.person;
  if (!canThrow(c) || c.thrower.cooldown > 0 || removeItem(c.storage, 'grenade', 1) === 0) return false;
  const { x: x1, y: y1 } = landing(c, x, y);
  if (x !== c.pos.x || y !== c.pos.y) face(c, Math.atan2(y - c.pos.y, x - c.pos.x));
  c.thrower.cooldown = THROW_TIME;
  lob(game, who, c.pos, { x: x1, y: y1 }, FLIGHT_TIME);
  game.events.push({ type: 'throw', x: c.pos.x, y: c.pos.y });
  return true;
}

/** Arms that have thrown recover. */
export function stepThrowers(game: Game, dt: number): void {
  for (const e of each(game, 'thrower')) e.thrower.cooldown = Math.max(0, e.thrower.cooldown - dt);
}
