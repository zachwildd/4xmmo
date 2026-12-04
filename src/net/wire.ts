import { aged } from '../sim/grenades.ts';
import type { Grenade } from '../sim/grenades.ts';
import type { Character } from '../sim/character.ts';
import { ENEMY_CLASSES } from '../sim/classes.ts';
import type { ShipClass } from '../sim/classes.ts';
import type { Command } from '../sim/commands.ts';
import type { Ball, Drop, Game, GameEvent, Player } from '../sim/game.ts';
import type { Storage } from '../sim/items.ts';
import { wrapAngle } from '../sim/math.ts';
import { CRAB, MONSTER_KINDS } from '../sim/monsters.ts';
import type { Monster, MonsterKind, Shot } from '../sim/monsters.ts';
import type { Ship } from '../sim/ship.ts';
import type { Structure } from '../sim/structures.ts';

// What travels between the server and a client, and how a client turns it back
// into a game it can draw. JSON text over a WebSocket.
//
// Client -> server:  hello, then input (the held controls) and cmd (one-off actions).
// Server -> client:  welcome, then snap (the world as you may see it) several times a second.

export const PROTOCOL_VERSION = 5;
export const TICK_HZ = 60;
export const SNAPSHOT_HZ = 20;
export const MAX_PLAYERS = 20;

export interface Hello {
  t: 'hello';
  v: number;
  /** A secret the client keeps, which is the account for now. */
  token: string;
  name: string;
}

export interface InputMessage {
  t: 'input';
  seq: number;
  turn: number;
  moveX: number;
  moveY: number;
  attack: boolean;
  aim: number | null;
}

export interface CommandMessage {
  t: 'cmd';
  cmd: Command;
}

export type ClientMessage = Hello | InputMessage | CommandMessage;

export interface Welcome {
  t: 'welcome';
  v: number;
  you: number;
  name: string;
  tickHz: number;
  snapshotHz: number;
}

type WireShip = Omit<Ship, 'cls' | 'hold'> & { cls: string };
type WireMonster = Omit<Monster, 'kind'> & { kind: string };
interface WirePlayer {
  id: number;
  name: string;
  ship: number;
  kills: number;
  character: Character;
}

export interface Snapshot {
  t: 'snap';
  tick: number;
  time: number;
  /** Your player id. */
  you: number;
  /** The last input of yours the server had applied. */
  ack: number;
  players: WirePlayer[];
  ships: WireShip[];
  balls: Ball[];
  shots: Shot[];
  grenades: Grenade[];
  drops: Drop[];
  monsters: WireMonster[];
  /** Sent only when something built or planned has changed; otherwise keep what you have. */
  structures?: Structure[];
  /** What is in the hold of each ship of yours, by ship id. Nobody is told what is in anyone else's. */
  holds: Record<number, Storage>;
  /** What has happened since the last snapshot. */
  events: GameEvent[];
}

export interface ErrorMessage {
  t: 'error';
  reason: string;
}

export type ServerMessage = Welcome | Snapshot | ErrorMessage;

const CLASSES: Record<string, ShipClass> = Object.fromEntries(ENEMY_CLASSES.map((c) => [c.name, c]));
const MONSTERS: Record<string, MonsterKind> = Object.fromEntries(MONSTER_KINDS.map((k) => [k.name, k]));

/** The world as one player may see it. */
export function encode(game: Game, who: Player, tick: number, ack: number, events: GameEvent[], withStructures: boolean): Snapshot {
  return {
    t: 'snap',
    tick,
    time: game.time,
    you: who.id,
    ack,
    players: game.players.map((p) => ({ id: p.id, name: p.name, ship: p.ship.id, kills: p.kills, character: p.character })),
    ships: game.ships.map(({ hold: _hold, ...s }) => ({ ...s, cls: s.cls.name })),
    balls: game.balls,
    shots: game.shots,
    grenades: game.grenades,
    drops: game.drops,
    monsters: game.monsters.map((m) => ({ ...m, kind: m.kind.name })),
    structures: withStructures ? game.structures : undefined,
    holds: Object.fromEntries(game.ships.filter((s) => s.owner === who.id).map((s) => [s.id, s.hold])),
    events,
  };
}

