import { addItem } from './items.ts';
import type { ItemId } from './items.ts';
import { STARTING_GRENADES, stepThrowers } from './grenades.ts';
import { makeRng } from './math.ts';
import { homeSpawns, respawnCreatures, separateCreatures, spawnCreature, stepCreatures } from './components/creature.ts';
import type { CreatureSpawn } from './components/creature.ts';
import { stepHealth } from './components/health.ts';
import { stepFighters } from './fighting.ts';
import { availableAction, canBoard, createCharacter, goOverboard, interact as characterInteract, stepCharacter } from './character.ts';
import type { Action, Character } from './character.ts';
import { applyCommands } from './commands.ts';
import { stepBullets } from './components/bullet.ts';
import { stepBursts } from './components/burst.ts';
import { stepCannonballs } from './components/cannonball.ts';
import { stepDrift } from './components/drift.ts';
import { stepStacks } from './components/stack.ts';
import { remove, sweep } from './entities.ts';
import type { Entity } from './entities.ts';
import { def } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { createHomeBuilding, stepBuildings } from './components/building.ts';
import { harborsOf } from './components/pier.ts';
import { stepGuns, makeReady } from './components/guns.ts';
import { face } from './components/heading.ts';
import { mend } from './components/health.ts';
import { collideShip, createShip, raise, separateShips, ships, sink, SINK_TIME } from './components/hull.ts';
import type { Ship } from './components/hull.ts';
import { berthPose, berthTaken, castOff, dockCheck, moor, stepMooring } from './components/mooring.ts';
import type { DockRefusal } from './components/mooring.ts';
import { drive, slow } from './components/motion.ts';
import { ENEMY_KINDS, patrolTurn, respawnEnemies, spawnEnemy } from './components/patrol.ts';
import { place } from './components/pos.ts';
import { lower, orderSail, sail, stow } from './components/sails.ts';
import { getHarbor, HOME } from './islands.ts';
import type { Harbor } from './islands.ts';

/** Controls are whatever a client says they are, so they are held to what a hand can do. */
const clampUnit = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Things that happened this step, for the renderer (and later, the network) to react to. */
type Happening =
  | { type: 'fire'; x: number; y: number; dir: number }
  | { type: 'splash'; x: number; y: number }
  | { type: 'hit'; x: number; y: number }
  | { type: 'thud'; x: number; y: number }
  | { type: 'sunk'; x: number; y: number }
  | { type: 'swing'; x: number; y: number; dir: number; armed: boolean }
  | { type: 'shoot'; x: number; y: number; dir: number; item: ItemId }
  | { type: 'shot-spent'; x: number; y: number }
  /** A grenade leaves a hand, and one goes off. One that lands in the sea is a `splash`. */
  | { type: 'throw'; x: number; y: number }
  | { type: 'explode'; x: number; y: number }
  | { type: 'creature-hit'; x: number; y: number }
  | { type: 'creature-die'; x: number; y: number }
  | { type: 'player-hit'; x: number; y: number }
  | { type: 'player-die'; x: number; y: number; player: number }
  | { type: 'docked'; harbor: string }
  | { type: 'cast-off'; harbor: string }
  | { type: 'dock-refused'; harbor: string; reason: DockRefusal }
  | { type: 'supplied'; item: ItemId; x: number; y: number }
  | { type: 'built'; name: string; x: number; y: number }
  | { type: 'demolished'; name: string; x: number; y: number }
  | { type: 'pickup'; item: ItemId; qty: number; into: 'hold' | 'pack' }
  | { type: 'no-room'; item: ItemId; into: 'hold' | 'pack' };

/** `to` names the one player an event concerns; without it, everyone in sight hears of it. */
export type GameEvent = Happening & { to?: number };

/** Someone playing: their ship, their body, and what they are currently asking for. */
export interface Player {
  id: number;
  name: string;
  /**
   * The ship they are aboard, or the one they were last aboard. They may own
   * others (see `fleet`); those lie wherever they were left.
   */
  ship: Ship;
  character: Character;
  input: PlayerInput;
  kills: number;
}

