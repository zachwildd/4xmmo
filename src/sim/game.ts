import { aiTurn } from './ai.ts';
import type { AiState } from './ai.ts';
import { addItem, BULK_ITEMS, storageStacks } from './items.ts';
import type { ItemId, Storage } from './items.ts';
import { STARTING_GRENADES, stepGrenades, stepThrowers } from './grenades.ts';
import type { Grenade } from './grenades.ts';
import { approach, makeRng, TAU } from './math.ts';
import { homeSpawns, respawnMonsters, separateMonsters, spawnMonster, stepFighters, stepMonsters, stepShots } from './monsters.ts';
import type { Monster, MonsterSpawn, Shot } from './monsters.ts';
import { availableAction, canBoard, createCharacter, goOverboard, interact as characterInteract, stepCharacter } from './character.ts';
import type { Action, Character } from './character.ts';
import { BRIG, ENEMY_CLASSES } from './classes.ts';
import type { ShipClass } from './classes.ts';
import { createShip, SAIL_NOTCHES, stepShip } from './ship.ts';
import type { Ship } from './ship.ts';
import { homeStructure, stepStructures, syncWorld } from './structures.ts';
import type { Structure } from './structures.ts';
import { berthPose, berthTaken, castOff, dockCheck, moor, stepMooring } from './harbor.ts';
import type { DockRefusal } from './harbor.ts';
import { collideShip, getHarbor, HOME, nearIsland } from './world.ts';

// --- Gunnery tuning -----------------------------------------------------------
const MUZZLE_SPEED = 120;
const FLIGHT_TIME = 1.9;
export const GUN_RANGE = MUZZLE_SPEED * FLIGHT_TIME;
/** Half-angle of the random scatter per shot. */
export const GUN_SPREAD = 0.035;
const BALL_DAMAGE = 8;
export const SINK_TIME = 5;
const RESPAWN_DELAY = 4;

/** Controls are whatever a client says they are, so they are held to what a hand can do. */
const clampUnit = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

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
  | { type: 'monster-hit'; x: number; y: number }
  | { type: 'monster-die'; x: number; y: number }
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

/** Items floating in the sea (or lying on the ground), waiting to be picked up. */
export interface Drop {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  item: ItemId;
  qty: number;
  age: number;
  /** Game time we last told the player this wouldn't fit, so we don't nag every step. */
  refusedAt: number;
}

/** How long a drop floats before it sinks for good. */
export const DROP_LIFE = 300;
/** Most units in one floating bundle; bigger stacks spill as several. */
const DROP_STACK = 6;
/** A fresh drop can't be collected until it has had a moment to scatter. */
const DROP_SETTLE = 0.8;
const CHARACTER_REACH = 1.6;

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

