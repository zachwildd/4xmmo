import { makeRng, TAU } from './math.ts';
import { stepHealth } from './components/health.ts';
import { applyCommands } from './commands.ts';
import { stepCannonballs } from './components/cannonball.ts';
import { stepTorpedoes } from './components/torpedo.ts';
import { remove, sweep } from './entities.ts';
import type { Entity } from './entities.ts';
import { def, kindDef } from './kinds.ts';
import type { KindId } from './kinds.ts';
import { stepGuns, makeReady } from './components/guns.ts';
import { face } from './components/heading.ts';
import { mend } from './components/health.ts';
import { createShip, raise, rebuild, separateShips, ships, SINK_TIME, stepGrounding, stepSinking } from './components/hull.ts';
import { clearIntents, stepPilots } from './components/intent.ts';
import { standDown, stepOrders } from './components/orders.ts';
import type { Ship } from './components/hull.ts';
import { stepChunks } from './chunks.ts';
import { stepFootprints } from './components/footprint.ts';
import type { Obstacles } from './components/footprint.ts';
import { drive } from './components/motion.ts';
import { ENEMY_KINDS, MAX_ENEMIES, openWaterNearHome, respawnEnemies, spawnEnemy, stepPatrols } from './components/patrol.ts';
import { place } from './components/pos.ts';
import { makeWhole, stepBreakage } from './components/breakage.ts';
import type { SpotSort } from './components/breakage.ts';
import { stepSails, stow } from './components/sails.ts';
import { HOME, nearLand } from './islands.ts';
import { emptyInventory } from './inventory.ts';
import type { Inventory } from './inventory.ts';

/** What shot can come down on. */
export type Surface = 'hull' | 'structure' | 'land' | 'water';

/** Things that happened this step, for the renderer (and later, the network) to react to. */
type Happening =
  /** A gun went off: `shot` is the kind of what it fired, and `dir` the way that went. */
  | { type: 'fire'; x: number; y: number; dir: number; shot: KindId; z?: number; quiet?: true }
  /** Shot came down: `shot` is its kind, `surface` is what on, `dir` the way it was going. On a hull, `ship` is hers and `z` how high it struck; on a structure, `on` is its kind. */
  | { type: 'impact'; x: number; y: number; shot: KindId; surface: Surface; dir: number; ship?: number; on?: KindId; z?: number }
  /** Something on a ship is broken by a hit: told to whoever she belongs to. */
  | { type: 'broke'; x: number; y: number; what: SpotSort }
  /** A ship ran into land hard enough to be hurt. `speed` is how fast she drove into it, in metres a second. */
  | { type: 'collision'; x: number; y: number; ship: number; speed: number }
  | { type: 'sunk'; x: number; y: number };

/** `to` names the one player an event concerns; without it, everyone in sight hears of it. */
export type GameEvent = Happening & { to?: number };

/** Someone playing: who they are, the ship they are sailing, and what they are currently asking of her. */
export interface Player {
  id: number;
  name: string;
  /** The ship whose helm they are at, or null while they are at none and command their ships from above. Every ship of theirs in the world is found by asking for their `fleet`. */
  ship: Ship | null;
  /** The other ships they own, each as she was when they left her. They are not in the world, and nothing happens to them there. */
  laidUp: Ship[];
  /** The guns and parts they own that are not fitted to a ship. */
  inventory: Inventory;
  input: PlayerInput;
  kills: number;
  /** What they have to spend. It is earned by sinking ships and lost when their ship goes down. */
  gold: number;
  /** May they do what only someone running the game may, such as putting their ship anywhere (see `teleport`)? */
  admin: boolean;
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
  /** Everything in the world but the players, of whatever kind (see entities.ts): what sails, what grows and what flies. */
  entities: Entity[];
  /** Everything that stands in the way, arranged for finding what is near a point (see footprint.ts). The server gathers them at the start of each step; a client is not sent them. */
  obstacles?: Obstacles;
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
  /** The chunks whose trees and rocks have been put into the world (see chunks.ts). */
  chunks: Set<string>;
}

