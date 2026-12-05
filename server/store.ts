import { createHash } from 'node:crypto';
import pg from 'pg';
import type { ItemId } from '../src/sim/items.ts';
import type { Entity } from '../src/sim/entities.ts';
import type { KindId } from '../src/sim/kinds.ts';

// What outlives a server restart, and where it is kept. The game runs from
// memory; this is read when the server starts and when someone signs in, and
// written every few seconds and when someone leaves.

type Items = Partial<Record<ItemId, number>>;

/** A player as they were when last seen. */
export interface SavedShip {
  cls: string;
  x: number;
  y: number;
  heading: number;
  hp: number;
  hold: Items;
  mooring: { harbor: number; berth: number } | null;
}

export interface SavedPlayer {
  kills: number;
  /** Every ship they own. Never empty. */
  ships: SavedShip[];
  /** Which of `ships` they are aboard, or were last aboard. */
  current: number;
  character: { x: number; y: number; facing: number; aboard: boolean; atHelm: boolean; lx: number; ly: number; hp: number; pack: Items };
}

/** Saves from when a player had exactly one ship are read as a fleet of one. */
function upgrade(state: unknown): SavedPlayer | null {
  if (!state) return null;
  const s = state as SavedPlayer & { cls?: string; ship?: Omit<SavedShip, 'cls'> };
  if (s.ships?.length) return s;
  if (!s.ship) return null;
  return { kills: s.kills, ships: [{ cls: s.cls ?? 'Brig', ...s.ship }], current: 0, character: s.character };
}

/** The parts of the world that players have changed. */
export interface SavedWorld {
  nextId: number;
  /** Everything built or planned, as entities. */
  buildings: Entity[];
}

/** A building as it was saved before buildings were entities. */
interface OldStructure {
  id: number;
  kind: KindId;
  x: number;
  y: number;
  rot: number;
  built: boolean;
  delivered: Partial<Record<ItemId, number>>;
  upgrade: KindId | null;
  demolish: boolean;
  missing: ItemId | null;
  storage: Entity['storage'] | null;
  fixed?: boolean;
}

/** A world saved when what was built was kept as a list of structures is read as the same buildings. */
function upgradeWorld(data: unknown): SavedWorld | null {
  if (!data) return null;
  const w = data as Partial<SavedWorld> & { structures?: OldStructure[] };
  if (w.buildings) return w as SavedWorld;
  const buildings = (w.structures ?? []).map((s): Entity => {
    const e: Entity = { id: s.id, kind: s.kind, pos: { x: s.x, y: s.y }, heading: s.rot, building: { built: s.built, delivered: s.delivered, upgrade: s.upgrade, demolish: s.demolish, missing: s.missing } };
    if (s.fixed) e.building!.fixed = true;
    if (s.storage) e.storage = s.storage;
    return e;
  });
  return { nextId: w.nextId ?? 1, buildings };
}

export interface Account {
  id: number;
  name: string;
  state: SavedPlayer | null;
}

export interface Store {
  init(): Promise<void>;
  /** Find the account this secret belongs to, or open one. */
  account(token: string, name: string): Promise<Account>;
  savePlayer(id: number, state: SavedPlayer): Promise<void>;
  loadWorld(): Promise<SavedWorld | null>;
  saveWorld(world: SavedWorld): Promise<void>;
  close(): Promise<void>;
}

/** Only a fingerprint of the secret is kept, so the database alone cannot sign anyone in. */
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

/** Forgets everything when the process ends. For tests. */
export class MemoryStore implements Store {
  private accounts = new Map<string, Account>();
  private world: unknown = null;
  async init(): Promise<void> {}
  async account(token: string, name: string): Promise<Account> {
    const key = fingerprint(token);
    let a = this.accounts.get(key);
    if (!a) this.accounts.set(key, (a = { id: this.accounts.size + 1, name, state: null }));
    return a;
  }
  async savePlayer(id: number, state: SavedPlayer): Promise<void> {
    for (const a of this.accounts.values()) if (a.id === id) a.state = structuredClone(state);
  }
  async loadWorld(): Promise<SavedWorld | null> {
    return upgradeWorld(this.world);
  }
  /** Kept as whatever it was given, so a check can hand it a world in an old form. */
  async saveWorld(world: unknown): Promise<void> {
    this.world = structuredClone(world);
  }
  async close(): Promise<void> {}
}

export class PostgresStore implements Store {
  private pool: pg.Pool;
  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 4 });
  }

  async init(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS accounts (
        id          SERIAL PRIMARY KEY,
        token_hash  TEXT NOT NULL UNIQUE,
        name        TEXT NOT NULL,
        state       JSONB,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        seen_at     TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS world (
        key         TEXT PRIMARY KEY,
        data        JSONB NOT NULL,
        saved_at    TIMESTAMPTZ NOT NULL DEFAULT now()
      );`);
  }

  async account(token: string, name: string): Promise<Account> {
    // One statement, so two sign-ins with the same new secret cannot open two accounts.
    const r = await this.pool.query(
      `INSERT INTO accounts (token_hash, name) VALUES ($1, $2)
       ON CONFLICT (token_hash) DO UPDATE SET seen_at = now()
       RETURNING id, name, state`,
      [fingerprint(token), name],
    );
    return { id: r.rows[0].id, name: r.rows[0].name, state: upgrade(r.rows[0].state) };
  }

  async savePlayer(id: number, state: SavedPlayer): Promise<void> {
    await this.pool.query('UPDATE accounts SET state = $2, seen_at = now() WHERE id = $1', [id, JSON.stringify(state)]);
  }

  async loadWorld(): Promise<SavedWorld | null> {
    const r = await this.pool.query("SELECT data FROM world WHERE key = 'main'");
    return upgradeWorld(r.rows[0]?.data);
  }

  async saveWorld(world: SavedWorld): Promise<void> {
    await this.pool.query(
      `INSERT INTO world (key, data) VALUES ('main', $1)
       ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, saved_at = now()`,
      [JSON.stringify(world)],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
