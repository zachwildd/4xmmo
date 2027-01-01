import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { Ledger, toldNothing } from '../src/net/changes.ts';
import type { Told } from '../src/net/changes.ts';
import { MAX_NAME, MAX_PLAYERS, PROTOCOL_VERSION, SNAPSHOT_HZ, TICK_HZ } from '../src/net/wire.ts';
import type { ClientMessage, ServerMessage } from '../src/net/wire.ts';
import { queueCommand } from '../src/sim/commands.ts';
import { earn } from '../src/sim/components/gold.ts';
import { addPlayer, createWorld, fleet, removePlayer, startAtSea, stepGame } from '../src/sim/game.ts';
import type { Game, GameEvent, Player } from '../src/sim/game.ts';
import { face } from '../src/sim/components/heading.ts';
import { restoreGuns } from '../src/sim/components/guns.ts';
import { restoreParts } from '../src/sim/components/sails.ts';
import { restoreHealth } from '../src/sim/components/health.ts';
import { place } from '../src/sim/components/pos.ts';
import { checkKinds, def, kindDef } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { restoreInventory } from '../src/sim/inventory.ts';
import { MemoryStore, PostgresStore } from './store.ts';
import type { SavedPlayer, SavedShip, Store } from './store.ts';
import { shipApart } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';

// The game server. One process holds the one world and steps it at a fixed
// rate using the same rules the prototype plays by (src/sim). Clients send
// controls and commands; the server sends back what each may see. Nothing a
// client says is taken as fact. PostgreSQL keeps what must outlive a restart.

interface Session {
  ws: WebSocket;
  account: number;
  player: Player;
  /** Last input applied, echoed back so a client can tell how far behind it is seeing. */
  ack: number;
  events: GameEvent[];
  /** What they have been told of the world, so that they are sent only what has changed since. */
  told: Told;
}

export interface Server {
  game: Game;
  port: number;
  /** Write everything to the store now. */
  save(): Promise<void>;
  close(): Promise<void>;
}

const SAVE_EVERY = 10; // seconds

function snapshotShip(s: Ship): SavedShip {
  return { cls: kindDef(s.kind).name, x: s.pos.x, y: s.pos.y, heading: s.heading, hp: s.health.hp, guns: s.guns.mounts.map((gun) => gun.gun), parts: { ...s.sails.fitted } };
}

/** What is saved of a player. Of their ships in the world it is only one: the one they are sailing, or their oldest if they are at no helm. */
function snapshotPlayer(game: Game, who: Player): SavedPlayer {
  const { kills, ship, laidUp, inventory } = who;
  return { kills, ship: snapshotShip(ship ?? fleet(game, who)[0]), laidUp: laidUp.map(snapshotShip), inventory: structuredClone(inventory) };
}

const SHIP_KINDS = Object.keys(SHIPS) as KindId[];
/**
 * Who is an admin: ADMINS=anne,bart names them, by the name of their account. No two accounts have
 * the same name, but whoever takes one first has it, so this is for a server among friends.
 */
