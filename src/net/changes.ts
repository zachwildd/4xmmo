import { emptyInventory } from '../sim/inventory.ts';
import type { Component, Entity } from '../sim/entities.ts';
import type { Game, GameEvent, Player } from '../sim/game.ts';
import type { Guns } from '../sim/components/guns.ts';
import type { Ship } from '../sim/components/hull.ts';
import { lookingAt } from '../sim/game.ts';
import { counting, FIELDS, mayKnow, playersOf, resting, rounded, stands } from './wire.ts';
import type { Change, Movement, Snapshot, Update, WirePlayer } from './wire.ts';

// Sending only what has changed. The server keeps one ledger of what every entity last looked
// like, and when each part of it last changed. For each client it keeps only when that client was
// last told of each entity, so what to send is whatever has changed since. The client keeps the
// whole picture and lays each message over it. Messages arrive in order or not at all (it is one
// WebSocket), so nothing has to be acknowledged or sent twice.
//
// What is far from where a player is looking is told to them less often, whichever of their ships is
// near it. Their own ships are always told of in full. They are told so (`every`), and between
// times their client carries it on the way it was going. What is further off still is not told to
// them at all, and goes from their picture as if it had left the world.

/** How often a client is told of an entity this far from where its player is looking, in metres: once in so many snapshots. The last row is for everything further off. */
const RATES: { within: number; every: number }[] = [
  { within: 900, every: 1 },
  { within: 2000, every: 4 },
  { within: Infinity, every: 20 },
];
/** What is further off than this is not told to a client at all, in metres. The haze hides all but a fiftieth of a ship out here (`HAZE` in render3d/world.ts). */
const TOLD_WITHIN = 2500;
/** Once told of, a thing is kept until it is this much further off, so that one sailing along the edge does not come and go. */
const TOLD_SLACK = 250;
/** Something that only makes a noise or a splash is not told to anyone further off than this. */
const NOTICED_WITHIN = 2000;
const FLEETING: GameEvent['type'][] = ['fire', 'impact'];

type Field = Component | 'kind' | 'owner' | 'faction' | 'move';

/** A piece of an entity as it is sent, and the number of the snapshot it last changed at. 'null' is a piece it no longer has. */
interface Piece {
  text: string;
  changed: number;
}

/** One entity in the ledger. */
interface Row {
  entity: Entity;
  fields: Map<Field, Piece>;
  /** Her sails, by the name of each value, and her guns, by the number of the mount: these are sent a piece at a time. */
  sails: Map<string, Piece>;
  mounts: Map<string, Piece>;
  /** The latest that any of it changed. */
  changed: number;
}

/** What a client has been told: of each entity, by id, when it last was and how often it was to be; of the players; and of their own ships that are laid up and their inventory. */
export interface Told {
  entities: Map<number, { at: number; every: number }>;
  players: string;
  laidUp: string;
  inventory: string;
}

export const toldNothing = (): Told => ({ entities: new Map(), players: '', laidUp: '[]', inventory: '' });

const hundredth = (v: number) => Math.round(v * 100) / 100;

/** Is it moving, so that a client would carry it on? */
const underWay = (e: Entity) => e.motion !== undefined && (e.motion.vx !== 0 || e.motion.vy !== 0);

/** Where it is and how it is moving, as five numbers: to the centimetre, and the thousandth of a radian. */
function movement(e: Entity): Movement | undefined {
  if (!e.pos) return undefined;
  return [hundredth(e.pos.x), hundredth(e.pos.y), e.heading === undefined ? null : Math.round(e.heading * 1000) / 1000, e.motion ? hundredth(e.motion.vx) : null, e.motion ? hundredth(e.motion.vy) : null];
}

/** What the server last saw of everything, kept once for all its clients. */
export class Ledger {
  private rows = new Map<number, Row>();
  private players = '';
  /** Counts the snapshots. */
  private now = 0;