/**
 * The world: everything in it that a client may be shown. A client holds one of these,
 * rebuilt from each snapshot, and only reads it. It has no viewpoint: who is looking is
 * kept by whoever is looking.
 */
export interface World {
  time: number;
  /** Everyone in the world. The rules treat them all alike. */
  players: Player[];
  /** Everything in the world but the players, of whatever kind (see entities.ts): what sails, what is built or planned, what lives wild, what flies and what lies loose. */
  entities: Entity[];
  /** The harbours standing: the home harbour first, then each built one. Worked out again whenever one is built or taken down. */
  harbors: Harbor[];
}

/** The world, and what only the server needs to step it. */
export interface Game extends World {
  events: GameEvent[];
  /** Commands that have arrived since the last step, in the order they came. The next step carries them out first. */
  pending: { who: Player; command: unknown }[];
  rng: () => number;
  respawn: number;
  /** How many enemies the world keeps afloat at once. */
  maxEnemies: number;
  nextId: number;
  /** Seconds until the next piece of construction work. */
  workTimer: number;
  /** Where creatures live, and how long until each empty one is filled again. */
  creatureSpawns: CreatureSpawn[];
}

export interface PlayerInput {
  /** Rudder order while at the helm. */
  turn: number;
  /** Walk / swim direction while off the ship (world axes: x east, y south). */
  moveX?: number;
  moveY?: number;
  /** Swing at whatever is in front of you (on foot only). */
  attack?: boolean;
  /** World angle to swing toward. Without it, a swing faces the nearest creature in range. */
  aim?: number;
}

/** A world with nobody in it yet. Players arrive through `addPlayer`. */
export function createWorld(seed = 1): Game {
  const game: Game = {
    time: 0,
    players: [],
    events: [],
    pending: [],
    rng: makeRng(seed),
    respawn: 0,
    maxEnemies: ENEMY_KINDS.length,
    nextId: 1,
    entities: [],
    harbors: harborsOf([]),
    workTimer: 0,
    creatureSpawns: homeSpawns(),
  };
  createHomeBuilding(game);
  for (let i = 0; i < game.creatureSpawns.length; i++) spawnCreature(game, i);
  // Start with one of each so every class is on show.
  for (const kind of ENEMY_KINDS) spawnEnemy(game, kind);
  return game;
}

/** The interact key: leave or take the helm, jump overboard, or climb aboard. */
/** What holding F would do right now. */
export type HoldAction = 'dock' | 'cast-off' | 'overboard' | 'refused';

export function holdAction(world: World, who: Player): HoldAction | null {
  const c = who.character;
  if (!c.aboard) return null;
  if (!c.atHelm) return 'overboard';
  if (who.ship.mooring) return 'cast-off';
  const check = dockCheck(world, who.ship);
  if (!check) return 'overboard';
  return check.refusal ? 'refused' : 'dock';
}

/** Carry out the hold-F action: dock, cast off, or jump overboard. */
export function holdInteract(game: Game, who: Player): HoldAction | null {
  const action = holdAction(game, who);
  const ship = who.ship;
  if (action === 'overboard') goOverboard(who.character, ship, game.harbors);
  else if (action === 'cast-off') {
    const harbor = getHarbor(game.harbors, ship.mooring!.harbor);
    castOff(ship);
    game.events.push({ type: 'cast-off', harbor: harbor?.name ?? 'harbour', to: who.id });
  } else if (action === 'dock' || action === 'refused') {
    const check = dockCheck(game, ship)!;
    if (check.refusal) game.events.push({ type: 'dock-refused', harbor: check.harbor.name, reason: check.refusal, to: who.id });
    else {
      moor(ship, check.harbor, check.berth);
      game.events.push({ type: 'docked', harbor: check.harbor.name, to: who.id });
    }
  }
  return action;
}

/** Every ship a player owns, oldest first. */
export function fleet(world: World, who: Player): Ship[] {
  return ships(world).filter((s) => s.owner === who.id);
}

