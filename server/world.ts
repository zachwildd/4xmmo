import type { EntityState } from './protocol.ts';

// The server's world, built to be added to.
//
// Two registries carry everything:
//
//  - An entity KIND says what one sort of thing is to the outside: which of its
//    fields clients are told about. Adding ships, monsters, loot or structures
//    means registering a kind; nothing in the networking code changes.
//
//  - A SYSTEM is one piece of the rules, stepped once per tick in the order
//    registered. Sailing, fighting, building are each a system that reads and
//    writes entities. Adding a mechanic means registering a system.
//
// The transport (main.ts) knows neither. It forwards inputs to players and
// asks the world for a snapshot.

export interface Entity {
  id: number;
  kind: string;
}

export interface KindDef<T extends Entity = Entity> {
  name: string;
  /** The fields of this entity that clients are told. Keep it to what a client needs to draw it. */
  publish(e: T): Omit<EntityState, 'id' | 'kind'>;
}

export interface System {
  name: string;
  step(world: World, dt: number): void;
  /** Called when a player joins or leaves, for systems that give players something. */
  join?(world: World, player: Player): void;
  leave?(world: World, player: Player): void;
}

/** A connected player and their most recent controls. */
export interface Player {
  id: number;
  name: string;
  /** The entity this player steers, once a system has given them one. */
  entity: number;
  input: { seq: number; turn: number; sail: number };
}

export class World {
  tick = 0;
  time = 0;
  readonly entities = new Map<number, Entity>();
  readonly players = new Map<number, Player>();
  private nextId = 1;
  private readonly kinds = new Map<string, KindDef>();
  private readonly systems: System[] = [];

  registerKind<T extends Entity>(def: KindDef<T>): void {
    if (this.kinds.has(def.name)) throw new Error(`entity kind "${def.name}" registered twice`);
    this.kinds.set(def.name, def as unknown as KindDef);
  }

  registerSystem(system: System): void {
    this.systems.push(system);
  }

  /** Add an entity of a registered kind. The world assigns its id. */
  spawn<T extends Entity>(e: Omit<T, 'id'>): T {
    if (!this.kinds.has(e.kind)) throw new Error(`unknown entity kind "${e.kind}"`);
    const entity = { ...e, id: this.nextId++ } as T;
    this.entities.set(entity.id, entity);
    return entity;
  }

  remove(id: number): void {
    this.entities.delete(id);
  }

  /** Every entity of one kind. */
  *all<T extends Entity>(kind: string): IterableIterator<T> {
    for (const e of this.entities.values()) if (e.kind === kind) yield e as T;
  }

  addPlayer(name: string): Player {
    const player: Player = { id: this.nextId++, name, entity: 0, input: { seq: 0, turn: 0, sail: 0 } };
    this.players.set(player.id, player);
    for (const s of this.systems) s.join?.(this, player);
    return player;
  }

  removePlayer(id: number): void {
    const player = this.players.get(id);
    if (!player) return;
    for (const s of this.systems) s.leave?.(this, player);
    this.players.delete(id);
  }

  step(dt: number): void {
    for (const s of this.systems) s.step(this, dt);
    this.tick++;
    this.time += dt;
  }

  /**
   * What clients are told. Everyone sees everything for now; when the world
   * outgrows that, this is the one place that decides who sees what.
   */
  snapshot(_viewer: Player): EntityState[] {
    const out: EntityState[] = [];
    for (const e of this.entities.values()) out.push({ id: e.id, kind: e.kind, ...this.kinds.get(e.kind)!.publish(e) });
    return out;
  }
}
