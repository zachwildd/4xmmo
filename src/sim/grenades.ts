import type { Character } from './character.ts';
import { damageShip, pointInHull } from './game.ts';
import type { Game, Player } from './game.ts';
import { removeItem } from './items.ts';
import { onLand } from './islands.ts';

// Grenades: thrown by hand to a spot, where they go off if they land on something solid
// (a deck, a pier, the land) and hurt every ship close by. One that lands in the sea only
// splashes, however near a ship it falls. They hurt ships and nothing else.

/** A grenade in the air, on its way from the hand that threw it to where it will land. */
export interface Grenade {
  id: number;
  /** The player who threw it, to be credited with whatever it sinks. */
  owner: number;
  /** Where it is now. */
  x: number;
  y: number;
  /** Where it was thrown from, and where it will land. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Seconds in the air so far, and how long the whole flight takes. */
  age: number;
  life: number;
}

/** How far a grenade can be thrown, in metres. A throw at somewhere further lands this far off, in that direction. */
export const THROW_RANGE = 18;
/** Seconds a grenade is in the air, however far it goes. */
const FLIGHT_TIME = 0.9;
/** Seconds from one throw to the next. */
export const THROW_TIME = 1.5;
/** A ship whose hull comes within this of where a grenade goes off is hurt, in metres. */
export const BLAST_RADIUS = 4;
/** What a grenade takes off each ship it hurts: half of what a cannonball does. */
const BLAST_DAMAGE = 4;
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
  game.grenades.push({ id: game.nextId++, owner: who.id, x: c.x, y: c.y, x0: c.x, y0: c.y, x1, y1, age: 0, life: FLIGHT_TIME });
  game.events.push({ type: 'throw', x: c.x, y: c.y });
  return true;
}

/** A grenade as it is `age` seconds into its flight: where it is depends on nothing else. */
export function aged(g: Grenade, age: number): Grenade {
  const t = Math.max(0, Math.min(1, age / g.life));
  return { ...g, age: t * g.life, x: g.x0 + (g.x1 - g.x0) * t, y: g.y0 + (g.y1 - g.y0) * t };
}

/** Arms that have thrown recover. */
export function stepThrowers(game: Game, dt: number): void {
  for (const p of game.players) p.character.throwCooldown = Math.max(0, p.character.throwCooldown - dt);
}

/** Grenades fly on, and each lands when its time is up. */
export function stepGrenades(game: Game, dt: number): void {
  for (let i = game.grenades.length - 1; i >= 0; i--) {
    const g = game.grenades[i];
    Object.assign(g, aged(g, g.age + dt));
    if (g.age < g.life) continue;
    land(game, g);
    game.grenades.splice(i, 1);
  }
}

/** A grenade has come down. On a deck, a pier or the land it goes off; in the sea it is lost. */
function land(game: Game, g: Grenade): void {
  const afloat = game.ships.filter((s) => s.sinking === 0);
  const solid = onLand(game.harbors, g.x, g.y) || afloat.some((s) => pointInHull(s, g.x, g.y, 0));
  if (!solid) {
    game.events.push({ type: 'splash', x: g.x, y: g.y });
    return;
  }
  game.events.push({ type: 'explode', x: g.x, y: g.y });
  const thrower = game.players.find((p) => p.id === g.owner) ?? null;
  // Whoever's ship it is, the thrower's own included.
  for (const s of afloat) if (pointInHull(s, g.x, g.y, BLAST_RADIUS)) damageShip(game, s, BLAST_DAMAGE, thrower);
}
