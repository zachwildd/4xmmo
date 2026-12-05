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
  /** Their body: where it is, how it fares and what it carries. Aboard, it is on the ship `current` names. */
  person: { x: number; y: number; heading: number; hp: number; pack: Items; place: SavedPlace };
}

/** Where a saved body is. One in the water is saved as ashore, and found to be swimming when the world next steps. */
export type SavedPlace = { at: 'helm' } | { at: 'deck'; x: number; y: number } | { at: 'ashore' };

/** A body as it was saved before it was an entity. */
interface OldCharacter {
  x: number;
  y: number;
  facing: number;
  aboard: boolean;
  atHelm: boolean;
  lx: number;
  ly: number;
  hp: number;
  pack: Items;
}

/** A save in any form it has had, as the form it has now: a fleet where there was one ship, and a person where there was a character. */
export function upgradePlayer(state: unknown): SavedPlayer | null {
  if (!state) return null;
  const s = state as Partial<SavedPlayer> & { cls?: string; ship?: Omit<SavedShip, 'cls'>; character?: OldCharacter };
  const ships = s.ships?.length ? s.ships : s.ship ? [{ cls: s.cls ?? 'Brig', ...s.ship }] : null;
  const c = s.character;
  const person = s.person ?? (c && { x: c.x, y: c.y, heading: c.facing, hp: c.hp, pack: c.pack, place: c.atHelm ? { at: 'helm' as const } : c.aboard ? { at: 'deck' as const, x: c.lx, y: c.ly } : { at: 'ashore' as const } });
  if (!ships || !person) return null;
  return { kills: s.kills ?? 0, ships, current: s.ships?.length ? s.current ?? 0 : 0, person };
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
  private accounts = new Map<string, { id: number; name: string; state: unknown }>();
  private world: unknown = null;
  async init(): Promise<void> {}
  async account(token: string, name: string): Promise<Account> {
    const key = fingerprint(token);
    let a = this.accounts.get(key);
    if (!a) this.accounts.set(key, (a = { id: this.accounts.size + 1, name, state: null }));
    return { ...a, state: upgradePlayer(a.state) };
  }
  /** Kept as whatever it was given, so a check can hand it a player in an old form. */
  async savePlayer(id: number, state: unknown): Promise<void> {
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
    return { id: r.rows[0].id, name: r.rows[0].name, state: upgradePlayer(r.rows[0].state) };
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