export interface Game {
  time: number;
  /** Everyone in the world. The rules treat them all alike. */
  players: Player[];
  /**
   * The viewpoint: on a client, you. `player` and `character` are this player's
   * ship and body. On the server it is nobody (not in `players`), and nothing
   * in the rules may depend on it.
   */
  local: Player;
  player: Ship;
  /** All ships, player included. */
  ships: Ship[];
  balls: Ball[];
  /** What ranged weapons have loosed and is still in flight. */
  shots: Shot[];
  /** Grenades in the air. */
  grenades: Grenade[];
  events: GameEvent[];
  ai: Map<number, AiState>;
  rng: () => number;
  respawn: number;
  /** How many enemies the world keeps afloat at once. */
  maxEnemies: number;
  kills: number;
  nextId: number;
  drops: Drop[];
  monsters: Monster[];
  /** Everything built or planned: structures and their ghosts, oldest first. */
  structures: Structure[];
  /** Seconds until the next piece of construction work. */
  workTimer: number;
  monsterSpawns: MonsterSpawn[];
  /** The player's body: at the helm of `player`, or walking / swimming in the world. */
  character: Character;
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

/**
 * `start` is where the player begins: 'home' puts them on the beach of the home
 * island with their ship berthed at the pier; a point puts them at the helm of
 * their ship at that spot, under sail (used by tests and debugging).
 */
export function createGame(seed = 1, start: 'home' | { x: number; y: number } = 'home', cls: ShipClass = BRIG): Game {
  const atHome = start === 'home';
  const berth = atHome ? berthPose(HOME.harbor.berths[0], cls) : start;
  const player = createShip(berth.x, berth.y, 0, cls);
  player.owner = 0;
  if (atHome) {
    // The ship starts tied up in the home harbour (if it fits the berth).
    player.heading = HOME.harbor.berths[0].heading;
    player.sailNotch = 0;
    if (cls.length <= HOME.harbor.berths[0].maxLength) moor(player, HOME.harbor, 0, true);
  }
  const character = createCharacter(player);
  addItem(character.pack, 'grenade', STARTING_GRENADES);
  const local: Player = { id: 0, name: 'You', ship: player, character, input: { turn: 0 }, kills: 0 };
  const game: Game = {
    time: 0,
    players: [local],
    local,
    player,
    ships: [player],
    balls: [],
    shots: [],
    grenades: [],
    events: [],
    ai: new Map(),
    rng: makeRng(seed),
    respawn: 0,
    maxEnemies: ENEMY_CLASSES.length,
    kills: 0,
    nextId: 1,
    drops: [],
    monsters: [],
    structures: [homeStructure()],
    workTimer: 0,
    monsterSpawns: homeSpawns(),
    character,
  };
  syncWorld(game);
  // Enough in the hold to try building: a few chests and a small harbour.
  if (atHome) {
    addItem(player.hold, 'timber', 24);
    addItem(player.hold, 'iron', 8);
  }
  for (let i = 0; i < game.monsterSpawns.length; i++) spawnMonster(game, i);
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

/** Give an AI ship a plausible cargo: a few kinds of bulk goods, and now and then a weapon. */
function loadCargo(game: Game, s: Ship): void {
  const [min, max] = s.cls.cargoCrates;
  let crates = Math.round(min + game.rng() * (max - min));
  const kinds = 2 + Math.floor(game.rng() * 2);
  for (let k = kinds; k > 0 && crates > 0; k--) {
    const item = BULK_ITEMS[Math.floor(game.rng() * BULK_ITEMS.length)];
    const n = k === 1 ? crates : Math.max(1, Math.round((crates / k) * (0.6 + game.rng() * 0.8)));
    crates -= addItem(s.hold, item, Math.min(n, crates));
  }
  if (game.rng() < 0.5) addItem(s.hold, 'cutlass', 1);
  if (game.rng() < 0.25) addItem(s.hold, 'mace', 1);
  if (game.rng() < 0.25) addItem(s.hold, 'pistol', 1);
  const rarer = game.rng();
  if (rarer < 0.5) addItem(s.hold, rarer < 0.15 ? 'musket' : rarer < 0.3 ? 'blunderbuss' : 'bow', 1);
}

/** Put items into the world at a point, scattering outward. */
export function dropItems(game: Game, x: number, y: number, item: ItemId, qty: number, scatter = 6): void {
  while (qty > 0) {
    const n = Math.min(qty, DROP_STACK);
    qty -= n;
    const a = game.rng() * TAU;
    const r = game.rng() * scatter;
    const v = scatter > 0 ? 1 + game.rng() * 3 : 0;
    game.drops.push({
      id: game.nextId++,
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      item,
      qty: n,
      age: 0,
      refusedAt: -99,
    });
  }
}

/** Everything in a container goes into the world. Called when its owner dies. */
function spill(game: Game, from: Storage, x: number, y: number, scatter: number): void {
  for (const { id, qty } of storageStacks(from)) dropItems(game, x, y, id, qty, scatter);
  from.items = {};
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
  // Near someone, so there is always something to chase; off the home island if nobody is about.
  const ps = game.players;
  const p = ps.length ? ps[ps.length > 1 ? Math.floor(game.rng() * ps.length) : 0].ship : { x: HOME.pier.x1, y: HOME.pier.y1 + 200 };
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
  loadCargo(game, s);
  game.ships.push(s);
  game.ai.set(s.id, { course: s.heading, timer: 0 });
}

/** The interact key: leave or take the helm, jump overboard, or climb aboard. */
/** What holding F would do right now. */
export type HoldAction = 'dock' | 'cast-off' | 'overboard' | 'refused';

export function holdAction(game: Game, who: Player = game.local): HoldAction | null {
  const c = who.character;
  if (!c.aboard) return null;
  if (!c.atHelm) return 'overboard';
  if (who.ship.mooring) return 'cast-off';
  const check = dockCheck(game.ships, who.ship);
  if (!check) return 'overboard';
  return check.refusal ? 'refused' : 'dock';
}

/** Carry out the hold-F action: dock, cast off, or jump overboard. */
export function holdInteract(game: Game, who: Player = game.local): HoldAction | null {
  const action = holdAction(game, who);
  const ship = who.ship;
  if (action === 'overboard') goOverboard(who.character, ship);
  else if (action === 'cast-off') {
    const harbor = getHarbor(ship.mooring!.harbor);
    castOff(ship);
    game.events.push({ type: 'cast-off', harbor: harbor?.name ?? 'harbour', to: who.id });
  } else if (action === 'dock' || action === 'refused') {
    const check = dockCheck(game.ships, ship)!;
    if (check.refusal) game.events.push({ type: 'dock-refused', harbor: check.harbor.name, reason: check.refusal, to: who.id });
    else {
      moor(ship, check.harbor, check.berth);
      game.events.push({ type: 'docked', harbor: check.harbor.name, to: who.id });
    }
  }
  return action;
}

/** Every ship a player owns, oldest first. */
export function fleet(game: Game, who: Player): Ship[] {
  return game.ships.filter((s) => s.owner === who.id);
}

/** Whose ship this is, if anyone's. */
export function ownerOf(game: Game, ship: Ship): Player | null {
  if (ship.owner === null) return null;
  return game.players.find((p) => p.id === ship.owner) ?? null;
}

/** Is anyone aboard her? An owned ship with nobody aboard lies where she was left. */
export function crewed(game: Game, ship: Ship): boolean {
  const owner = ownerOf(game, ship);
  return !!owner && owner.ship === ship && owner.character.aboard;
}

/** The ship of theirs a player in the water or ashore could climb aboard right now: the nearest in reach. */
export function boardable(game: Game, who: Player = game.local): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const s of game.ships) {
    if (s.owner !== who.id || !canBoard(who.character, s)) continue;
    const d = Math.hypot(s.x - who.character.x, s.y - who.character.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** What pressing the interact key would do right now. */
export function action(game: Game, who: Player = game.local): Action | null {
  const c = who.character;
  if (c.aboard) return availableAction(c, who.ship);
  return boardable(game, who) ? 'board' : null;
}

/** Climb aboard one of their ships. She becomes the ship they sail. */
export function board(game: Game, who: Player, ship: Ship): boolean {
  if (ship.owner !== who.id || !canBoard(who.character, ship)) return false;
  who.ship = ship;
  if (who === game.local) game.player = ship;
  characterInteract(who.character, ship);
  return true;
}

export function interact(game: Game, who: Player = game.local): Action | null {
  if (who.character.aboard) return characterInteract(who.character, who.ship);
  const ship = boardable(game, who);
  return ship && board(game, who, ship) ? 'board' : null;
}

/** Somewhere at home for a ship to lie: a free berth she fits, or failing that at anchor off the pier. */
function bringHome(game: Game, ship: Ship): void {
  ship.vx = ship.vy = ship.angVel = 0;
  ship.rudder = 0;
  ship.sail = 0;
  ship.sailNotch = 0;
  ship.aground = false;
  ship.mooring = null;
  const h = HOME.harbor;
  for (let i = 0; i < h.berths.length; i++) {
    if (ship.cls.length > h.berths[i].maxLength || berthTaken(game.ships, h, i)) continue;
    moor(ship, h, i, true);
    const pose = berthPose(h.berths[i], ship.cls);
    ship.x = pose.x;
    ship.y = pose.y;
    ship.heading = pose.heading;
    return;
  }
  // No berth: anchor in the first clear spot in rows beyond the pier head.
  const out = HOME.spawn.facing;
  for (let k = 0; k < 60; k++) {
    const along = 70 + Math.floor(k / 5) * 60;
    const across = ((k % 5) - 2) * 50;
    const x = HOME.pier.x1 + Math.cos(out) * along - Math.sin(out) * across;
    const y = HOME.pier.y1 + Math.sin(out) * along + Math.cos(out) * across;
    ship.x = x;
    ship.y = y;
    ship.heading = out;
    if (game.ships.every((o) => o === ship || Math.hypot(o.x - x, o.y - y) > 45)) return;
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
export function addPlayer(game: Game, name: string, cls: ShipClass = BRIG): Player {
  const id = game.nextId++;
  const ship = createShip(0, 0, game.nextId++, cls);
  ship.owner = id;
  bringHome(game, ship);
  // Enough to try building: a few chests, a storehouse or a small harbour.
  addItem(ship.hold, 'timber', 24);
  addItem(ship.hold, 'iron', 8);
  game.ships.push(ship);
  const character = createCharacter(ship);
  addItem(character.pack, 'grenade', STARTING_GRENADES);
  putAshore(character);
  const player: Player = { id, name, ship, character, input: { turn: 0 }, kills: 0 };
  game.players.push(player);
  return player;
}

/** Another ship for someone who already has one. She arrives at home, empty, with nobody aboard. */
export function addShip(game: Game, who: Player, cls: ShipClass = BRIG): Ship {
  const ship = createShip(0, 0, game.nextId++, cls);
  ship.owner = who.id;
  bringHome(game, ship);
  game.ships.push(ship);
  return ship;
}

/** Someone leaves, and their ships go with them. */
export function removePlayer(game: Game, who: Player): void {
  game.players = game.players.filter((p) => p !== who);
  game.ships = game.ships.filter((s) => s.owner !== who.id);
}

/** A world with nobody in it yet, for a server. Players arrive through `addPlayer`. */
export function createWorld(seed = 1): Game {
  const game = createGame(seed);
  removePlayer(game, game.local);
  return game;
}

/** A player's sunk ship comes back at home, empty. If they went down with her, they wash up on the beach. */
function refloat(game: Game, who: Player, s: Ship): void {
  const wasAboard = who.ship === s && who.character.aboard;
  s.hp = s.maxHp;
  s.sinking = 0;
  for (const b of s.batteries) {
    b.reload = 0;
    b.next = -1;
  }
  bringHome(game, s);
  if (wasAboard) putAshore(who.character);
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

/** Is a point within a ship's hull, taken as an ellipse `grow` metres bigger all round than she is? */
export function pointInHull(s: Ship, x: number, y: number, grow = 0.5): boolean {
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const dx = x - s.x;
  const dy = y - s.y;
  const lx = (dx * fx + dy * fy) / (s.cls.length / 2 + grow);
  const ly = (-dx * fy + dy * fx) / (s.cls.beam / 2 + grow);
  return lx * lx + ly * ly < 1;
}

/**
 * A ship takes damage. If that is the end of her she starts to sink and her cargo spills
 * into the sea, and `by`, the player whose doing it was, if anyone's, is credited with her.
 */
export function damageShip(game: Game, s: Ship, damage: number, by: Player | null): void {
  s.hp -= damage;
  if (s.hp > 0) return;
  s.hp = 0;
  s.sinking = 1e-6;
  game.events.push({ type: 'sunk', x: s.x, y: s.y });
  spill(game, s.hold, s.x, s.y, s.cls.length * 0.35);
  if (by) by.kills++;
  if (by === game.local) game.kills++;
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
      game.events.push({ type: 'hit', x: b.x, y: b.y });
      const from = game.ships.find((o) => o.id === b.owner);
      damageShip(game, s, BALL_DAMAGE, from ? ownerOf(game, from) : null);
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

/**
 * Floating items drift to a stop, and are collected by whoever passes over them:
 * a ship with the player aboard takes them into its hold; a player on their own
 * takes them into their pack. Whatever doesn't fit stays in the water.
 */
function stepDrops(game: Game, dt: number): void {
  const drag = Math.max(0, 1 - 0.8 * dt);
  for (let i = game.drops.length - 1; i >= 0; i--) {
    const d = game.drops[i];
    d.age += dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= drag;
    d.vy *= drag;
    if (d.age > DROP_LIFE) {
      game.drops.splice(i, 1);
      continue;
    }
    if (d.age < DROP_SETTLE) continue;

    // Whoever is over it takes what they can; the rest stays for the next.
    for (const p of game.players) {
      const c = p.character;
      const ship = p.ship;
      let into: 'hold' | 'pack' | null = null;
      if (c.aboard) {
        if (ship.sinking === 0 && pointInHull(ship, d.x, d.y, 1.5)) into = 'hold';
      } else if (Math.hypot(c.x - d.x, c.y - d.y) < CHARACTER_REACH) {
        into = 'pack';
      }
      if (!into) continue;

      const took = addItem(into === 'hold' ? ship.hold : c.pack, d.item, d.qty);
      if (took > 0) {
        d.qty -= took;
        game.events.push({ type: 'pickup', item: d.item, qty: took, into, to: p.id });
      }
      if (d.qty <= 0) break;
      if (game.time - d.refusedAt > 4) {
        d.refusedAt = game.time;
        game.events.push({ type: 'no-room', item: d.item, into, to: p.id });
      }
    }
    if (d.qty <= 0) game.drops.splice(i, 1);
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

function nearestPlayerShip(game: Game, s: Ship): Ship | null {
  let best: Ship | null = null;
  let bestD = Infinity;
  for (const o of game.ships) {
    if (o.owner === null) continue;
    const d = Math.hypot(o.x - s.x, o.y - s.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

/**
 * Every ship is steered by whoever has her (her owner at the wheel, the patrol, or nobody),
 * then sails, runs into land, and fires any guns that are due. A sinking ship only slows and settles.
 */
function stepShips(game: Game, dt: number): void {
  for (const s of game.ships) {
    let turn = 0;
    const owner = ownerOf(game, s);
    const manned = crewed(game, s);
    if (s.sinking > 0) {
      s.sinking += dt;
      s.sailNotch = 0;
      s.sail = approach(s.sail, 0, dt);
      const k = Math.max(0, 1 - 1.5 * dt);
      s.vx *= k;
      s.vy *= k;
    } else if (s.owner !== null) {
      if (manned && owner!.character.atHelm) {
        turn = clampUnit(owner!.input.turn);
      } else if (manned) {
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
      const near = nearestPlayerShip(game, s);
      if (ai && near) turn = aiTurn(s, ai, near, game.rng, dt);
    }
    if (s.mooring && s.sinking === 0) {
      // Tied up in harbour: held in the berth, going nowhere.
      stepMooring(s, dt);
      stepBatteries(game, s, dt);
      continue;
    }
    stepShip(s, { turn }, dt);
    collideShip(s, dt);
    stepBatteries(game, s, dt);
  }
}

/** Everyone walks, swims or stands at the wheel, as their controls say. */
function stepCharacters(game: Game, dt: number): void {
  for (const p of game.players) {
    // A direction, not a speed: anything longer than a full push is cut back to one, keeping its heading.
    let moveX = Number.isFinite(p.input.moveX) ? p.input.moveX! : 0;
    let moveY = Number.isFinite(p.input.moveY) ? p.input.moveY! : 0;
    const len = Math.hypot(moveX, moveY);
    if (len > 1) {
      moveX /= len;
      moveY /= len;
    }
    stepCharacter(p.character, { moveX, moveY }, p.ship, game.ships, dt);
  }
}

/** Ships that have finished sinking leave the world. A player's comes back at home; an enemy is gone. */
function removeSunk(game: Game): void {
  for (let i = game.ships.length - 1; i >= 0; i--) {
    const s = game.ships[i];
    if (s.sinking <= SINK_TIME) continue;
    const owner = ownerOf(game, s);
    if (owner) refloat(game, owner, s);
    else {
      game.ships.splice(i, 1);
      game.ai.delete(s.id);
    }
  }
}

/** While there are fewer enemies afloat than the world keeps, another arrives every few seconds. */
function respawnEnemies(game: Game, dt: number): void {
  if (game.ships.filter((s) => s.owner === null).length >= game.maxEnemies) return;
  game.respawn += dt;
  if (game.respawn >= RESPAWN_DELAY) {
    game.respawn = 0;
    spawnEnemy(game);
  }
}

/**
 * One step of the whole world: everything that happens in it, in the order it happens.
 * `input` is the local player's controls (a single-player client); a server passes
 * null and sets each `player.input`.
 */
export function stepGame(game: Game, input: PlayerInput | null, dt: number): void {
  if (input) game.local.input = input;
  game.player = game.local.ship;

  stepShips(game, dt);
  separateShips(game);
  stepCharacters(game, dt);
  stepFighters(game, dt);
  stepShots(game, dt);
  stepMonsters(game, dt);
  separateMonsters(game);
  respawnMonsters(game, dt);
  stepStructures(game, dt);
  stepBalls(game, dt);
  stepThrowers(game, dt);
  stepGrenades(game, dt);
  stepDrops(game, dt);
  removeSunk(game);
  respawnEnemies(game, dt);

  game.time += dt;
}