/** The player with this id, if they are in the world. */
export function playerById(world: World, id: number): Player | undefined {
  return world.players.find((p) => p.id === id);
}

/** Whose ship this is, if anyone's. */
export function ownerOf(world: World, ship: Ship): Player | null {
  if (ship.owner === undefined) return null;
  return world.players.find((p) => p.id === ship.owner) ?? null;
}

/** Is anyone aboard her? An owned ship with nobody aboard lies where she was left. */
export function crewed(world: World, ship: Ship): boolean {
  const owner = ownerOf(world, ship);
  return !!owner && owner.ship === ship && owner.character.aboard;
}

/** The ship of theirs a player in the water or ashore could climb aboard right now: the nearest in reach. */
export function boardable(world: World, who: Player): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const s of ships(world)) {
    if (s.owner !== who.id || !canBoard(who.character, s)) continue;
    const d = Math.hypot(s.pos.x - who.character.x, s.pos.y - who.character.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** What pressing the interact key would do right now. */
export function action(world: World, who: Player): Action | null {
  const c = who.character;
  if (c.aboard) return availableAction(c, who.ship);
  return boardable(world, who) ? 'board' : null;
}

/** Climb aboard one of their ships. She becomes the ship they sail. */
export function board(who: Player, ship: Ship, harbors: Harbor[]): boolean {
  if (ship.owner !== who.id || !canBoard(who.character, ship)) return false;
  who.ship = ship;
  characterInteract(who.character, ship, harbors);
  return true;
}

export function interact(game: Game, who: Player): Action | null {
  if (who.character.aboard) return characterInteract(who.character, who.ship, game.harbors);
  const ship = boardable(game, who);
  return ship && board(who, ship, game.harbors) ? 'board' : null;
}

/** Somewhere at home for a ship to lie: a free berth she fits, or failing that at anchor off the pier. */
function bringHome(game: Game, ship: Ship): void {
  drive(ship.motion, 0, 0);
  stow(ship.sails);
  raise(ship.hull);
  castOff(ship);
  const h = HOME.harbor;
  for (let i = 0; i < h.berths.length; i++) {
    if (def(ship, 'hull').length > h.berths[i].maxLength || berthTaken(game, h, i)) continue;
    const pose = berthPose(h.berths[i], def(ship, 'hull'));
    place(ship.pos, pose.x, pose.y);
    face(ship, pose.heading);
    moor(ship, h, i, true);
    return;
  }
  // No berth: anchor in the first clear spot in rows beyond the pier head.
  const out = HOME.spawn.facing;
  const others = ships(game).filter((o) => o !== ship);
  face(ship, out);
  for (let k = 0; k < 60; k++) {
    const along = 70 + Math.floor(k / 5) * 60;
    const across = ((k % 5) - 2) * 50;
    const x = HOME.pier.x1 + Math.cos(out) * along - Math.sin(out) * across;
    const y = HOME.pier.y1 + Math.sin(out) * along + Math.cos(out) * across;
    place(ship.pos, x, y);
    if (others.every((o) => Math.hypot(o.pos.x - x, o.pos.y - y) > 45)) return;
  }
}

function putAshore(c: Character): void {
  c.aboard = false;
  c.atHelm = false;
  c.swimming = false;
  c.x = HOME.spawn.x;
  c.y = HOME.spawn.y;
  c.vx = 0;
  c.vy = 0;
  c.facing = HOME.spawn.facing;
}

/** Someone joins the world: a ship at home, and them standing on the beach beside it. */
export function addPlayer(game: Game, name: string, kind: KindId = 'brig'): Player {
  const id = game.nextId++;
  const ship = createShip(game, kind, 0, 0, id);
  bringHome(game, ship);
  // Enough to try building: a few chests, a storehouse or a small harbour.
  addItem(ship.storage, 'timber', 24);
  addItem(ship.storage, 'iron', 8);
  const character = createCharacter(ship);
  addItem(character.pack, 'grenade', STARTING_GRENADES);
  putAshore(character);
  const player: Player = { id, name, ship, character, input: { turn: 0 }, kills: 0 };
  game.players.push(player);
  return player;
}

/** Another ship for someone who already has one. She arrives at home, empty, with nobody aboard. */
export function addShip(game: Game, who: Player, kind: KindId = 'brig'): Ship {
  const ship = createShip(game, kind, 0, 0, who.id);
  bringHome(game, ship);
  return ship;
}

/** Someone leaves, and their ships go with them. */
export function removePlayer(game: Game, who: Player): void {
  game.players = game.players.filter((p) => p !== who);
  for (const s of fleet(game, who)) remove(s);
}

/** A player's sunk ship comes back at home, empty. If they went down with her, they wash up on the beach. */
function refloat(game: Game, who: Player, s: Ship): void {
  const wasAboard = who.ship === s && who.character.aboard;
  mend(s.health, def(s, 'health'));
  makeReady(s.guns);
  bringHome(game, s);
  if (wasAboard) putAshore(who.character);
}

/**
 * Every ship is steered by whoever has her (her owner at the wheel, the patrol, or nobody),
 * then sails, runs into land, and fires any guns that are due. A sinking ship only slows and settles.
 */
function stepShips(game: Game, dt: number): void {
  for (const s of ships(game)) {
    let turn = 0;
    const owner = ownerOf(game, s);
    const manned = crewed(game, s);
    if (s.hull.sinking > 0) {
      sink(s, dt);
      orderSail(s.sails, 0);
      lower(s.sails, dt);
    } else if (s.owner !== undefined) {
      if (manned && owner!.character.atHelm) {
        turn = clampUnit(owner!.input.turn);
      } else if (manned) {
        // Walking the deck: the wheel centres and she holds her course under the sail already set.
      } else {
        // Nobody aboard: sails come in and the ship rides at anchor.
        orderSail(s.sails, 0);
        slow(s.motion, Math.max(0, 1 - 1.5 * dt));
      }
    } else if (s.patrol) {
      turn = patrolTurn(game, s, s.patrol, dt);
    }
    if (s.mooring && s.hull.sinking === 0) {
      // Tied up in harbour: held in the berth, going nowhere.
      stepMooring(s, game.harbors, dt);
      stepGuns(game, s, dt);
      continue;
    }
    sail(s, turn, dt);
    collideShip(s, game.harbors, dt);
    stepGuns(game, s, dt);
  }
}

/** Everyone walks, swims or stands at the wheel, as their controls say. */
function stepCharacters(game: Game, dt: number): void {
  const hulls = ships(game);
  for (const p of game.players) {
    // A direction, not a speed: anything longer than a full push is cut back to one, keeping its heading.
    let moveX = Number.isFinite(p.input.moveX) ? p.input.moveX! : 0;
    let moveY = Number.isFinite(p.input.moveY) ? p.input.moveY! : 0;
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }
    stepCharacter(p.character, { moveX, moveY }, p.ship, hulls, game.harbors, dt);
  }
}

/** Ships that have finished sinking leave the world. A player's comes back at home; an enemy is gone. */
function removeSunk(game: Game): void {
  for (const s of ships(game)) {
    if (s.hull.sinking <= SINK_TIME) continue;
    const owner = ownerOf(game, s);
    if (owner) refloat(game, owner, s);
    else remove(s);
  }
}

/**
 * One step of the whole world: everything that happens in it, in the order it happens.
 * Each player's controls are whatever was last put in their `input`.
 */
export function stepGame(game: Game, dt: number): void {
  applyCommands(game);
  stepShips(game, dt);
  separateShips(game);
  stepCharacters(game, dt);
  stepFighters(game, dt);
  stepBullets(game, dt);
  stepHealth(game, dt);
  stepCreatures(game, dt);
  separateCreatures(game);
  respawnCreatures(game, dt);
  stepBuildings(game, dt);
  stepCannonballs(game, dt);
  stepThrowers(game, dt);
  stepBursts(game, dt);
  stepDrift(game, dt);
  stepStacks(game, dt);
  removeSunk(game);
  respawnEnemies(game, dt);
  sweep(game);

  game.time += dt;
}
