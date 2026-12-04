import type { Character } from './character.ts';
import { lob } from './components/burst.ts';
import type { Game, Player } from './game.ts';
import { removeItem } from './items.ts';
import { KINDS } from './kinds.ts';

// Throwing grenades: who can, how far, and how often. What a grenade does once it has left
// the hand is in components/burst.ts.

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
export function canThrow(c: Character): boolean {
  return !c.swimming && !c.atHelm;
}

/** Where a grenade thrown at a spot would come down: there, or as far that way as an arm can throw. */
export function landing(c: Character, x: number, y: number): { x: number; y: number } {
  const far = Math.hypot(x - c.x, y - c.y);
  const k = far > THROW_RANGE ? THROW_RANGE / far : 1;
  return { x: c.x + (x - c.x) * k, y: c.y + (y - c.y) * k };
}

/**
 * Throw one of a player's grenades at a spot. Returns false, and does nothing, if they have
 * none, cannot throw from where they are, or have only just thrown one.
 */
export function throwGrenade(game: Game, who: Player, x: number, y: number): boolean {
  const c = who.character;
  if (!canThrow(c) || c.throwCooldown > 0 || removeItem(c.pack, 'grenade', 1) === 0) return false;
  const { x: x1, y: y1 } = landing(c, x, y);
  if (x !== c.x || y !== c.y) c.facing = Math.atan2(y - c.y, x - c.x);
  c.throwCooldown = THROW_TIME;
  lob(game, who, c, { x: x1, y: y1 }, FLIGHT_TIME);
  game.events.push({ type: 'throw', x: c.x, y: c.y });
  return true;
}

/** Arms that have thrown recover. */
export function stepThrowers(game: Game, dt: number): void {
  for (const p of game.players) p.character.throwCooldown = Math.max(0, p.character.throwCooldown - dt);
}
