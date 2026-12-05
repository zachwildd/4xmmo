import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { encode, MAX_PLAYERS, PROTOCOL_VERSION, SNAPSHOT_HZ, TICK_HZ, toText } from '../src/net/wire.ts';
import type { ClientMessage, ServerMessage } from '../src/net/wire.ts';
import { queueCommand } from '../src/sim/commands.ts';
import { addPlayer, addShip, createWorld, fleet, removePlayer, stepGame } from '../src/sim/game.ts';
import type { Game, GameEvent, Player } from '../src/sim/game.ts';
import { face } from '../src/sim/components/heading.ts';
import { restoreHealth } from '../src/sim/components/health.ts';
import { berthPose, castOff, moor, mooredAt } from '../src/sim/components/mooring.ts';
import { place } from '../src/sim/components/pos.ts';
import { checkKinds, def, kindDef } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { SHIPS } from '../src/sim/kinds/ships.ts';
import { buildings } from '../src/sim/components/building.ts';
import { harborsOf } from '../src/sim/components/pier.ts';
import { getHarbor } from '../src/sim/islands.ts';
import { MemoryStore, PostgresStore } from './store.ts';
import type { SavedPlayer, SavedShip, Store } from './store.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { putAshore, standAtHelm, standOnDeck } from '../src/sim/components/place.ts';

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
  /** What is built as last sent, to send it again only when it changes. */
  buildings: string;
}

export interface Server {
  game: Game;
  port: number;
  /** Write everything to the store now. */
  save(): Promise<void>;
  close(): Promise<void>;
}

const SAVE_EVERY = 10; // seconds

function snapshotPlayer(game: Game, p: Player): SavedPlayer {
  const c = p.person;
  const ships = fleet(game, p);
  return {
    kills: p.kills,
    ships: ships.map((s) => ({ cls: kindDef(s.kind).name, x: s.pos.x, y: s.pos.y, heading: s.heading, hp: s.health.hp, hold: { ...s.storage.items }, mooring: s.mooring ? { harbor: s.mooring.harbor, berth: s.mooring.berth } : null })),
    current: Math.max(0, ships.indexOf(p.ship)),
    person: { x: c.pos.x, y: c.pos.y, heading: c.heading, hp: c.health.hp, pack: { ...c.storage.items }, place: c.place.at === 'helm' ? { at: 'helm' } : c.place.at === 'deck' ? { at: 'deck', x: c.place.x, y: c.place.y } : { at: 'ashore' } },
  };
}

const SHIP_KINDS = Object.keys(SHIPS) as KindId[];
/** The kind of ship with this name, whatever its capitals. A save names its ships this way. */
const shipNamed = (name: string | undefined) => SHIP_KINDS.find((kind) => kindDef(kind).name.toLowerCase() === name?.trim().toLowerCase());

/** Put a ship back where she was left. She arrives stopped, sails furled. */
function restoreShip(game: Game, s: Ship, saved: SavedShip): void {
  restoreHealth(s.health, def(s, 'health'), saved.hp);
  s.storage.items = { ...saved.hold };
  const at = saved.mooring;
  const harbor = at ? getHarbor(game.harbors, at.harbor) : undefined;
  const lying = at && harbor?.berths[at.berth] ? mooredAt(game, harbor, at.berth) : undefined;
  if (at && harbor && harbor.berths[at.berth] && (!lying || lying === s)) {
    // Back into the berth she was left in.
    castOff(s);
    const pose = berthPose(harbor.berths[at.berth], def(s, 'hull'));
    place(s.pos, pose.x, pose.y);
    face(s, pose.heading);
    moor(s, harbor, at.berth, true);
  } else if (!at) {
    castOff(s);
    place(s.pos, saved.x, saved.y);
    face(s, saved.heading);
  } // else: her berth is gone or taken, so she stays where joining put her, at home.
}

/** Put a returning player back where they were, with every ship they own. */
function restore(game: Game, p: Player, saved: SavedPlayer): void {
  const c = p.person;
  p.kills = saved.kills;
  const ships = saved.ships.map((s, i) => (i === 0 ? p.ship : addShip(game, p, shipNamed(s.cls))));
  ships.forEach((s, i) => restoreShip(game, s, saved.ships[i]));
  p.ship = ships[saved.current] ?? ships[0];
  const was = saved.person;
  if (was.place.at === 'helm') standAtHelm(c, p.ship);
  else if (was.place.at === 'deck') standOnDeck(c, p.ship, was.place.x, was.place.y);
  else putAshore(c, was.x, was.y, was.heading);
  face(c, was.heading);
  c.storage.items = { ...was.pack };
  restoreHealth(c.health, def(c, 'health'), was.hp);
}

/**
 * `onCrash` is what to do once the rules have failed and the world has been saved:
 * by default, stop the process so that whatever runs the server can start it again.
 */
export async function startServer(port: number, store: Store, onCrash: () => void = () => process.exit(1)): Promise<Server> {
  const wrong = checkKinds();
  if (wrong.length) throw new Error(`the kinds are not well formed:\n  ${wrong.join('\n  ')}`);
  await store.init();
  const game = createWorld(Date.now() % 2 ** 31);
  const world = await store.loadWorld();
  if (world) {
    // What was built replaces what a new world starts with, the home harbour included.
    game.entities = [...world.buildings, ...game.entities.filter((e) => !e.building)];
    game.nextId = Math.max(game.nextId, world.nextId);
    game.harbors = harborsOf(game.entities);
  }

  const sessions = new Map<WebSocket, Session>();
  const byAccount = new Map<number, Session>();
  const send = (ws: WebSocket, msg: ServerMessage) => ws.readyState === ws.OPEN && ws.send(toText(msg));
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
    const name = String(msg.name ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 20) || 'Sailor';
    const account = await store.account(msg.token, name);
    if (ws.readyState !== ws.OPEN || sessions.has(ws)) return;
    // The same account signing in again takes over from the old connection.
    const old = byAccount.get(account.id);
    // Taken before the old connection leaves, while their ships are still in the world.
    const saved = old ? snapshotPlayer(game, old.player) : account.state;
    if (old) {
      send(old.ws, { t: 'error', reason: 'signed in elsewhere' });
      leave(old);
      old.ws.close();
    }
    if (game.players.length >= MAX_PLAYERS) return void send(ws, { t: 'error', reason: 'server full' });
    const player = addPlayer(game, account.name, shipNamed(saved?.ships[0]?.cls));
    if (saved) restore(game, player, saved);
    // Until there is a way to come by one in play: FLEET=sloop,galleon gives every new account those ships too.
    else for (const n of (process.env.FLEET ?? '').split(',')) {
      const kind = shipNamed(n);
      if (kind) addShip(game, player, kind);
    }
    const session: Session = { ws, account: account.id, player, ack: 0, events: [], buildings: '' };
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
        session.player.input = { turn: Number(msg.turn) || 0, moveX: Number(msg.moveX) || 0, moveY: Number(msg.moveY) || 0, attack: msg.attack === true, aim: typeof msg.aim === 'number' ? msg.aim : undefined };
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
    const saved = { nextId: game.nextId, buildings: structuredClone([...buildings(game)]) };
    saving = saving
      .then(async () => {
        await store.saveWorld(saved);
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
        const built = JSON.stringify([...buildings(game)]);
        for (const s of sessions.values()) {
          send(s.ws, encode(game, s.player, tick, s.ack, s.events, built !== s.buildings));
          s.buildings = built;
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
  startServer(port, store).then(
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
