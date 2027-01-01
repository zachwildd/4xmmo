import type { Command } from '../sim/commands.ts';
import type { Component, Entity } from '../sim/entities.ts';
import type { Game, GameEvent, Player, World } from '../sim/game.ts';
import { wrapAngle } from '../sim/math.ts';
import type { Ship } from '../sim/components/hull.ts';
import { kindDef } from '../sim/kinds.ts';
import { emptyInventory } from '../sim/inventory.ts';
import type { Inventory } from '../sim/inventory.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import type { GunDef } from '../sim/kinds/guns.ts';
import type { Gun, Guns } from '../sim/components/guns.ts';
import type { Sails } from '../sim/components/sails.ts';

// What travels between the server and a client, and how a client turns it back
// into a game it can draw. JSON text over a WebSocket.
//
// Client -> server:  hello, then input (the held controls) and cmd (one-off actions).
// Server -> client:  welcome, then snap (what has changed in the world as you may see it) several
//                    times a second. changes.ts works out what has, and puts it together again.

/**
 * A server turns away a client with another number than its own. Raise it when a message changes, and
 * when a kind, a gun or a part is added or taken away: a server that is older would refuse it without a word.
 */
export const PROTOCOL_VERSION = 47;
export const TICK_HZ = 60;
export const SNAPSHOT_HZ = 20;
export const MAX_PLAYERS = 20;
/** The longest a player's name may be. The box that asks for it, in index.html, stops there too. */
export const MAX_NAME = 20;

export interface Hello {
  t: 'hello';
  v: number;
  /** A secret the client keeps, which is the account for now. */
  token: string;
  /** What they want to be called. They are turned away if somebody else has that name. */
  name: string;
}

