import type { FactionId } from '../factions.ts';
import type { Game } from '../game.ts';
import { directionAwayFromNearestLand, firstPointWithin, HOME, nearLand } from '../islands.ts';
import { def, KINDS, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { clamp, TAU, wrapAngle } from '../math.ts';
import { face } from './heading.ts';
import { createShip, ships } from './hull.ts';
import type { Ship } from './hull.ts';
import { fill, setSail, SAIL_NOTCHES } from './sails.ts';

// Patrol: how a ship sails when nobody owns her and she sails herself. She holds a course
// for a while, dodges islands, and never strays far from the players. Her kind picks the
// flavour: 'wander' changes course often, 'steady' rarely, and 'flee' piles on sail and
// runs whenever a player's ship gets close. The world keeps a few of them afloat.

/** How she behaves: changing course often, running from anyone who comes close, or holding a course for a long while. */
export type Behaviour = 'wander' | 'flee' | 'steady';

export interface PatrolDef {
  behaviour: Behaviour;
  /** Whose she is. */
  faction: FactionId;
  /** How likely this kind is to be the next to arrive, against the others. */
  weight: number;
}

export interface Patrol {
  /** The way she means to go. */
  course: number;
  /** Seconds until she picks another. */
  timer: number;
}

const LEASH = 450;
const FLEE_RANGE = 180;
/** Seconds between one enemy arriving and the next, while there are fewer than the world keeps. */
const RESPAWN_DELAY = 4;
/** How many enemies the world keeps afloat. */
export const MAX_ENEMIES = 8;
/** An enemy arrives between this far and this much further off the home shore. */
const ENEMY_OFFSHORE_MIN = 150;
const ENEMY_OFFSHORE_SPREAD = 150;

/** The kinds of ship that sail themselves: every kind that says how one patrols. */
export const ENEMY_KINDS = (Object.keys(KINDS) as KindId[]).filter((kind) => kindDef(kind).patrol);

/** Of the ships that belong to players, the nearest to this one, if there are any. */
function nearestOf(owned: Ship[], s: Ship): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const o of owned) {
    const d = Math.hypot(o.pos.x - s.pos.x, o.pos.y - s.pos.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/** Every ship on patrol, while she floats, decides where to hold her wheel. */
export function stepPatrols(game: Game, dt: number): void {
  const all = ships(game);
  const owned = all.filter((s) => s.owner !== undefined);
  for (const s of all) {
    if (s.patrol && s.intent && s.hull.sinking === 0) s.intent.turn = patrolTurn(game, s, s.patrol, owned, dt);
  }
}

/** Where a ship on patrol puts her wheel for this step, -1..1. She sets her own sail as she goes. With no player's ship in the world she holds the wheel amidships. */
function patrolTurn(game: Game, ship: Ship, patrol: Patrol, owned: Ship[], dt: number): number {
  const near = nearestOf(owned, ship);
  if (!near) return 0;
  const behaviour = def(ship, 'patrol').behaviour;
  const dx = near.pos.x - ship.pos.x;
  const dy = near.pos.y - ship.pos.y;
  const range = Math.hypot(dx, dy);

  patrol.timer -= dt;
  if (patrol.timer <= 0) {
    patrol.timer = behaviour === 'steady' ? 40 + game.rng() * 30 : 15 + game.rng() * 15;
    patrol.course = range > LEASH ? Math.atan2(dy, dx) + (game.rng() - 0.5) : game.rng() * Math.PI * 2 - Math.PI;
  }

  const fleeing = behaviour === 'flee' && range < FLEE_RANGE && near.hull.sinking === 0;
  setSail(ship.sails, fleeing ? SAIL_NOTCHES : SAIL_NOTCHES - 1);
  if (fleeing) {
    patrol.course = Math.atan2(-dy, -dx);
    patrol.timer = Math.max(patrol.timer, 8);
  }

  // Land ahead? Turn away from it, and keep the new course for a while.
  const turn = avoidLand(ship);
  if (turn !== 0) {
    patrol.course = ship.heading + turn * 0.8;
    patrol.timer = Math.max(patrol.timer, 6);
    return turn;
  }

  return clamp(wrapAngle(patrol.course - ship.heading) * 2, -1, 1);
}

/** Which way to put the wheel over to miss land ahead, or 0 if the way is clear. Land further off than `within` is not looked for. */
export function avoidLand(ship: Ship, within = Infinity): number {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  for (const d of [0, 60, 130]) {
    if (d > within) break;
    const x = ship.pos.x + fx * d;
    const y = ship.pos.y + fy * d;
    if (!nearLand(x, y, 35)) continue;
    // Turn the way that leads away from the land there.
    const away = directionAwayFromNearestLand(x, y);
    const toStarboard = fy * away.x - fx * away.y > 0;
    return toStarboard ? -1 : 1;
  }
  return 0;
}

/** Which kind of enemy arrives next: each as likely as its weight says. */
function pickEnemy(game: Game): KindId {
  let total = 0;
  for (const kind of ENEMY_KINDS) total += kindDef(kind).patrol!.weight;
  let r = game.rng() * total;
  for (const kind of ENEMY_KINDS) {
    r -= kindDef(kind).patrol!.weight;
    if (r < 0) return kind;
  }
  return ENEMY_KINDS[0];
}

/** A place in the water around the home island, clear of every ship already there. */
export function openWaterNearHome(game: Game): { x: number; y: number } {
  // In the water around the home island, wherever a player is, so the starting waters are never empty.
  const others = ships(game);
  let { x, y } = HOME.middle;
  for (let i = 0; i < 20; i++) {
    // Coming in from the open sea towards the island, as far off its shore as she is to arrive.
    const a = game.rng() * TAU;
    const off = ENEMY_OFFSHORE_MIN + game.rng() * ENEMY_OFFSHORE_SPREAD;
    const far = HOME.reach + 2 * (ENEMY_OFFSHORE_MIN + ENEMY_OFFSHORE_SPREAD);
    ({ x, y } = firstPointWithin(HOME.middle.x + Math.cos(a) * far, HOME.middle.y + Math.sin(a) * far, a + Math.PI, off));
    if (others.every((o) => Math.hypot(o.pos.x - x, o.pos.y - y) > 80)) break;
  }
  return { x, y };
}

/** An enemy arrives, under sail: one of this kind, or of whichever kind comes up, at the place given or in open water. */
export function spawnEnemy(game: Game, kind: KindId = pickEnemy(game), at: { x: number; y: number } = openWaterNearHome(game)): Ship {
  const s = createShip(game, kind, at.x, at.y);
  face(s, game.rng() * TAU - Math.PI);
  fill(s.sails);
  s.faction = def(s, 'patrol').faction;
  s.patrol = { course: s.heading, timer: 0 };
  return s;
}

/** While there are fewer enemies afloat than the world keeps, another arrives every few seconds. */
export function respawnEnemies(game: Game, dt: number): void {
  if (ships(game).filter((s) => s.owner === undefined).length >= game.maxEnemies) return;
  game.respawn += dt;
  if (game.respawn >= RESPAWN_DELAY) {
    game.respawn = 0;
    spawnEnemy(game);
  }
}