  /** Look the whole world over, and note what has changed since the last time. Done once for each snapshot, however many clients there are. */
  look(game: Game): void {
    this.now++;
    const here = new Set<number>();
    for (const e of game.entities) {
      if (e.removed) continue;
      here.add(e.id);
      let row = this.rows.get(e.id);
      if (!row) this.rows.set(e.id, (row = { entity: e, fields: new Map(), sails: new Map(), mounts: new Map(), changed: 0 }));
      row.entity = e;
      // Another kind has mounts of its own, so they are all told afresh. The client drops the old ones when it hears of the kind.
      if (row.fields.has('kind') && row.fields.get('kind')!.text !== rounded(e.kind)) row.mounts.clear();
      this.note(row, row.fields, 'kind', e.kind);
      this.note(row, row.fields, 'owner', e.owner);
      this.note(row, row.fields, 'faction', e.faction);
      this.note(row, row.fields, 'move', movement(e));
      for (const k of FIELDS) {
        const value = resting(e, k, game.time);
        if (k === 'sails' && e.sails) {
          const { rudder, set, turning, ...rest } = e.sails;
          for (const [name, v] of Object.entries({ rudder: hundredth(rudder), set: hundredth(set), turning, ...rest })) this.note(row, row.sails, name, v);
        } else if (k === 'guns' && value) {
          const { mounts, ...rest } = value as Guns;
          this.note(row, row.fields, k, rest);
          mounts.forEach((g, n) => this.note(row, row.mounts, String(n), g));
        } else this.note(row, row.fields, k, value);
      }
    }
    for (const id of this.rows.keys()) if (!here.has(id)) this.rows.delete(id);
    this.players = rounded(playersOf(game));
  }

  private note<K>(row: Row, pieces: Map<K, Piece>, k: K, value: unknown): void {
    const was = pieces.get(k);
    if (value === undefined && !was) return;
    const text = value === undefined ? 'null' : rounded(value);
    if (was?.text === text) return;
    pieces.set(k, { text, changed: this.now });
    row.changed = this.now;
  }

  /** What this player may know that has changed of an entity since this snapshot, or all there is of it if that is undefined. */
  private since(row: Row, last: number | undefined, who: Player): string {
    const isNew = (p: Piece) => (last === undefined ? p.text !== 'null' : p.changed > last);
    const news = (pieces: Map<string, Piece>) => [...pieces].filter(([, p]) => isNew(p)).map(([k, p]) => `"${k}":${p.text}`).join();
    let text = '';
    for (const [k, p] of row.fields) if (isNew(p) && mayKnow(row.entity, k, who)) text += `,"${k}":${p.text}`;
    const sails = news(row.sails);
    const mounts = news(row.mounts);
    if (sails) text += `,"sails":{${sails}}`;
    if (mounts) text += `,"mounts":{${mounts}}`;
    return text;
  }

  /** The message that brings one client up to date, as text, and a note in `told` that it has been. */
  tell(game: Game, who: Player, told: Told, tick: number, ack: number, events: GameEvent[]): string {
    const from = lookingAt(game, who);
    const changed: string[] = [];
    const gone: number[] = [];
    for (const [id, row] of this.rows) {
      const last = told.entities.get(id);
      const { pos, owner } = row.entity;
      const far = pos ? Math.hypot(pos.x - from.x, pos.y - from.y) : 0;
      if (owner !== who.id && far >= TOLD_WITHIN + (last ? TOLD_SLACK : 0)) {
        if (told.entities.delete(id)) gone.push(id);
        continue;
      }
      const every = owner === who.id ? 1 : RATES.find((r) => far < r.within)!.every;
      // One that keeps to its rate waits its turn. The ids spread the turns out, so that they do not all come at once.
      if (last?.every === every) {
        if ((this.now + id) % every !== 0) continue;
        if (row.changed <= last.at && !(every > 1 && underWay(row.entity))) continue;
      }
      let text = this.since(row, last?.at, who);
      // A client that has been carrying it on is always told where it really is.
      if (last && (last.every > 1 || every > 1) && !text.includes(',"move":')) text += `,"move":${row.fields.get('move')?.text ?? 'null'}`;
      if ((last?.every ?? 1) !== every) text += `,"every":${every}`;
      told.entities.set(id, { at: this.now, every });
      if (text) changed.push(`{"id":${id}${text}}`);
    }
    for (const id of told.entities.keys()) {
      if (this.rows.has(id)) continue;
      gone.push(id);
      told.entities.delete(id);
    }
    const players = this.players === told.players ? '' : `,"players":${this.players}`;
    told.players = this.players;
    const mine = JSON.stringify(who.laidUp);
    const laidUp = mine === told.laidUp ? '' : `,"laidUp":${mine}`;
    told.laidUp = mine;
    const items = JSON.stringify(who.inventory);
    const inventory = items === told.inventory ? '' : `,"inventory":${items}`;
    told.inventory = items;
    const noticed = events.filter((e) => !FLEETING.includes(e.type) || !('x' in e) || Math.hypot(e.x - from.x, e.y - from.y) < NOTICED_WITHIN);
    return `{"t":"snap","tick":${tick},"time":${rounded(game.time)},"you":${who.id},"ack":${ack}${players}${laidUp}${inventory},"changed":[${changed.join()}],"gone":[${gone.join()}],"events":${rounded(noticed)}}`;
  }
}