/** Numbers to the millimetre: plenty for drawing, and a good deal shorter. */
export function toText(msg: ServerMessage): string {
  return JSON.stringify(msg, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
}

/** Rebuild a game a client can draw and ask questions of. It is a picture: the client never steps it. */
export function decode(snap: Snapshot, structures: Structure[]): Game {
  const ships: Ship[] = snap.ships.map((w) => {
    const cls = CLASSES[w.cls] ?? ENEMY_CLASSES[0];
    return { ...w, cls, hold: { capacity: cls.holdCapacity, items: {} } };
  });
  const byId = new Map(ships.map((s) => [s.id, s]));
  const players: Player[] = snap.players.map((p) => ({ id: p.id, name: p.name, kills: p.kills, character: p.character, ship: byId.get(p.ship)!, input: { turn: 0 } }));
  const local = players.find((p) => p.id === snap.you)!;
  for (const s of ships) if (snap.holds[s.id]) s.hold = snap.holds[s.id];
  return {
    time: snap.time,
    players,
    local,
    player: local.ship,
    character: local.character,
    ships,
    balls: snap.balls,
    shots: snap.shots,
    grenades: snap.grenades,
    events: [],
    pending: [],
    ai: new Map(),
    rng: Math.random,
    respawn: 0,
    maxEnemies: 0,
    kills: local.kills,
    nextId: 0,
    drops: snap.drops,
    monsters: snap.monsters.map((m) => ({ ...m, kind: MONSTERS[m.kind] ?? CRAB })),
    structures,
    workTimer: 0,
    monsterSpawns: [],
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const turn = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

/**
 * The world part-way between two snapshots, so motion is smooth at any frame
 * rate. Things that exist in only one of them are shown as the later one has them.
 */
export function between(a: Snapshot, b: Snapshot, t: number, sinceB: number): Snapshot {
  const shipsA = new Map(a.ships.map((s) => [s.id, s]));
  const monstersA = new Map(a.monsters.map((m) => [m.id, m]));
  const dropsA = new Map(a.drops.map((d) => [d.id, d]));
  const playersA = new Map(a.players.map((p) => [p.id, p]));
  const shotsA = new Map(a.shots.map((s) => [s.id, s]));
  const grenadesA = new Map(a.grenades.map((g) => [g.id, g]));
  return {
    ...b,
    ships: b.ships.map((s) => {
      const p = shipsA.get(s.id);
      // A big jump is a respawn or a berth, not a voyage: do not slide across the map.
      if (!p || Math.hypot(p.x - s.x, p.y - s.y) > 30) return s;
      return { ...s, x: mix(p.x, s.x, t), y: mix(p.y, s.y, t), heading: turn(p.heading, s.heading, t), rudder: mix(p.rudder, s.rudder, t), sail: mix(p.sail, s.sail, t) };
    }),
    monsters: b.monsters.map((m) => {
      const p = monstersA.get(m.id);
      return p ? { ...m, x: mix(p.x, m.x, t), y: mix(p.y, m.y, t), facing: turn(p.facing, m.facing, t) } : m;
    }),
    drops: b.drops.map((d) => {
      const p = dropsA.get(d.id);
      return p ? { ...d, x: mix(p.x, d.x, t), y: mix(p.y, d.y, t) } : d;
    }),
    players: b.players.map((pl) => {
      const p = playersA.get(pl.id)?.character;
      const c = pl.character;
      if (!p || Math.hypot(p.x - c.x, p.y - c.y) > 30) return pl;
      return { ...pl, character: { ...c, x: mix(p.x, c.x, t), y: mix(p.y, c.y, t), lx: mix(p.lx, c.lx, t), ly: mix(p.ly, c.ly, t), facing: turn(p.facing, c.facing, t) } };
    }),
    // A shot seen in both is drawn between the two. One loosed since the earlier picture
    // is carried back along its path, but no further back than where it was loosed.
    shots: b.shots.map((s) => {
      const p = shotsA.get(s.id);
      if (p) return { ...s, x: mix(p.x, s.x, t), y: mix(p.y, s.y, t), age: mix(p.age, s.age, t) };
      const back = Math.max(sinceB, -s.age);
      return { ...s, x: s.x + s.vx * back, y: s.y + s.vy * back, age: s.age + back };
    }),
    // A grenade's place follows from how long it has been in the air, so only that is worked out:
    // between the two pictures of it, or wound back from the later one, but not into the hand.
    grenades: b.grenades.map((g) => {
      const p = grenadesA.get(g.id);
      return aged(g, p ? mix(p.age, g.age, t) : g.age + sinceB);
    }),
    // Cannon shot has no identity, so it is carried along its own path to the same moment.
    balls: b.balls.map((ball) => ({ ...ball, x: ball.x + ball.vx * sinceB, y: ball.y + ball.vy * sinceB })),
  };
}
