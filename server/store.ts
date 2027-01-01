import { createHash } from 'node:crypto';
import pg from 'pg';

// What outlives a server restart, and where it is kept. The game runs from
// memory; this is read when the server starts and when someone signs in, and
// written every few seconds and when someone leaves.

/** A ship as she was when her player was last seen. */
export interface SavedShip {
  cls: string;
  x: number;
  y: number;
  heading: number;
  hp: number;
  /** The gun on each of her mounts, by id, in the order of her kind's mounts, with null for a mount that is empty. A save from before guns could be changed has none, and she then carries what her kind does as standard. */
  guns?: (string | null)[];
  /** The cloth of her sails and her rudder, each by its id. A save from before parts could be changed has none, and she then has what her kind does as standard. */
  parts?: { cloth?: string; rudder?: string };
}

/** A player as they were when last seen. */
export interface SavedPlayer {
  kills: number;
  ship: SavedShip;
  /** The other ships they own. A save from before a player could own more than one has none. */
  laidUp?: SavedShip[];
  /** How many they own of each gun and part that is not fitted to a ship, by sort and then by id. A save from before there was an inventory has none. */
  inventory?: Record<string, Record<string, number>>;
}

/**
 * A saved player as it was read from the store, if it is in the form above. One in a form
 * that is no longer written is taken as no save at all, and that player starts afresh.
 */
export function readPlayer(state: unknown): SavedPlayer | null {
  const s = state as Partial<SavedPlayer> | null;
  return typeof s?.ship?.cls === 'string' ? (s as SavedPlayer) : null;
}

export interface Account {
  id: number;
  name: string;
  state: SavedPlayer | null;
}

export interface Store {
  init(): Promise<void>;
  /** Find the account this secret belongs to, or open one, and have it go by this name from now on. Null, and nothing done, if another account has the name already, in capitals or not. */
  account(token: string, name: string): Promise<Account | null>;
  savePlayer(id: number, state: SavedPlayer): Promise<void>;
  close(): Promise<void>;
}

/** Only a fingerprint of the secret is kept, so the database alone cannot sign anyone in. */
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

/** Forgets everything when the process ends. For tests. */
export class MemoryStore implements Store {
  private accounts = new Map<string, { id: number; name: string; state: unknown }>();
  async init(): Promise<void> {}
  async account(token: string, name: string): Promise<Account | null> {
    const key = fingerprint(token);
    for (const [other, { name: theirs }] of this.accounts) if (other !== key && theirs.toLowerCase() === name.toLowerCase()) return null;
    let a = this.accounts.get(key);
    if (a) a.name = name;
    else this.accounts.set(key, (a = { id: this.accounts.size + 1, name, state: null }));
    return { ...a, state: readPlayer(a.state) };
  }
  /** Kept as whatever it was given, so a check can hand it a player in a form that is no longer read. */
  async savePlayer(id: number, state: unknown): Promise<void> {
    for (const a of this.accounts.values()) if (a.id === id) a.state = structuredClone(state);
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
        name        TEXT,
        state       JSONB,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        seen_at     TIMESTAMPTZ NOT NULL DEFAULT now()
      );`);
    // No two accounts have the same name, which the database sees to. Names from before that were not
    // chosen by anyone, so they are let go, once, and each account is given one when it next signs in.
    await this.pool.query(`
      DO $$ BEGIN
        IF to_regclass('accounts_by_name') IS NULL THEN
          ALTER TABLE accounts ALTER COLUMN name DROP NOT NULL;
          UPDATE accounts SET name = NULL;
          CREATE UNIQUE INDEX accounts_by_name ON accounts (lower(name));
        END IF;
      END $$;`);
  }

  async account(token: string, name: string): Promise<Account | null> {
    // One statement, so two sign-ins with the same new secret cannot open two accounts.
    const r = await this.pool.query(
      `INSERT INTO accounts (token_hash, name) VALUES ($1, $2)
       ON CONFLICT (token_hash) DO UPDATE SET name = $2, seen_at = now()
       RETURNING id, name, state`,
      [fingerprint(token), name],
    ).catch((e) => {
      if (e.constraint === 'accounts_by_name') return null;
      throw e;
    });
    if (!r) return null;
    return { id: r.rows[0].id, name: r.rows[0].name, state: readPlayer(r.rows[0].state) };
  }

  async savePlayer(id: number, state: SavedPlayer): Promise<void> {
    await this.pool.query('UPDATE accounts SET state = $2, seen_at = now() WHERE id = $1', [id, JSON.stringify(state)]);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
