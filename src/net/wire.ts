import type { Character } from '../sim/character.ts';
import { ENEMY_CLASSES } from '../sim/classes.ts';
import type { ShipClass } from '../sim/classes.ts';
import type { Command } from '../sim/commands.ts';
import { each } from '../sim/entities.ts';
import type { Component, Entity } from '../sim/entities.ts';
import type { Game, GameEvent, Player, World } from '../sim/game.ts';
import type { Storage } from '../sim/items.ts';
import { wrapAngle } from '../sim/math.ts';
import type { Ship } from '../sim/ship.ts';
import { harborsOf } from '../sim/components/pier.ts';
import type { Harbor } from '../sim/islands.ts';

// What travels between the server and a client, and how a client turns it back
// into a game it can draw. JSON text over a WebSocket.
//
// Client -> server:  hello, then input (the held controls) and cmd (one-off actions).
// Server -> client:  welcome, then snap (the world as you may see it) several times a second.

export const PROTOCOL_VERSION = 9;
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
  /** The entities, each with the components this player may be shown (see PUBLIC and OWNER). */
  entities: Entity[];
  /** Sent only when something built or planned has changed; otherwise keep what you have. */
  buildings?: Entity[];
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

// What a client is told of an entity is decided here and nowhere else, a component at a time.
// A new kind needs nothing added. A new component is put in one of these lists, or in neither.

/** Components everyone may be shown. */
const PUBLIC: Component[] = ['pos', 'heading', 'motion', 'health', 'flight', 'stack', 'storage', 'cannonball', 'bullet', 'creature', 'building'];
/** Components shown only to the player the entity belongs to. */
const OWNER: Component[] = [];
// A component in neither list is the server's own, and is never sent.

/** An entity as one player may be shown it. */
function shown(e: Entity, who: Player): Entity {
  const out: Entity = { id: e.id, kind: e.kind };
  if (e.owner !== undefined) out.owner = e.owner;
  const copy = <K extends Component>(k: K) => {
    if (e[k] !== undefined) out[k] = e[k];
  };
  PUBLIC.forEach(copy);
  if (e.owner === who.id) OWNER.forEach(copy);
  return out;
}

/** The world as one player may see it. */
export function encode(game: Game, who: Player, tick: number, ack: number, events: GameEvent[], withBuildings: boolean): Snapshot {
  return {
    t: 'snap',
    tick,
    time: game.time,
    you: who.id,
    ack,
    players: game.players.map((p) => ({ id: p.id, name: p.name, ship: p.ship.id, kills: p.kills, character: p.character })),
    ships: game.ships.map(({ hold: _hold, ...s }) => ({ ...s, cls: s.cls.name })),
    entities: [...each(game)].filter((e) => !e.building).map((e) => shown(e, who)),
    buildings: withBuildings ? [...each(game, 'building')].map((e) => shown(e, who)) : undefined,
    holds: Object.fromEntries(game.ships.filter((s) => s.owner === who.id).map((s) => [s.id, s.hold])),
    events,
  };
}

/** Numbers to the millimetre: plenty for drawing, and a good deal shorter. */
export function toText(msg: ServerMessage): string {
  return JSON.stringify(msg, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
}

/**
 * Rebuild the world for a client to draw and ask questions of. Who the client is in it is `snap.you`.
 * What is built is sent only when it changes, so the caller hands in the buildings it last had. The
 * harbours follow from them; a caller that already has them worked out can hand them in too.
 */
export function decode(snap: Snapshot, buildings: Entity[], harbors: Harbor[] = harborsOf(buildings)): World {
  const ships: Ship[] = snap.ships.map((w) => {
    const cls = CLASSES[w.cls] ?? ENEMY_CLASSES[0];
    return { ...w, cls, hold: { capacity: cls.holdCapacity, items: {} } };
  });
  const byId = new Map(ships.map((s) => [s.id, s]));
  const players: Player[] = snap.players.map((p) => ({ id: p.id, name: p.name, kills: p.kills, character: p.character, ship: byId.get(p.ship)!, input: { turn: 0 } }));
  for (const s of ships) if (snap.holds[s.id]) s.hold = snap.holds[s.id];
  return {
    time: snap.time,
    players,
    ships,
    entities: [...buildings, ...snap.entities],
    harbors,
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
  const entitiesA = new Map(a.entities.map((e) => [e.id, e]));
  const playersA = new Map(a.players.map((p) => [p.id, p]));
  return {
    ...b,
    ships: b.ships.map((s) => {
      const p = shipsA.get(s.id);
      // A big jump is a respawn or a berth, not a voyage: do not slide across the map.
      if (!p || Math.hypot(p.x - s.x, p.y - s.y) > 30) return s;
      return { ...s, x: mix(p.x, s.x, t), y: mix(p.y, s.y, t), heading: turn(p.heading, s.heading, t), rudder: mix(p.rudder, s.rudder, t), sail: mix(p.sail, s.sail, t) };
    }),
    // Any entity with a place, seen in both, is drawn between the two. One in flight that has
    // appeared since the earlier picture is carried back along its path, but no further back
    // than where it set out.
    entities: b.entities.map((e) => {
      if (!e.pos) return e;
      const p = entitiesA.get(e.id);
      if (p?.pos) {
        const out = { ...e, pos: { x: mix(p.pos.x, e.pos.x, t), y: mix(p.pos.y, e.pos.y, t) } };
        if (p.heading !== undefined && e.heading !== undefined) out.heading = turn(p.heading, e.heading, t);
        if (p.flight && e.flight) out.flight = { ...e.flight, age: mix(p.flight.age, e.flight.age, t) };
        return out;
      }
      if (!e.motion || !e.flight) return e;
      const back = Math.max(sinceB, -e.flight.age);
      return { ...e, pos: { x: e.pos.x + e.motion.vx * back, y: e.pos.y + e.motion.vy * back }, flight: { ...e.flight, age: e.flight.age + back } };
    }),
    players: b.players.map((pl) => {
      const p = playersA.get(pl.id)?.character;
      const c = pl.character;
      if (!p || Math.hypot(p.x - c.x, p.y - c.y) > 30) return pl;
      return { ...pl, character: { ...c, x: mix(p.x, c.x, t), y: mix(p.y, c.y, t), lx: mix(p.lx, c.lx, t), ly: mix(p.ly, c.ly, t), facing: turn(p.facing, c.facing, t) } };
    }),
  };
}
