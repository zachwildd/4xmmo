import type { Game, World } from '../game.ts';
import { HOME, nearIsland, nearLand } from '../islands.ts';
import type { Harbor } from '../islands.ts';
import { addItem, BULK_ITEMS } from '../items.ts';
import { def, KINDS, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { clamp, TAU, wrapAngle } from '../math.ts';
import { face } from './heading.ts';
import { createShip, ships } from './hull.ts';
import type { Ship } from './hull.ts';
import { fill, orderSail, SAIL_NOTCHES } from './sails.ts';

// Patrol: how a ship sails when nobody owns her and she sails herself. She holds a course
// for a while, dodges islands, and never strays far from the players. Her kind picks the
// flavour: 'wander' changes course often, 'steady' rarely, and 'flee' piles on sail and
// runs whenever a player's ship gets close. The world keeps a few of them afloat.

/** How she behaves: changing course often, running from anyone who comes close, or holding a course for a long while. */
export type Behaviour = 'wander' | 'flee' | 'steady';

export interface PatrolDef {
  behaviour: Behaviour;
  /** How likely this kind is to be the next to arrive, against the others. */
  weight: number;
  /** How many crates one carries when she arrives: the least and the most. A crate of bulk goods takes 50 of her storage. */
  cargo: [number, number];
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

/** The kinds of ship that sail themselves: every kind that says how one patrols. */
export const ENEMY_KINDS = (Object.keys(KINDS) as KindId[]).filter((kind) => kindDef(kind).patrol);

/** The player's ship nearest to this one, if any player has one. */
function nearestPlayerShip(world: World, s: Ship): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const o of ships(world)) {
    if (o.owner === undefined) continue;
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
  for (const s of ships(game)) {
    if (s.patrol && s.intent && s.hull.sinking === 0) s.intent.turn = patrolTurn(game, s, s.patrol, dt);
  }
}

/** Where a ship on patrol puts her wheel for this step, -1..1. She sets her own sail as she goes. With no player's ship in the world she holds the wheel amidships. */
function patrolTurn(game: Game, ship: Ship, patrol: Patrol, dt: number): number {
  const near = nearestPlayerShip(game, ship);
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
  orderSail(ship.sails, fleeing ? SAIL_NOTCHES : SAIL_NOTCHES - 1);
  if (fleeing) {
    patrol.course = Math.atan2(-dy, -dx);
    patrol.timer = Math.max(patrol.timer, 8);
  }

  // Land ahead? Turn away from it, and keep the new course for a while.
  const turn = avoidLand(ship, game.harbors);
  if (turn !== 0) {
    patrol.course = ship.heading + turn * 0.8;
    patrol.timer = Math.max(patrol.timer, 6);
    return turn;
  }

  return clamp(wrapAngle(patrol.course - ship.heading) * 2, -1, 1);
}

/** Which way to put the wheel over to miss land ahead, or 0 if the way is clear. Land further off than `reach` is not looked for. */
export function avoidLand(ship: Ship, harbors: Harbor[], reach = Infinity): number {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  for (const d of [0, 60, 130]) {
    if (d > reach) break;
    const isl = nearLand(harbors, ship.pos.x + fx * d, ship.pos.y + fy * d, 35);
    if (!isl) continue;
    const toStarboard = fx * (isl.y - ship.pos.y) - fy * (isl.x - ship.pos.x) > 0;
    return toStarboard ? -1 : 1;
  }
  return 0;
}

/** Give a ship a plausible cargo: a few kinds of bulk goods, and now and then a weapon. */
function loadCargo(game: Game, s: Ship): void {
  const [min, max] = def(s, 'patrol').cargo;
  let crates = Math.round(min + game.rng() * (max - min));
  const kinds = 2 + Math.floor(game.rng() * 2);
  for (let k = kinds; k > 0 && crates > 0; k--) {
    const item = BULK_ITEMS[Math.floor(game.rng() * BULK_ITEMS.length)];
    const n = k === 1 ? crates : Math.max(1, Math.round((crates / k) * (0.6 + game.rng() * 0.8)));
    crates -= addItem(s.storage, item, Math.min(n, crates));
  }
  if (game.rng() < 0.5) addItem(s.storage, 'cutlass', 1);
  if (game.rng() < 0.25) addItem(s.storage, 'mace', 1);
  if (game.rng() < 0.25) addItem(s.storage, 'pistol', 1);
  const rarer = game.rng();
  if (rarer < 0.5) addItem(s.storage, rarer < 0.15 ? 'musket' : rarer < 0.3 ? 'blunderbuss' : 'bow', 1);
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

/** An enemy arrives, under sail and laden: one of this kind, or of whichever kind comes up. */
export function spawnEnemy(game: Game, kind: KindId = pickEnemy(game)): Ship {
  // Near someone, so there is always something to chase; off the home island if nobody is about.
  const ps = game.players;
  const p = ps.length ? ps[ps.length > 1 ? Math.floor(game.rng() * ps.length) : 0].ship.pos : { x: HOME.pier.x1, y: HOME.pier.y1 + 200 };
  const others = ships(game);
  let x = p.x + 300;
  let y = p.y;
  for (let i = 0; i < 20; i++) {
    const a = game.rng() * TAU;
    const d = 260 + game.rng() * 120;
    x = p.x + Math.cos(a) * d;
    y = p.y + Math.sin(a) * d;
    const clear = others.every((o) => Math.hypot(o.pos.x - x, o.pos.y - y) > 80);
    if (clear && !nearIsland(x, y, 80)) break;
  }
  const s = createShip(game, kind, x, y);
  face(s, game.rng() * TAU - Math.PI);
  fill(s.sails);
  loadCargo(game, s);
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
