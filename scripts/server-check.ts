// Headless check of the multiplayer spike: start the real server, connect real
// WebSocket clients, and make sure they see each other sail.
import { MAX_PLAYERS, PROTOCOL_VERSION } from '../server/protocol.ts';
import type { EntityState, ServerMessage, Snapshot, Welcome } from '../server/protocol.ts';
import { startServer } from '../server/main.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PORT = 18080;
const server = await startServer(PORT);

interface Client {
  ws: WebSocket;
  welcome: Welcome | null;
  snaps: Snapshot[];
  errors: string[];
  last(): EntityState[];
  input(seq: number, turn: number, sail: number): void;
}

async function connect(name: string, hello = true): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  const c: Client = {
    ws, welcome: null, snaps: [], errors: [],
    last: () => c.snaps[c.snaps.length - 1]?.ents ?? [],
    input: (seq, turn, sail) => ws.send(JSON.stringify({ t: 'input', seq, turn, sail })),
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMessage;
    if (msg.t === 'welcome') c.welcome = msg;
    else if (msg.t === 'snap') c.snaps.push(msg);
    else c.errors.push(msg.reason);
  };
  await new Promise<void>((r) => (ws.onopen = () => r()));
  if (hello) ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name }));
  await sleep(150);
  return c;
}

const a = await connect('Anne');
const b = await connect('Bart');
check('two clients are welcomed with a ship each', !!a.welcome && !!b.welcome && a.welcome.entity !== b.welcome.entity && a.welcome.you !== b.welcome.you, `Anne sails entity ${a.welcome?.entity}, Bart ${b.welcome?.entity}`);

// Anne sets full sail and holds the rudder over; Bart does nothing.
const mine = (c: Client, of: Client) => c.last().find((e) => e.id === of.welcome!.entity)!;
const startA = { ...mine(a, a) };
const startB = { ...mine(a, b) };
a.input(1, 1, 3);
await sleep(3000);
const endA = mine(a, a);
const seenByB = mine(b, a);
const moved = Math.hypot(Number(endA.x) - Number(startA.x), Number(endA.y) - Number(startA.y));
const turned = Math.abs(Number(endA.heading) - Number(startA.heading));
check('the server sails a ship from its player\'s input', moved > 4 && turned > 0.3 && endA.sailNotch === 3 && a.snaps[a.snaps.length - 1].ack === 1, `moved ${moved.toFixed(1)} m and turned ${((turned * 180) / Math.PI).toFixed(0)}° in 3 s`);

const lag = Math.hypot(Number(seenByB.x) - Number(endA.x), Number(seenByB.y) - Number(endA.y));
check('the other client sees her move', seenByB.owner === a.welcome!.you && lag < 2, `Bart's view of Anne is ${lag.toFixed(2)} m from her own`);

const stillB = mine(a, b);
check('a ship with no input stays put', Math.hypot(Number(stillB.x) - Number(startB.x), Number(stillB.y) - Number(startB.y)) < 0.01, 'Bart has not moved');

const rate = a.snaps.filter((s) => s.tick > a.snaps[a.snaps.length - 1].tick - 120).length / 2;
check('snapshots arrive at the advertised rate', Math.abs(rate - a.welcome!.snapshotHz) <= 3, `${rate.toFixed(0)} per second (advertised ${a.welcome!.snapshotHz})`);

// The server decides what is possible, whatever a client claims.
a.input(2, 50, 99);
await sleep(400);
const clamped = mine(a, a);
check('impossible controls are clamped', clamped.sailNotch === 3 && Math.abs(Number(clamped.rudder)) <= 1, `asked for sail 99 and rudder 50; got sail ${clamped.sailNotch}, rudder ${clamped.rudder}`);

// Old input is ignored.
a.input(1, 0, 0);
await sleep(300);
check('out-of-date input is ignored', mine(a, a).sailNotch === 3, 'a replayed earlier message changed nothing');

// Someone who never says hello gets nothing; a wrong version is refused.
const mute = await connect('', false);
const old = new WebSocket(`ws://localhost:${PORT}`);
const oldErrors: string[] = [];
old.onmessage = (ev) => { const m = JSON.parse(String(ev.data)); if (m.t === 'error') oldErrors.push(m.reason); };
await new Promise<void>((r) => (old.onopen = () => r()));
old.send(JSON.stringify({ t: 'hello', v: 999, name: 'Old' }));
await sleep(300);
check('clients that do not introduce themselves properly get no world', mute.snaps.length === 0 && oldErrors.length === 1 && server.world.players.size === 2, `silent client: ${mute.snaps.length} snapshots; wrong version: "${oldErrors[0]}"`);
mute.ws.close();
old.close();

// Leaving takes the ship with it.
b.ws.close();
await sleep(300);
check('a player who leaves takes their ship with them', a.last().length === 1 && server.world.players.size === 1, `${a.last().length} ship left in Anne's view`);

// Twenty at once, and a twenty-first turned away.
const crowd = await Promise.all(Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => connect(`P${i}`)));
const extra = await connect('Late');
await sleep(500);
const sees = crowd[0].last().length;
check(`${MAX_PLAYERS} players fit, and the next is turned away`, server.world.players.size === MAX_PLAYERS && sees === MAX_PLAYERS && extra.errors.includes('server full'), `${server.world.players.size} players; each sees ${sees} ships; latecomer: "${extra.errors[0]}"`);
const bytes = JSON.stringify(crowd[0].snaps[crowd[0].snaps.length - 1]).length;
console.log(`     (a ${MAX_PLAYERS}-ship snapshot is ${bytes} bytes as JSON: ${((bytes * a.welcome!.snapshotHz * 8) / 1000).toFixed(0)} kbit/s per client)`);

for (const c of [a, extra, ...crowd]) c.ws.close();
await server.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall server checks passed');
process.exit(failures ? 1 : 0);
