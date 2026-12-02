import { aiTurn } from './ai.ts';
import type { AiState } from './ai.ts';
import { approach, makeRng, TAU } from './math.ts';
import { createCharacter, interact as characterInteract, stepCharacter } from './character.ts';
import type { Action, Character } from './character.ts';
import { BRIG, ENEMY_CLASSES } from './classes.ts';
import type { ShipClass } from './classes.ts';
import { createShip, SAIL_NOTCHES, stepShip } from './ship.ts';
import type { Ship } from './ship.ts';
import { windAt } from './wind.ts';
import { collideShip, HOME, nearIsland } from './world.ts';

// --- Gunnery tuning -----------------------------------------------------------
const MUZZLE_SPEED = 120;
const FLIGHT_TIME = 1.9;
export const GUN_RANGE = MUZZLE_SPEED * FLIGHT_TIME;
/** Half-angle of the random scatter per shot. */
export const GUN_SPREAD = 0.035;
const BALL_DAMAGE = 8;
export const SINK_TIME = 5;
const RESPAWN_DELAY = 4;

export type Side = 0 | 1; // 0 = port, 1 = starboard

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  owner: number;
}

/** Things that happened this step, for the renderer (and later, the network) to react to. */
export type GameEvent =
  | { type: 'fire'; x: number; y: number; dir: number }
  | { type: 'splash'; x: number; y: number }
  | { type: 'hit'; x: number; y: number }
  | { type: 'thud'; x: number; y: number }
  | { type: 'sunk'; x: number; y: number };

export interface Game {
  time: number;
  player: Ship;
  /** All ships, player included. */
  ships: Ship[];
  balls: Ball[];
  events: GameEvent[];
  ai: Map<number, AiState>;
  rng: () => number;
  respawn: number;
  /** How many enemies the world keeps afloat at once. */
  maxEnemies: number;
  kills: number;
  nextId: number;
  /** The player's body: at the helm of `player`, or walking / swimming in the world. */
  character: Character;
}

export interface PlayerInput {
  /** Rudder order while at the helm. */
  turn: number;
  /** Walk / swim direction while off the ship (world axes: x east, y south). */
  moveX?: number;
  moveY?: number;
}

/**
 * `start` is where the player begins: 'home' puts them on the beach of the home
 * island with their ship berthed at the pier; a point puts them at the helm of
 * their ship at that spot, under sail (used by tests and debugging).
 */
export function createGame(seed = 1, start: 'home' | { x: number; y: number } = 'home'): Game {
  const atHome = start === 'home';
  const berth = atHome ? HOME.berth : start;
  const player = createShip(berth.x, berth.y, 0, BRIG);
  if (atHome) {
    player.heading = HOME.berth.heading;
    player.sailNotch = 0;
  }
  const game: Game = {
    time: 0,
    player,
    ships: [player],
    balls: [],
    events: [],
    ai: new Map(),
    rng: makeRng(seed),
    respawn: 0,
    maxEnemies: ENEMY_CLASSES.length,
    kills: 0,
    nextId: 1,
    character: createCharacter(player),
  };
  if (atHome) {
    const c = game.character;
    c.aboard = false;
    c.atHelm = false;
    c.x = HOME.spawn.x;
    c.y = HOME.spawn.y;
    c.vx = 0;
    c.vy = 0;
    c.facing = HOME.spawn.facing;
  }
  // Start with one of each so every class is on show.
  for (const cls of ENEMY_CLASSES) spawnEnemy(game, cls);
  return game;
}

function pickClass(game: Game): ShipClass {
  let total = 0;
  for (const c of ENEMY_CLASSES) total += c.spawnWeight;
  let r = game.rng() * total;
  for (const c of ENEMY_CLASSES) {
    r -= c.spawnWeight;
    if (r < 0) return c;
  }
  return ENEMY_CLASSES[0];
}

function spawnEnemy(game: Game, cls: ShipClass = pickClass(game)): void {
  const p = game.player;
  let x = p.x + 300;
  let y = p.y;
  for (let i = 0; i < 20; i++) {
    const a = game.rng() * TAU;
    const d = 260 + game.rng() * 120;
    x = p.x + Math.cos(a) * d;
    y = p.y + Math.sin(a) * d;
    const clear = game.ships.every((o) => Math.hypot(o.x - x, o.y - y) > 80);
    if (clear && !nearIsland(x, y, 80)) break;
  }
  const s = createShip(x, y, game.nextId++, cls);
  s.heading = game.rng() * TAU - Math.PI;
  s.sail = s.sailNotch / SAIL_NOTCHES;
  game.ships.push(s);
  game.ai.set(s.id, { course: s.heading, timer: 0 });
}

/** The interact key: leave or take the helm, jump overboard, or climb aboard. */
export function interact(game: Game): Action | null {
  return characterInteract(game.character, game.player);
}

/** Order a broadside. Returns false if that side isn't loaded. */
export function orderFire(ship: Ship, side: Side): boolean {
  const b = ship.batteries[side];
  if (b.reload > 0 || b.next >= 0 || ship.sinking > 0) return false;
  b.next = 0;
  b.timer = 0;
  return true;
}