export interface PlayerInput {
  /** Where the rudder is held: -1 to port, 1 to starboard. */
  turn: number;
  /** The point in the world her turrets are to follow, if she has any. */
  aimAt?: { x: number; y: number };
  /** The point in the world their view is of. They are told of what is near it (see changes.ts). Nothing a ship does goes by it. */
  lookAt?: { x: number; y: number };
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
    maxEnemies: MAX_ENEMIES,
    nextId: 1,
    entities: [],
    chunks: new Set(),
  };
  // Start with one of each so every class is on show.
  for (const kind of ENEMY_KINDS) spawnEnemy(game, kind);
  return game;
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

/** Every ship of this player's in the world, the one they are sailing among them, oldest first. */
export function fleet(world: World, who: Player): Ship[] {
  return ships(world).filter((s) => s.owner === who.id);
}

/** Where a player is looking: where their client says, or at a ship of theirs if it has said nothing that makes sense. */
export function lookingAt(world: World, who: Player): { x: number; y: number } {
  const at = who.input.lookAt;
  if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) return at;
  return (who.ship ?? fleet(world, who)[0])?.pos ?? HOME.anchorage;
}

/** Is whoever owns this at its helm? Then it does as they steer, and takes no orders. */
export function atHelm(world: World, e: Entity): boolean {
  return e.owner !== undefined && playerById(world, e.owner)?.ship === e;
}

/**
 * A player takes the helm of a ship of theirs, leaving any other, or with null leaves the helm.
 * She forgets her orders and sails on as she was; the one they leave stops. The helm
 * of a ship that is going down can be neither taken nor left: the gold goes down with her.
 */
export function takeHelm(who: Player, ship: Ship | null): void {
  const left = who.ship;
  if (left === ship || [left, ship].some((s) => s && s.hull.sinking > 0)) return;
  if (ship && ship.owner !== who.id) return;
  if (left) standDown(left);
  who.ship = ship;
}

/** How far apart ships lie at anchor at home, in metres, and how far out from the middle of a row each place in it is, the nearest first. */
const ANCHORED_APART = 50;
const ROW = [0, 1, -1, 2, -2];

/** Bring a ship home, stopped and with her sails in, to the first clear place in the rows of ships at anchor off the beach. */
function bringHome(game: Game, ship: Ship): void {
  drive(ship.motion, 0, 0);
  stow(ship.sails);
  raise(ship.hull);
  const { out } = HOME.anchorage;
  const others = ships(game).filter((o) => o !== ship);
  face(ship, out);
  for (let k = 0; k < 60; k++) {
    const along = Math.floor(k / ROW.length) * 60;
    const across = ROW[k % ROW.length] * ANCHORED_APART;
    const x = HOME.anchorage.x + Math.cos(out) * along - Math.sin(out) * across;
    const y = HOME.anchorage.y + Math.sin(out) * along + Math.cos(out) * across;
    place(ship.pos, x, y);
    if (others.every((o) => Math.hypot(o.pos.x - x, o.pos.y - y) > 45)) return;
  }
}

/** An admin puts their ship somewhere, for looking at the world and trying things out. Only open water will do. */
export function teleport(who: Player, x: number, y: number): void {
  const { ship } = who;
  if (!who.admin || !ship || ship.hull.sinking > 0 || nearLand(x, y, def(ship, 'hull').length / 2)) return;
  place(ship.pos, x, y);
  drive(ship.motion, 0, 0);
}

/** Someone joins the world, at the helm of a ship at anchor at home. */
export function addPlayer(game: Game, name: string, kind: KindId = 'brig'): Player & { ship: Ship } {
  const id = game.nextId++;
  const ship = createShip(game, kind, 0, 0, id);
  bringHome(game, ship);
  const player = { id, name, ship, laidUp: [], inventory: emptyInventory(), input: { turn: 0 }, kills: 0, gold: 0, admin: false } satisfies Player;
  game.players.push(player);
  return player;
}

/** Another ship for a player, at anchor at home. */
export function addShip(game: Game, who: Player, kind: KindId): Ship {
  const ship = createShip(game, kind, 0, 0, who.id);
  bringHome(game, ship);
  return ship;
}