/** An entity as a client holds it: as it was last told of it, when that was, and how often it is told. */
interface Held {
  entity: Entity;
  time: number;
  every: number;
}

/** An entity with a change laid over it. */
function changedBy(was: Entity | undefined, change: Change): Entity {
  const { move, mounts, sails, every: _, ...fields } = change;
  const next = { ...was, ...fields } as Entity & Record<string, unknown>;
  for (const k of Object.keys(fields)) if (next[k] === null) delete next[k];
  if (move) {
    const [x, y, heading, vx, vy] = move;
    next.pos = { x, y };
    if (heading !== null) next.heading = heading;
    if (vx !== null && vy !== null) next.motion = { vx, vy };
  }
  if (sails) next.sails = { ...was?.sails, ...sails } as Entity['sails'];
  // What came with the guns is everything but the mounts, so those are put back from before, unless she is now another kind of ship, with other mounts.
  const had = change.kind === undefined ? (was?.guns?.mounts ?? []) : [];
  if (next.guns && (mounts || fields.guns)) next.guns = { ...next.guns, mounts: Object.assign([...had], mounts) };
  return next;
}

/** A client's picture of the world, built up from what it has been told. */
export class Picture {
  private held = new Map<number, Held>();
  private players: WirePlayer[] = [];
  private laidUp: Ship[] = [];
  private inventory = emptyInventory();
  private standing: Entity[] = [];
  private moving: Held[] = [];

  /** Lay a message over the picture. What comes back is the whole of it, and is not changed by the messages after it. */
  add(update: Update): Snapshot {
    let anyStanding = false;
    const touch = (e: Entity) => { if (stands(e)) anyStanding = true; };
    for (const change of update.changed) {
      const was = this.held.get(change.id);
      const entity = changedBy(was?.entity, change);
      this.held.set(change.id, { entity, time: update.time, every: change.every ?? was?.every ?? 1 });
      touch(entity);
    }
    for (const id of update.gone) {
      const was = this.held.get(id);
      if (was) touch(was.entity);
      this.held.delete(id);
    }
    if (update.players) this.players = update.players;
    if (update.laidUp) this.laidUp = update.laidUp;
    if (update.inventory) this.inventory = update.inventory;
    if (update.changed.length || update.gone.length) {
      // Oldest first, as the server has them, whatever order they were heard of in.
      const all = [...this.held.values()].sort((a, b) => a.entity.id - b.entity.id);
      this.moving = all.filter((h) => !stands(h.entity));
      // The same list as before unless something in it has changed, so that whoever works things out from it can tell.
      if (anyStanding) this.standing = all.filter((h) => stands(h.entity)).map((h) => counting(h.entity, update.time));
    }
    const { tick, time, you, ack, events } = update;
    return { tick, time, you, ack, events, players: this.players, laidUp: this.laidUp, inventory: this.inventory, standing: this.standing, entities: this.moving.map((h) => counting(carried(h, time), time)) };
  }
}

/** Where it will have got to by now, for one that is told of seldom: on in a straight line. One that is told of every time is where it was said to be. */
function carried({ entity, time, every }: Held, now: number): Entity {
  const { pos, motion } = entity;
  if (every === 1 || !pos || !motion || now === time) return entity;
  return { ...entity, pos: { x: pos.x + motion.vx * (now - time), y: pos.y + motion.vy * (now - time) } };
}
