import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { MAX_PLAYERS, PROTOCOL_VERSION, SNAPSHOT_HZ, TICK_HZ } from './protocol.ts';
import type { ClientMessage, ServerMessage } from './protocol.ts';
import { registerShips } from './ships.ts';
import { World } from './world.ts';
import type { Player } from './world.ts';

// The game server: one authoritative world, stepped at a fixed rate, with
// clients connected by WebSocket. Clients send controls; the server sends back
// what the world looks like. Nothing a client says is taken as fact.

export interface Server {
  world: World;
  port: number;
  close(): Promise<void>;
}

export function startServer(port: number): Promise<Server> {
  const world = new World();
  registerShips(world);

  const sockets = new Map<WebSocket, Player | null>();
  const send = (ws: WebSocket, msg: ServerMessage) => ws.send(JSON.stringify(msg));
  const wss = new WebSocketServer({ port });

  wss.on('connection', (ws) => {
    sockets.set(ws, null);
    ws.on('message', (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return send(ws, { t: 'error', reason: 'not JSON' });
      }
      const player = sockets.get(ws) ?? null;
      if (msg.t === 'hello') {
        if (player) return;
        if (msg.v !== PROTOCOL_VERSION) return send(ws, { t: 'error', reason: `protocol ${PROTOCOL_VERSION} expected` });
        if (world.players.size >= MAX_PLAYERS) return send(ws, { t: 'error', reason: 'server full' });
        const joined = world.addPlayer(String(msg.name ?? '').slice(0, 24) || 'Sailor');
        sockets.set(ws, joined);
        send(ws, { t: 'welcome', v: PROTOCOL_VERSION, you: joined.id, entity: joined.entity, tickHz: TICK_HZ, snapshotHz: SNAPSHOT_HZ });
      } else if (msg.t === 'input' && player) {
        // Only ever newer input, and only numbers.
        if (typeof msg.seq !== 'number' || msg.seq <= player.input.seq) return;
        player.input = { seq: msg.seq, turn: Number(msg.turn) || 0, sail: Number(msg.sail) || 0 };
      }
    });
    ws.on('close', () => {
      const player = sockets.get(ws);
      if (player) world.removePlayer(player.id);
      sockets.delete(ws);
    });
  });

  // Fixed-step loop: catch up on however many ticks are due, then send snapshots at their own rate.
  const dt = 1 / TICK_HZ;
  const every = TICK_HZ / SNAPSHOT_HZ;
  let last = performance.now();
  let owed = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, 0.25);
    last = now;
    while (owed >= dt) {
      world.step(dt);
      owed -= dt;
      if (world.tick % every !== 0) continue;
      for (const [ws, player] of sockets) {
        if (player) send(ws, { t: 'snap', tick: world.tick, ack: player.input.seq, ents: world.snapshot(player) });
      }
    }
  }, 1000 / TICK_HZ / 2);

  return new Promise((resolve) => {
    wss.on('listening', () => {
      resolve({
        world,
        port,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(timer);
            for (const ws of sockets.keys()) ws.terminate();
            wss.close(() => done());
          }),
      });
    });
  });
}

// Run directly: `npm run server`.
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT) || 8080;
  startServer(port).then(() => console.log(`game server listening on ws://localhost:${port} (${TICK_HZ} ticks/s, ${SNAPSHOT_HZ} snapshots/s, up to ${MAX_PLAYERS} players)`));
}