const ADMINS = (process.env.ADMINS ?? '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);

/** The kind of ship with this name, whatever its capitals. A save names its ship this way. */
const shipNamed = (name: string | undefined) => SHIP_KINDS.find((kind) => kindDef(kind).name.toLowerCase() === name?.trim().toLowerCase());

/** Put a ship back where she was left. She arrives stopped, sails furled. */
function restoreShip(s: Ship, saved: SavedShip): void {
  restoreHealth(s.health, def(s, 'health'), saved.hp);
  restoreGuns(s.guns, def(s, 'guns'), saved.guns);
  restoreParts(s.sails, saved.parts);
  place(s.pos, saved.x, saved.y);
  face(s, saved.heading);
}

/** A point a client has sent, if it sent one. */
const pointOf = (raw: { x: number; y: number } | null) => (raw ? { x: Number(raw.x), y: Number(raw.y) } : undefined);

/** Gold for everyone who joins a play-test server: far more than anything costs, so that every gun and ship can be tried. */
const PLAYTEST_GOLD = 1_000_000;

/**
 * `onCrash` is what to do once the rules have failed and the players have been saved:
 * by default, stop the process so that whatever runs the server can start it again.
 * `playtest` is for trying things out: everyone who joins starts afresh, whatever was saved for
 * them, and what was saved is written over as they play. They start at sea, commanding a few ships
 * from above with NPC ships around them (see `startAtSea`), and each ship carries `PLAYTEST_GOLD`.
 */
export async function startServer(port: number, store: Store, onCrash: () => void = () => process.exit(1), playtest = false): Promise<Server> {
  const wrong = checkKinds();
  if (wrong.length) throw new Error(`the kinds are not well formed:\n  ${wrong.join('\n  ')}`);
  await store.init();
  const game = createWorld(Date.now() % 2 ** 31);
  const sessions = new Map<WebSocket, Session>();
  const byAccount = new Map<number, Session>();
  const send = (ws: WebSocket, msg: ServerMessage) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
  const wss = new WebSocketServer({ port, maxPayload: 16 * 1024, perMessageDeflate: true });

  function leave(session: Session): void {
    if (sessions.get(session.ws) !== session) return;
    sessions.delete(session.ws);
    byAccount.delete(session.account);
    const state = snapshotPlayer(game, session.player);
    removePlayer(game, session.player);
    store.savePlayer(session.account, state).catch((e) => console.error('could not save a leaving player:', e));
  }

  async function join(ws: WebSocket, msg: Extract<ClientMessage, { t: 'hello' }>): Promise<void> {
    if (msg.v !== PROTOCOL_VERSION) return void send(ws, { t: 'error', reason: `protocol ${PROTOCOL_VERSION} expected` });
    if (typeof msg.token !== 'string' || msg.token.length < 16 || msg.token.length > 200) return void send(ws, { t: 'error', reason: 'bad token' });
    const name = String(msg.name ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').replace(/ +/g, ' ').trim().slice(0, MAX_NAME).trim();
    if (!/[\p{L}\p{N}]/u.test(name)) return void send(ws, { t: 'error', reason: 'no name' });
    const account = await store.account(msg.token, name);
    if (!account) return void send(ws, { t: 'error', reason: 'name taken' });
    if (ws.readyState !== ws.OPEN || sessions.has(ws)) return;
    // The same account signing in again takes over from the old connection.
    const old = byAccount.get(account.id);
    // Taken before the old connection leaves, while their ship is still in the world.
    const saved = playtest ? null : old ? snapshotPlayer(game, old.player) : account.state;
    if (old) {
      send(old.ws, { t: 'error', reason: 'signed in elsewhere' });
      leave(old);
      old.ws.close();
    }
    if (game.players.length >= MAX_PLAYERS) return void send(ws, { t: 'error', reason: 'server full' });
    const player = addPlayer(game, account.name, playtest ? 'sloop' : shipNamed(saved?.ship.cls));
    player.admin = ADMINS.includes(account.name.toLowerCase());
    if (saved) {
      player.kills = saved.kills;
      restoreShip(player.ship, saved.ship);
      player.inventory = restoreInventory(saved.inventory);
      for (const one of saved.laidUp ?? []) {
        const kind = shipNamed(one.cls);
        if (!kind) continue;
        const ship = shipApart(kind, game.nextId++, player.id);
        restoreShip(ship, one);
        player.laidUp.push(ship);
      }
    } else if (playtest) {
      startAtSea(game, player);
      for (const ship of fleet(game, player)) earn(ship, PLAYTEST_GOLD);
    }
    const session: Session = { ws, account: account.id, player, ack: 0, events: [], told: toldNothing() };
    sessions.set(ws, session);
    byAccount.set(account.id, session);
    send(ws, { t: 'welcome', v: PROTOCOL_VERSION, you: player.id, name: player.name, tickHz: TICK_HZ, snapshotHz: SNAPSHOT_HZ });
  }

  wss.on('connection', (ws) => {
    let joining = false;
    ws.on('message', (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return void send(ws, { t: 'error', reason: 'not JSON' });
      }
      if (typeof msg !== 'object' || msg === null) return;
      const session = sessions.get(ws);
      if (msg.t === 'hello') {
        if (session || joining) return;
        joining = true;
        join(ws, msg)
          .catch((e) => {
            console.error('sign-in failed:', e);
            send(ws, { t: 'error', reason: 'could not sign in' });
          })
          .finally(() => (joining = false));
      } else if (!session) {
        return;
      } else if (msg.t === 'input') {
        if (typeof msg.seq !== 'number' || msg.seq <= session.ack) return;
        session.ack = msg.seq;
        // The rules limit these to what a hand can do; here they only need to be the right shape.
        session.player.input = { turn: Number(msg.turn) || 0, aimAt: pointOf(msg.aimAt), lookAt: pointOf(msg.lookAt) };
      } else if (msg.t === 'cmd') {
        queueCommand(game, session.player, msg.cmd);
      }
    });
    ws.on('close', () => {
      const session = sessions.get(ws);
      if (session) leave(session);
    });
    ws.on('error', () => ws.terminate());
  });

  let saving: Promise<void> = Promise.resolve();
  function save(): Promise<void> {
    // Copy now, write after: the world moves on while the database works.
    const players = [...sessions.values()].map((s) => [s.account, snapshotPlayer(game, s.player)] as const);
    saving = saving
      .then(async () => {
        for (const [id, state] of players) await store.savePlayer(id, state);
      })
      .catch((e) => console.error('save failed:', e));
    return saving;
  }

  /** The rules have thrown part-way through a step. Step no further, keep what players have, and stop. */
  async function crash(error: unknown): Promise<void> {
    console.error('the world stopped on an error in the rules:', error);
    clearInterval(timer);
    try {
      await save();
    } catch (e) {
      console.error('and could not be saved:', e);
    }
    onCrash();
  }

  // Fixed-step loop: catch up on however many ticks are due; snapshots go out at their own rate.
  const dt = 1 / TICK_HZ;
  const ledger = new Ledger();
  const every = TICK_HZ / SNAPSHOT_HZ;
  let tick = 0;
  let last = performance.now();
  let owed = 0;
  let sinceSave = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 0.25);
    last = now;
    while (owed >= dt) {
      owed -= dt;
      try {
        stepGame(game, dt);
      } catch (e) {
        void crash(e);
        return;
      }
      tick++;
      // Hand out what happened: to the one it concerns, or to everyone.
      for (const e of game.events) for (const s of sessions.values()) if (e.to === undefined || e.to === s.player.id) s.events.push(e);
      game.events.length = 0;
      if (tick % every === 0) {
        ledger.look(game);
        for (const s of sessions.values()) {
          if (s.ws.readyState !== s.ws.OPEN) continue;
          s.ws.send(ledger.tell(game, s.player, s.told, tick, s.ack, s.events));
          s.events = [];
        }
      }
      sinceSave += dt;
      if (sinceSave >= SAVE_EVERY) {
        sinceSave = 0;
        void save();
      }
    }
  }, 1000 / TICK_HZ / 2);

  await new Promise<void>((resolve) => wss.on('listening', resolve));
  return {
    game,
    port,
    save,
    close: async () => {
      clearInterval(timer);
      await save();
      for (const ws of sessions.keys()) ws.terminate();
      await new Promise<void>((done) => wss.close(() => done()));
      await saving;
    },
  };
}

// Run directly: `npm run server`.
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT) || 8080;
  const url = process.env.DATABASE_URL ?? 'postgres://game:game@localhost:54329/game';
  const store = process.env.STORE === 'memory' ? new MemoryStore() : new PostgresStore(url);
  // For now every server run this way is a play-test: see `startServer`. Take the `true` away to have saves read again and nobody given gold.
  startServer(port, store, undefined, true).then(
    (server) => {
      console.log(`game server on ws://localhost:${port} · ${TICK_HZ} ticks/s · ${SNAPSHOT_HZ} snapshots/s · up to ${MAX_PLAYERS} players · ${process.env.STORE === 'memory' ? 'nothing saved (memory)' : 'saving to PostgreSQL'}`);
      const stop = () => server.close().then(() => store.close()).then(() => process.exit(0));
      process.on('SIGINT', stop);
      process.on('SIGTERM', stop);
    },
    (e) => {
      console.error(`could not start: ${e.message}\nIs the database up? Start it with: npm run db`);
      process.exit(1);
    },
  );
}