/** The ships a player who starts at sea has with them besides the one they are sailing, and how far off to either side of her each lies, in metres. */
const START_WITH: KindId[] = ['brig', 'brig'];
const START_ABREAST = 45;
/** How many NPC ships ring a player who starts at sea, and how far off the nearest and the furthest lie. */
const START_NPCS = 5;
const START_RING_MIN = 90;
const START_RING_SPREAD = 80;

/** A player who has just joined starts in open water instead of at anchor at home, with more ships of their own on either side and a ring of NPC ships close around them. */
export function startAtSea(game: Game, who: Player & { ship: Ship }): void {
  const ship = who.ship;
  const at = openWaterNearHome(game);
  place(ship.pos, at.x, at.y);
  face(ship, game.rng() * TAU - Math.PI);
  START_WITH.forEach((kind, i) => {
    const mine = addShip(game, who, kind);
    // To starboard, then to port, then further out on each side.
    const aside = (i % 2 ? -1 : 1) * (Math.floor(i / 2) + 1) * START_ABREAST;
    place(mine.pos, at.x - Math.sin(ship.heading) * aside, at.y + Math.cos(ship.heading) * aside);
    face(mine, ship.heading);
  });
  for (let i = 0; i < START_NPCS; i++) {
    // Evenly round the ship, with a little give so they do not form a perfect circle.
    const a = ((i + game.rng() * 0.5) / START_NPCS) * TAU;
    const d = START_RING_MIN + game.rng() * START_RING_SPREAD;
    const x = at.x + Math.cos(a) * d;
    const y = at.y + Math.sin(a) * d;
    // One that would lie on land is put in open water instead.
    spawnEnemy(game, undefined, nearLand(x, y, 35) ? undefined : { x, y });
  }
}

/** Someone leaves, and all their ships go with them. */
export function removePlayer(game: Game, who: Player): void {
  game.players = game.players.filter((p) => p !== who);
  for (const s of fleet(game, who)) remove(s);
}

/** Gold a player is paid for sinking a ship. */
export const BOUNTY = 100;

/** A player is paid this much gold. */
export function earn(who: Player, n: number): void {
  who.gold += n;
}

/** A player pays this much gold. Whoever calls this has checked that they have it. */
export function spend(who: Player, n: number): void {
  who.gold -= n;
}

/** A player at a helm buys a ship. She takes the place of the one they are sailing, which is laid up as she is, with everything fitted to her. */
export function buyShip(game: Game, who: Player, kind: KindId): void {
  const ship = who.ship!;
  spend(who, kindDef(kind).hull!.price!);
  const old = { ...structuredClone(ship), id: game.nextId++ };
  drive(old.motion, 0, 0);
  stow(old.sails);
  makeReady(old.guns);
  who.laidUp.push(old);
  rebuild(ship, kind);
}

/** A player's ship has gone down, and all their gold with her. */
export function loseGold(who: Player): void {
  who.gold = 0;
}

/** A player's sunk ship comes back at home, whole and at anchor. If it is the one they were sailing, they have lost their gold. */
function refloat(game: Game, who: Player, ship: Ship): void {
  mend(ship.health, def(ship, 'health'));
  makeReady(ship.guns);
  makeWhole(ship);
  bringHome(game, ship);
  if (ship === who.ship) loseGold(who);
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
  stepChunks(game);
  stepFootprints(game);

  // Decide: everything that acts is given its intent, by whoever is in charge of it.
  clearIntents(game);
  stepPilots(game);
  stepOrders(game, dt);
  stepPatrols(game, dt);

  // Act.
  stepSinking(game, dt);
  stepSails(game, dt);
  stepGrounding(game, dt);
  stepGuns(game, dt);
  separateShips(game);
  stepHealth(game, dt);
  stepBreakage(game, dt);
  stepCannonballs(game, dt);
  stepTorpedoes(game, dt);
  removeSunk(game);
  respawnEnemies(game, dt);
  sweep(game);

  game.time += dt;
}