export interface InputMessage {
  t: 'input';
  seq: number;
  turn: number;
  aimAt: { x: number; y: number } | null;
  lookAt: { x: number; y: number } | null;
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

export interface WirePlayer {
  id: number;
  name: string;
  /** The ship whose helm they are at, or null. */
  ship: number | null;
  kills: number;
  admin: boolean;
}

/** Where something is and how it moves: x, y, heading, and its speed along x and y. Null is one it does not have. */
export type Movement = [x: number, y: number, heading: number | null, vx: number | null, vy: number | null];

/** What is new about one entity: only what is different is here. A component it no longer has is null. */
export interface Change {
  id: number;
  move?: Movement;
  /** Only the values of her sails that are different. */
  sails?: Partial<Sails>;
  /** Only the guns that are different, by the number of the mount. Whatever else her guns hold comes as `guns`. */
  mounts?: { [mount: string]: Gun };
  /** From now on this is told of once in so many snapshots, and is to be carried on between them. */
  every?: number;
  /** Any other field, whole. */
  [field: string]: unknown;
}

/** What a client is sent: what is different from the last one it was sent. The first has everything. */
export interface Update {
  t: 'snap';
  tick: number;
  time: number;
  /** Your player id. */
  you: number;
  /** The last input of yours the server had applied. */
  ack: number;
  /** Everyone, if anything about anyone has changed. */
  players?: WirePlayer[];
  /** Your ships that are laid up, if anything about them has changed. Nobody else is told of them. */
  laidUp?: Ship[];
  /** Your inventory, if anything in it has changed. Nobody else is told of it. */
  inventory?: Inventory;
  /** The entities that are new or different. */
  changed: Change[];
  /** The entities that have left the world, by id. */
  gone: number[];
  /** What has happened since the last one. */
  events: GameEvent[];
}

/** The world at one moment, as a client has put it together. */
export interface Snapshot {
  tick: number;
  time: number;
  you: number;
  ack: number;
  players: WirePlayer[];
  /** Your ships that are laid up. */
  laidUp: Ship[];
  /** Your inventory. */
  inventory: Inventory;
  /** The entities that move or come and go, each with the components this player may be told of (see PUBLIC and OWNERS). */
  entities: Entity[];
  /** What stands where it is: trees and rocks. It is the same list from one snapshot to the next until one of them changes. */
  standing: Entity[];
  events: GameEvent[];
}

export interface ErrorMessage {
  t: 'error';
  reason: string;
}

export type ServerMessage = Welcome | Update | ErrorMessage;

// What a client is told of an entity is decided here and nowhere else, a component at a time.
// A new kind needs nothing added. A new component is put in the first list if everyone may be shown it,
// and in the second if only the player it belongs to may. One in neither is the server's own, and is never sent.

const PUBLIC: Component[] = ['pos', 'heading', 'motion', 'health', 'flight', 'cannonball', 'torpedo', 'hull', 'sails', 'guns', 'breakage', 'gold'];
const OWNERS: Component[] = ['orders'];

/** The components that anyone is ever told of, but for where an entity is and how it moves, which is sent as one: see `Movement`. */
export const FIELDS: Component[] = [...PUBLIC, ...OWNERS].filter((k) => k !== 'pos' && k !== 'heading' && k !== 'motion');

/** May this player be told of this component of an entity? Who owns an entity never changes, so what they may be told of it does not either. */
export function mayKnow(e: Entity, field: string, who: Player): boolean {
  return e.owner === who.id || !(OWNERS as string[]).includes(field);
}

// Some of what an entity holds counts seconds: how long since it was hurt, how long until a gun
// is loaded. Sent as it is, that would be different every time. So the moment it counts from or
// to is sent instead, which stays the same until something happens, and the client counts for itself.

/** Counting up from a moment. */
const since = (seconds: number, time: number) => time - seconds;
/** Counting down to a moment. Nothing left, or -1 for not counting at all, is sent as it is. */
const until = (seconds: number, time: number) => (seconds > 0 ? time + seconds : seconds);
const elapsed = (moment: number, time: number) => Math.max(0, time - moment);
const left = (moment: number, time: number) => (moment > 0 ? Math.max(0, moment - time) : moment);

/** Go over everything in an entity that counts seconds, putting `up` and `down` of it in its place. */
function clocks<K extends Component>(e: Entity, k: K, up: (v: number) => number, down: (v: number) => number): Entity[K] {
  const redone = (): Partial<Pick<Entity, Component>> => {
    if (k === 'health' && e.health) return { health: { ...e.health, sinceHurt: up(e.health.sinceHurt) } };
    if (k === 'flight' && e.flight) return { flight: { ...e.flight, age: up(e.flight.age) } };
    // Where a gun is to fire, and the turns of a battery's cannons, are for the server alone.
    if (k === 'guns' && e.guns) return { guns: { ...e.guns, mounts: e.guns.mounts.map(({ toGo: _, aim: __, ...g }) => ({ ...g, reload: down(g.reload), fireIn: down(g.fireIn) })) } };
    // Afloat, she is not counting.
    if (k === 'hull' && e.hull) return { hull: { ...e.hull, sinking: e.hull.sinking === 0 ? 0 : up(e.hull.sinking) } };
    return e;
  };
  return redone()[k] as Entity[K];
}

/** The components of an entity that count seconds. */
const COUNTING: Component[] = ['health', 'flight', 'guns', 'hull'];

/** A component as it is sent, with moments in place of counts. */
export function resting<K extends Component>(e: Entity, k: K, time: number): Entity[K] {
  return COUNTING.includes(k) ? clocks(e, k, (v) => since(v, time), (v) => until(v, time)) : e[k];
}

/** An entity as it was sent, with counts again in place of moments. */
export function counting(e: Entity, time: number): Entity {
  const out = { ...e };
  const put = <K extends Component>(k: K) => {
    if (e[k] !== undefined) out[k] = clocks(e, k, (v) => elapsed(v, time), (v) => left(v, time));
  };
  COUNTING.forEach(put);
  return out;
}

/** Does this stand where it is and never move? Whatever takes up ground does: a tree, a rock. */
export function stands(e: Entity): boolean {
  return kindDef(e.kind).footprint !== undefined;
}

/** Everyone in the world, as everyone may see them. */
export function playersOf(game: Game): WirePlayer[] {
  return game.players.map((p) => ({ id: p.id, name: p.name, ship: p.ship?.id ?? null, kills: p.kills, admin: p.admin }));
}

/** Numbers to the millimetre: plenty for drawing, and a good deal shorter. */
export function rounded(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
}

/**
 * Rebuild the world for a client to draw and ask questions of. Who the client is in it is `snap.you`.
 * Another player has no ship here if they are at no helm, and also if she is too far off to be told of.
 */
export function decode(snap: Snapshot): World {
  const byId = new Map(snap.entities.map((e) => [e.id, e]));
  const players: Player[] = snap.players.map((p) => ({ id: p.id, name: p.name, kills: p.kills, ship: ((p.ship !== null && byId.get(p.ship)) || null) as Ship | null, laidUp: p.id === snap.you ? snap.laidUp : [], inventory: p.id === snap.you ? snap.inventory : emptyInventory(), input: { turn: 0 }, admin: p.admin }));
  return {
    time: snap.time,
    players,
    entities: [...snap.standing, ...snap.entities],
  };
}

/** Further than this between two snapshots, in metres, and a thing has been put somewhere new, not moved there. */
const JUMP = 30;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const turn = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

/** A ship's guns part-way between two snapshots. A gun that takes time to swing is shown on its way round; any other is shown as the later one has it, since it is pointed at once. */
function gunsBetween(a: Guns, b: Guns, t: number): Guns {
  return {
    ...b,
    mounts: b.mounts.map((g, i) => {
      const was = a.mounts[i];
      if (g.gun === null || was?.gun !== g.gun || (GUNS[g.gun] as GunDef).swing === undefined) return g;
      return { ...g, train: mix(was.train, g.train, t) };
    }),
  };
}

/**
 * The world part-way between two snapshots, so motion is smooth at any frame
 * rate. Things that exist in only one of them are shown as the later one has them.
 */
export function between(a: Snapshot, b: Snapshot, t: number, sinceB: number): Snapshot {
  const entitiesA = new Map(a.entities.map((e) => [e.id, e]));
  return {
    ...b,
    // Any entity with a place, seen in both, is drawn between the two. One in flight that has
    // appeared since the earlier picture is carried back along its path, but no further back
    // than where it set out.
    entities: b.entities.map((e) => {
      if (!e.pos) return e;
      const p = entitiesA.get(e.id);
      if (p?.pos) {
        // A big jump is a respawn, not a voyage: do not slide across the map.
        if (Math.hypot(p.pos.x - e.pos.x, p.pos.y - e.pos.y) > JUMP) return e;
        const out = { ...e, pos: { x: mix(p.pos.x, e.pos.x, t), y: mix(p.pos.y, e.pos.y, t) } };
        if (p.heading !== undefined && e.heading !== undefined) out.heading = turn(p.heading, e.heading, t);
        if (p.flight && e.flight) out.flight = { ...e.flight, age: mix(p.flight.age, e.flight.age, t) };
        if (p.guns && e.guns) out.guns = gunsBetween(p.guns, e.guns, t);
        if (p.sails && e.sails) out.sails = { ...e.sails, rudder: mix(p.sails.rudder, e.sails.rudder, t), set: mix(p.sails.set, e.sails.set, t) };
        return out;
      }
      if (!e.motion || !e.flight) return e;
      const back = Math.max(sinceB, -e.flight.age);
      return { ...e, pos: { x: e.pos.x + e.motion.vx * back, y: e.pos.y + e.motion.vy * back }, flight: { ...e.flight, age: e.flight.age + back } };
    }),
  };
}