function stepBatteries(game: Game, ship: Ship, dt: number): void {
  for (let side = 0; side < 2; side++) {
    const b = ship.batteries[side];
    if (b.reload > 0) b.reload = Math.max(0, b.reload - dt);
    if (b.next < 0) continue;
    // Guns go off one after another down the side rather than all at once.
    b.timer -= dt;
    while (b.next >= 0 && b.timer <= 0) {
      fireGun(game, ship, side as Side, ship.cls.gunX[b.next]);
      b.timer += 0.06 + game.rng() * 0.06;
      if (++b.next >= ship.cls.gunX.length) {
        b.next = -1;
        b.reload = ship.cls.reload;
      }
    }
  }
}

function fireGun(game: Game, ship: Ship, side: Side, gunX: number): void {
  const sign = side === 0 ? -1 : 1;
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  const x = ship.x + fx * gunX - fy * sign * (ship.cls.beam / 2);
  const y = ship.y + fy * gunX + fx * sign * (ship.cls.beam / 2);
  const dir = ship.heading + (sign * Math.PI) / 2 + (game.rng() * 2 - 1) * GUN_SPREAD;
  const speed = MUZZLE_SPEED * (1 + (game.rng() - 0.5) * 0.08);
  game.balls.push({
    x,
    y,
    vx: ship.vx + Math.cos(dir) * speed,
    vy: ship.vy + Math.sin(dir) * speed,
    age: 0,
    life: FLIGHT_TIME * (1 + (game.rng() - 0.5) * 0.1),
    owner: ship.id,
  });
  game.events.push({ type: 'fire', x, y, dir });
}

function pointInHull(s: Ship, x: number, y: number): boolean {
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const dx = x - s.x;
  const dy = y - s.y;
  const lx = (dx * fx + dy * fy) / (s.cls.length / 2);
  const ly = (-dx * fy + dy * fx) / (s.cls.beam / 2 + 0.5);
  return lx * lx + ly * ly < 1;
}

function stepBalls(game: Game, dt: number): void {
  for (let i = game.balls.length - 1; i >= 0; i--) {
    const b = game.balls[i];
    b.age += dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    let done = false;
    for (const s of game.ships) {
      if (s.id === b.owner || s.sinking > 0 || !pointInHull(s, b.x, b.y)) continue;
      s.hp -= BALL_DAMAGE;
      game.events.push({ type: 'hit', x: b.x, y: b.y });
      if (s.hp <= 0) {
        s.hp = 0;
        s.sinking = 1e-6;
        game.events.push({ type: 'sunk', x: s.x, y: s.y });
        if (b.owner === game.player.id) game.kills++;
      }
      done = true;
      break;
    }
    if (!done && nearIsland(b.x, b.y, 0)) {
      game.events.push({ type: 'thud', x: b.x, y: b.y });
      done = true;
    }
    if (!done && b.age >= b.life) {
      game.events.push({ type: 'splash', x: b.x, y: b.y });
      done = true;
    }
    if (done) game.balls.splice(i, 1);
  }
}

/** Crude hull-vs-hull: keep ships from sailing through each other. */
function separateShips(game: Game): void {
  for (let i = 0; i < game.ships.length; i++) {
    for (let j = i + 1; j < game.ships.length; j++) {
      const a = game.ships[i];
      const b = game.ships[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = (a.cls.length + b.cls.length) * 0.275;
      if (d >= min) continue;
      const nx = dx / d;
      const ny = dy / d;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
      const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
      if (closing > 0) {
        a.vx -= nx * closing * 0.5;
        a.vy -= ny * closing * 0.5;
        b.vx += nx * closing * 0.5;
        b.vy += ny * closing * 0.5;
      }
    }
  }
}

export function stepGame(game: Game, input: PlayerInput, dt: number): void {
  const wind = windAt(game.time);

  for (const s of game.ships) {
    let turn = 0;
    if (s.sinking > 0) {
      s.sinking += dt;
      s.sailNotch = 0;
      s.sail = approach(s.sail, 0, dt);
      const k = Math.max(0, 1 - 1.5 * dt);
      s.vx *= k;
      s.vy *= k;
    } else if (s === game.player) {
      if (game.character.atHelm) {
        turn = input.turn;
      } else if (game.character.aboard) {
        // Walking the deck: the wheel centres and she holds her course under the sail already set.
      } else {
        // Nobody aboard: sails come in and the ship rides at anchor.
        s.sailNotch = 0;
        const k = Math.max(0, 1 - 1.5 * dt);
        s.vx *= k;
        s.vy *= k;
      }
    } else {
      const ai = game.ai.get(s.id);
      if (ai) turn = aiTurn(s, ai, game.player, game.rng, dt);
    }
    stepShip(s, { turn }, wind, dt);
    collideShip(s, dt);
    stepBatteries(game, s, dt);
  }
  separateShips(game);
  stepCharacter(game.character, { moveX: input.moveX ?? 0, moveY: input.moveY ?? 0 }, game.player, game.ships, dt);
  stepBalls(game, dt);

  for (let i = game.ships.length - 1; i >= 0; i--) {
    const s = game.ships[i];
    if (s.sinking > SINK_TIME && s !== game.player) {
      game.ships.splice(i, 1);
      game.ai.delete(s.id);
    }
  }
  if (game.ships.length - 1 < game.maxEnemies) {
    game.respawn += dt;
    if (game.respawn >= RESPAWN_DELAY) {
      game.respawn = 0;
      spawnEnemy(game);
    }
  }

  game.time += dt;
}
