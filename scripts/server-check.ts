// Headless check of the game server: start the real thing, connect real
// WebSocket clients, and play. Uses PostgreSQL when DATABASE_URL is set
// (`npm run test:server:db`), otherwise a store that lives in memory.
import { WebSocketServer } from 'ws';
import { Picture } from '../src/net/changes.ts';
import { Connection } from '../src/net/client.ts';
import { decode, MAX_PLAYERS, PROTOCOL_VERSION } from '../src/net/wire.ts';
import type { ServerMessage, Snapshot, Welcome } from '../src/net/wire.ts';
import type { Command } from '../src/sim/commands.ts';
import type { World } from '../src/sim/game.ts';
import { playerById, stepGame } from '../src/sim/game.ts';
import { earn } from '../src/sim/components/gold.ts';
import { restoreGuns } from '../src/sim/components/guns.ts';
import { def } from '../src/sim/kinds.ts';
import { putIn } from '../src/sim/inventory.ts';
import { seenBy } from './solo.ts';
import type { Viewpoint } from './solo.ts';
import { HOME } from '../src/sim/islands.ts';
import { startServer } from '../server/main.ts';
import { MemoryStore, PostgresStore } from '../server/store.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PORT = 18080;
const usingDb = !!process.env.DATABASE_URL;
const store = usingDb ? new PostgresStore(process.env.DATABASE_URL!) : new MemoryStore();
// Each run uses its own accounts, but they go by the same names, so a database has to be empty to begin with.
const run = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const token = (who: string) => `check-${run}-${who}-0123456789`;
let server = await startServer(PORT, store);
console.log(`(store: ${usingDb ? 'PostgreSQL' : 'memory'})`);

interface Client {
  ws: WebSocket;
  welcome: Welcome | null;
  /** The whole world as put together after each message, and how long each message was. */
  snaps: Snapshot[];
  sizes: number[];
  errors: string[];
  seq: number;
  /** The world as this client last saw it. */
  game(): World & Viewpoint;
  input(i: { turn?: number; aimAt?: unknown }): void;
  cmd(c: Command | Record<string, unknown>): void;
}

async function connect(who: string, hello: Record<string, unknown> | null = {}, port = PORT): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const picture = new Picture();
  const c: Client = {
    ws, welcome: null, snaps: [], sizes: [], errors: [], seq: 0,
    game: () => {
      const snap = c.snaps[c.snaps.length - 1];
      const world = decode(snap);
      return seenBy(world, playerById(world, snap.you)!);
    },
    input: (i) => ws.send(JSON.stringify({ t: 'input', seq: ++c.seq, turn: 0, aimAt: null, ...i })),
    cmd: (cmd) => ws.send(JSON.stringify({ t: 'cmd', cmd })),
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMessage;
    if (msg.t === 'welcome') c.welcome = msg;
    else if (msg.t === 'snap') {
      c.snaps.push(picture.add(msg));
      c.sizes.push(String(ev.data).length);
      if (c.snaps.length > 400) c.snaps.splice(0, 200);
    } else c.errors.push(msg.reason);
  };
  await new Promise<void>((r) => (ws.onopen = () => r()));
  if (hello) ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token: token(who), name: who, ...hello }));
  await sleep(250);
  return c;
}

/** Does a ship lie where ships do at home? */
const atHome = (s: { pos: { x: number; y: number } }) => Math.hypot(s.pos.x - HOME.anchorage.x, s.pos.y - HOME.anchorage.y) < 300;

// --- A server that is restarted under a page ---------------------------------------------
// It waits a good deal, and has servers of its own, so it goes on alongside the checks after it.
const rejoining = (async () => {
  const port = PORT + 3;
  /** Wait for something, for as long as a few tries take. */
  const until = async (done: () => boolean) => { for (let i = 0; i < 50 && !done(); i++) await sleep(100); return done(); };
  /** A server of another version, which turns everyone away. */
  const turning = async (version: number) => {
    const wss = new WebSocketServer({ port });
    wss.on('connection', (ws) => ws.on('message', () => ws.send(JSON.stringify({ t: 'error', reason: `protocol ${version} expected` }))));
    await new Promise<void>((r) => wss.on('listening', () => r()));
    return () => new Promise<void>((r) => { for (const ws of wss.clients) ws.terminate(); wss.close(() => r()); });
  };
  const newer: number[] = [];
  const stopNewer = await turning(PROTOCOL_VERSION + 1);
  const page = new Connection(`ws://localhost:${port}`, token('Rosa'), 'Rosa', (version) => newer.push(version));
  const asked = await until(() => newer.length > 0);
  await stopNewer();
  check('a page that is older than the server is told to load again', asked && newer[0] === PROTOCOL_VERSION + 1 && page.status === 'connecting', `told of version ${newer[0]}`);

  const stopOlder = await turning(PROTOCOL_VERSION - 1);
  const older = await until(() => page.reason.includes('older'));
  const waits = page.status;
  await stopOlder();
  let rosas = await startServer(port, new MemoryStore());
  const joined = await until(() => page.status === 'playing');
  check('a page that is newer than the server waits for it to be restarted, and then joins', older && waits === 'connecting' && joined && rosas.game.players.length === 1, `while it is old: ${waits}; then: ${page.status}`);

  await rosas.close();
  const lost = await until(() => page.status === 'connecting');
  const nothing = page.view(performance.now()) === null;
  rosas = await startServer(port, new MemoryStore());
  const back = await until(() => page.status === 'playing');
  const her = rosas.game.players[0];
  const sees = !!back && playerById(page.view(performance.now())!, page.you)?.name === 'Rosa';
  page.command({ c: 'sail', d: 1 });
  page.input({ turn: 1 }, performance.now() + 10_000);
  const heard = await until(() => her.ship.sails.notch === 1 && her.input.turn === 1);
  check('a page whose server is restarted joins the new world by itself, and is heard there', lost && nothing && back && sees && heard, `lost it: ${lost}; joined again: ${back}; heard: ${heard}`);

  const elsewhere = await connect('Rosa', {}, port);
  await until(() => page.status === 'closed');
  await sleep(1500);
  check('a page that is signed in elsewhere does not fight for its place', page.status === 'closed' && rosas.game.players.length === 1 && elsewhere.errors.length === 0, `${page.status}: ${page.reason}`);
  elsewhere.ws.close();
  await rosas.close();
})();

// --- Joining ---------------------------------------------------------------------
const a = await connect('Anne');
const b = await connect('Bart');
{
  const g = a.game();
  const me = g.local;
  const him = g.players.find((p) => p.name === 'Bart')!;
  check('two players join the same world, each with a ship at anchor at home', g.players.length === 2 && me.name === 'Anne' && !!him && me.ship !== him.ship && atHome(me.ship) && atHome(him.ship) && Math.hypot(me.ship.pos.x - him.ship.pos.x, me.ship.pos.y - him.ship.pos.y) > 45, `their ships ${Math.hypot(me.ship.pos.x - him.ship.pos.x, me.ship.pos.y - him.ship.pos.y).toFixed(0)} m apart; ${g.ships.length} ships in sight`);
}

// --- Names ------------------------------------------------------------------------
{
  const cleo = await connect('Cleo', { name: ' aNNe ' });
  const blank = await connect('Cleo', { name: ' -!- ' });
  check('a name somebody has is refused, whatever its capitals, and so is one with nothing in it', cleo.errors[0] === 'name taken' && blank.errors[0] === 'no name' && server.game.players.length === 2, `"${cleo.errors[0]}"; "${blank.errors[0]}"`);
  const both = await Promise.all([connect('Dan', { name: 'Élan' }), connect('Eve', { name: 'élan' })]);
  check('of two who ask for a name at the same moment, one gets it', both.filter((c) => c.welcome).length === 1 && both.filter((c) => c.errors[0] === 'name taken').length === 1, both.map((c) => c.welcome?.name ?? c.errors[0]).join(', '));
  const first = await connect('Cleo');
  const second = await connect('Cleo', { name: 'Cleopatra' });
  const other = await connect('Finn', { name: 'Cleo' });
  check('a player can join under another name, and the one they had is free', second.welcome?.name === 'Cleopatra' && second.game().local.name === 'Cleopatra' && other.welcome?.name === 'Cleo', `${second.welcome?.name}, ${other.welcome?.name ?? other.errors[0]}`);

  // The page's own end of it: it waits for a name, is refused one, and joins with the next.
  const page = new Connection(`ws://localhost:${PORT}`, token('Gail'), '', () => {});
  const waits = page.status;
  page.join('Anne');
  await sleep(300);
  const refused = `${page.status}: ${page.reason}`;
  page.join('Gail');
  await sleep(400);
  check('a page with no name waits for one, asks again if it is taken, and then joins', waits === 'naming' && refused === 'naming: Somebody already has that name' && page.status === 'playing' && server.game.players.some((p) => p.name === 'Gail'), `${waits}; ${refused}; ${page.status}`);
  // Signing in as Gail from elsewhere is what makes the page let go.
  const gail = await connect('Gail');
  for (const c of [cleo, blank, ...both, first, second, other, gail]) c.ws.close();
  await sleep(200);
}

// --- Fitting a gun: a command, checked by the server, and seen by everyone ---------------
{
  const hers = a.game().player.id;
  // A gun is paid for in gold, and a player joins with none: Anne is given the price of a light cannon and no more.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  earn(anne.ship, 50);
  // Bart asks for a gun on Anne's ship, and Anne for one too big, one that is not a gun, and one where she has no mount.
  b.cmd({ c: 'fit', ship: hers, mount: 1, gun: 'light-cannon' });
  a.cmd({ c: 'fit', ship: hers, mount: 2, gun: 'heavy-cannon' });
  a.cmd({ c: 'fit', ship: hers, mount: 2, gun: 'constructor' });
  a.cmd({ c: 'fit', ship: hers, mount: 99, gun: 'light-cannon' });
  a.cmd({ c: 'buy', sort: 'gun', item: 'light-cannon', n: 1 });
  a.cmd({ c: 'fit', ship: hers, mount: 0, gun: 'light-cannon' });
  await sleep(300);
  const mine = a.game().player.guns.mounts.map((gun) => gun.gun).join(' ');
  const his = b.game().ships.find((ship) => ship.id === hers)?.guns.mounts.map((gun) => gun.gun).join(' ');
  check('a player fits a gun to their own ship and pays for it in gold, the other sees it, and nothing else asked for is done', mine === 'light-cannon cannon cannon cannon cannon cannon cannon cannon' && his === mine && anne.ship.gold === 0, `Anne's guns: ${mine}; as Bart sees them: ${his}; ${anne.ship.gold} gold left of 50`);
}

// --- Fitting a part: a command, checked by the server, and seen by everyone ---------------
{
  const hers = a.game().player.id;
  // Anne is given the price of one part and no more.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  earn(anne.ship, 150);
  // Bart asks for a part on Anne's ship, and Anne for a rudder as her sails, for a part in a slot there is not, and then for a rudder. The sails she asks for last she can no longer pay for.
  b.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'fine' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'balanced' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'constructor', part: 'fine' });
  a.cmd({ c: 'buy', sort: 'rudder', item: 'balanced', n: 1 });
  a.cmd({ c: 'buy', sort: 'cloth', item: 'fine', n: 1 });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'rudder', part: 'balanced' });
  a.cmd({ c: 'fit-part', ship: hers, slot: 'cloth', part: 'fine' });
  await sleep(300);
  const mine = JSON.stringify(a.game().player.sails.fitted);
  const his = JSON.stringify(b.game().ships.find((ship) => ship.id === hers)?.sails.fitted);
  check('a player fits a part to their own ship and pays for it in gold, the other sees it, and nothing else asked for is done', mine === '{"cloth":"canvas","rudder":"balanced"}' && his === mine && anne.ship.gold === 0 && a.game().local.ship.gold === 0, `Anne's parts: ${mine}; as Bart sees them: ${his}; ${anne.ship.gold} gold left of 150`);
}

// --- The dearest ship there is: bought over a real connection ---
{
  const d = await connect('Dora');
  earn(server.game.players.find((p) => p.name === 'Dora')!.ship, 5000);
  d.cmd({ c: 'buy-ship', kind: 'galleass' });
  await sleep(300);
  const { kind, guns } = d.game().player;
  const left = d.game().local.ship.gold;
  check('a player with 5000 gold buys the galleass and is in her, with all her batteries', kind === 'galleass' && guns.mounts.length === 21 && guns.mounts.every((m) => m.gun) && left === 0, `Dora's ship: ${kind}, ${guns.mounts.length} guns; ${left} gold left`);
  d.ws.close();
  await sleep(100);
}

// --- Changing a ship for another kind: a command, checked by the server, and seen by everyone ---
{
  // This is a third player, so that Anne and Bart keep their brigs for the checks that follow.
  const c = await connect('Cass');
  const hers = c.game().player.id;
  const cass = server.game.players.find((p) => p.name === 'Cass')!;
  earn(cass.ship, 1000);
  // Cass asks for a kind she cannot pay for, the kind she has, and what is not a kind.
  c.cmd({ c: 'buy-ship', kind: 'galleon' });
  c.cmd({ c: 'buy-ship', kind: 'brig' });
  c.cmd({ c: 'buy-ship', kind: 'constructor' });
  await sleep(300);
  const refused = c.game().player.kind === 'brig' && cass.ship.gold === 1000;
  c.cmd({ c: 'buy-ship', kind: 'reaver' });
  await sleep(300);
  const mine = c.game().player;
  const his = b.game().ships.find((ship) => ship.id === hers);
  check('a player buys a ship and pays for it in gold, the other sees her and her guns, and nothing else asked for is done', refused && mine.id === hers && mine.kind === 'reaver' && mine.guns.mounts.length === 10 && his?.kind === 'reaver' && his.guns.mounts.length === 10 && c.game().local.ship.gold === 0 && cass.ship.gold === 0, `Cass's ship: a ${mine.kind} with ${mine.guns.mounts.length} guns; as Bart sees her: a ${his?.kind} with ${his?.guns.mounts.length}; ${cass.ship.gold} gold left of 1000`);
  // The brig is laid up: Cass is told of her, can have her bettered, and has her still after signing in again. Bart is told nothing.
  const laidUp = () => c.game().local.laidUp;
  earn(cass.ship, 150);
  c.cmd({ c: 'buy', sort: 'cloth', item: 'fine', n: 1 });
  c.cmd({ c: 'fit-part', ship: laidUp()[0]?.id ?? 0, slot: 'cloth', part: 'fine' });
  await sleep(300);
  const [brig] = laidUp();
  const told = b.game().players.find((p) => p.name === 'Cass')!.laidUp.length;
  c.ws.close();
  await sleep(200);
  const again = await connect('Cass');
  const [kept] = again.game().local.laidUp;
  check('a ship that is laid up is seen by her owner alone, can be bettered, and is saved', brig?.kind === 'brig' && brig.sails.fitted.cloth === 'fine' && told === 0 && kept?.kind === 'brig' && kept.sails.fitted.cloth === 'fine' && again.game().player.kind === 'reaver', `laid up: a ${brig?.kind} with ${brig?.sails.fitted.cloth} sails; Bart is told of ${told}; after signing in again: a ${kept?.kind} with ${kept?.sails.fitted.cloth} sails, and sailing a ${again.game().player.kind}`);
  again.ws.close();
  await sleep(200);
}

// --- Sailing: by controls and commands ----------------------------------------------
{
  // Make sail, steer.
  for (let i = 0; i < 3; i++) a.cmd({ c: 'sail', d: 1 });
  const from = { ...a.game().player.pos };
  a.input({ turn: 1 });
  await sleep(4000);
  const g = a.game();
  const moved = Math.hypot(g.player.pos.x - from.x, g.player.pos.y - from.y);
  const seen = b.game().players.find((p) => p.name === 'Anne')!.ship;
  check('makes sail and steers; the other player watches her go', moved > 5 && g.player.sails.notch === 3 && Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y) < 3, `moved ${moved.toFixed(1)} m in 4 s; Bart sees her within ${Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y).toFixed(2)} m of where she sees herself`);
  check('Bart, doing nothing, has not moved', atHome(b.game().player), 'his ship still at anchor');
}

// --- Gunnery reaches other clients as events ------------------------------------------
{
  const before = b.snaps.length;
  // A point 60 m off each beam, whichever way she is heading: one side's guns bear on each.
  const her = a.game().player;
  const beam = { x: -Math.sin(her.heading) * 60, y: Math.cos(her.heading) * 60 };
  a.cmd({ c: 'fire', x: her.pos.x - beam.x, y: her.pos.y - beam.y });
  await sleep(100);
  a.cmd({ c: 'fire', x: her.pos.x + beam.x, y: her.pos.y + beam.y });
  await sleep(600);
  const shots = b.snaps.slice(before).flatMap((s) => s.events).filter((e) => e.type === 'fire').length;
  check('a broadside is seen and heard by the other player', shots >= 4, `${shots} guns reported to Bart`);
}

// --- The point turrets follow ------------------------------------------------------------
{
  const held = () => server.game.players.find((p) => p.name === 'Anne')!.input.aimAt;
  a.input({ aimAt: { x: 12.5, y: -40 } });
  await sleep(100);
  const good = held();
  a.input({ aimAt: 'nonsense' });
  await sleep(100);
  const bad = a.snaps.length;
  a.input({});
  await sleep(200);
  check('the point her turrets are to follow reaches the server, and nonsense in its place does no harm', good?.x === 12.5 && good.y === -40 && held() === undefined && a.snaps.length > bad, `held: ${JSON.stringify(good)}; then none: ${held() === undefined}; snapshots still arriving: ${a.snaps.length > bad}`);
}

// --- Leaving the helm and taking it again --------------------------------------------------
{
  const { id } = a.game().player;
  a.cmd({ c: 'helm', ship: null });
  await sleep(150);
  const commanding = a.game().local.ship === null && a.game().ships.some((s) => s.id === id);
  a.cmd({ c: 'helm', ship: id });
  await sleep(150);
  check('a client can leave the helm and take it again', commanding && a.game().player?.id === id, `at no helm: ${commanding}; back at hers: ${a.game().player?.id === id}`);
}

// --- What a client may and may not do ---------------------------------------------------
{
  const before = b.game().player;
  const { notch } = before.sails;
  b.cmd({ c: 'nonsense' });
  // The commands of things that are gone from the game are nonsense too.
  b.cmd({ c: 'interact' });
  b.cmd({ c: 'order', unit: a.game().player.id, order: { do: 'move', x: 0, y: 0 } });
  b.cmd({ c: 'teleport', x: before.pos.x, y: before.pos.y + 300 });
  b.cmd({ c: 'fire', x: 'here', y: null });
  b.ws.send('not json at all');
  b.input({ turn: 99 });
  await sleep(300);
  const { player } = b.game();
  check('commands that are not allowed, or make no sense, change nothing', player.sails.notch === notch && player.sails.rudder <= 1 && atHome(player) && Math.hypot(player.pos.x - before.pos.x, player.pos.y - before.pos.y) < 5 && player.guns.mounts.every((gun) => gun.reload === 0) && b.errors.includes('not JSON'), `sail still ${player.sails.notch}; rudder at ${player.sails.rudder.toFixed(2)} after asking for 99; ${Math.hypot(player.pos.x - before.pos.x, player.pos.y - before.pos.y).toFixed(1)} m from where he was`);
  b.input({});
}

// --- Saving and coming back ------------------------------------------------------------------
{
  const g = a.game();
  const where = { x: g.player.pos.x, y: g.player.pos.y };
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  // She comes by some gold, which she and everyone else are told of.
  earn(anne.ship, 150);
  await sleep(200);
  const hisView = b.game().players.find((p) => p.name === 'Anne')?.ship?.gold;
  check('what gold a ship carries is told to her owner, and to everyone else', a.game().local.ship.gold === 150 && hisView === 150, `Anne sees ${a.game().local.ship.gold} gold; Bart sees her with ${hisView}`);
  // She has an RPG in her inventory, which she is told of and nobody else is.
  putIn(anne.inventory, 'gun', 'rpg');
  await sleep(200);
  const hers = a.game().local.inventory.gun.rpg;
  const his = b.game().players.find((p) => p.name === 'Anne')!.inventory.gun.rpg;
  check('a player is told what is in their own inventory, and nobody else is', hers === 1 && his === undefined, `Anne sees ${hers} RPG; Bart sees her with ${his ?? 'none'}`);
  // One mount is left empty, and a bronze gun stands on another.
  restoreGuns(anne.ship.guns, def(anne.ship, 'guns'), ['light-cannon', null, 'bronze-light-cannon']);
  anne.ship.health.hp = 63;
  a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 });
  a.input({});
  await sleep(200);
  a.ws.close();
  await sleep(300);
  check('a player who leaves takes their ship with them', b.game().players.length === 1 && !b.game().ships.some((ship) => ship.id === anne.ship.id), `${b.game().players.length} player left in Bart's view`);

  // The whole server goes down and comes back.
  b.ws.close();
  await server.close();
  server = await startServer(PORT, store);
  const a2 = await connect('Anne');
  const g2 = a2.game();
  const drift = Math.hypot(g2.player.pos.x - where.x, g2.player.pos.y - where.y);
  check('after a server restart she is where she left off, in the same ship, as hurt as she was', drift < 15 && g2.player.kind === 'brig' && g2.player.health.hp === 63 && g2.ships.filter((s) => s.owner === g2.local.id).length === 1, `${drift.toFixed(1)} m from where she was seen last; a ${g2.player.kind} with ${g2.player.health.hp} health`);
  check('but her gold is not saved: a restart is a new match', g2.local.ship.gold === 0 && server.game.players[0].ship.gold === 0, `${g2.local.ship.gold} gold after the restart`);
  const guns = g2.player.guns.mounts.map((gun) => gun.gun ?? 'empty').join(' ');
  check('and her guns are on their mounts, and an empty mount is still empty', guns === 'light-cannon empty bronze-light-cannon cannon cannon cannon cannon cannon', guns);
  check('and her inventory is as it was', g2.local.inventory.gun.rpg === 1 && server.game.players[0].inventory.gun.rpg === 1, JSON.stringify(g2.local.inventory));
  check('and the rudder she had fitted is still fitted', JSON.stringify(g2.player.sails.fitted) === '{"cloth":"canvas","rudder":"balanced"}', JSON.stringify(g2.player.sails.fitted));

  // Signing in twice: the newer connection takes over.
  const a3 = await connect('Anne');
  await sleep(200);
  check('signing in again takes over from the old connection', a2.errors.includes('signed in elsewhere') && server.game.players.length === 1 && !!a3.welcome, `old connection told: "${a2.errors[0]}"; ${server.game.players.length} player in the world`);
  a3.ws.close();
}

// --- The door ---------------------------------------------------------------------------------
{
  const mute = await connect('Mute', null);
  const old = await connect('Old', { v: 1 });
  const weak = await connect('Weak', { token: 'short' });
  check('no world without a proper hello', mute.snaps.length === 0 && old.errors[0]?.startsWith('protocol') && weak.errors[0] === 'bad token', `silent: ${mute.snaps.length} snapshots; old version: "${old.errors[0]}"; short token: "${weak.errors[0]}"`);
  for (const c of [mute, old, weak]) c.ws.close();
  await sleep(200);

  const crowd: Client[] = [];
  for (let i = 0; i < MAX_PLAYERS; i++) crowd.push(await connect(`P${i}`));
  const extra = await connect('Late');
  await sleep(500);
  const g = crowd[0].game();
  const apart = g.players.every((p) => g.players.every((q) => p === q || Math.hypot(p.ship.pos.x - q.ship.pos.x, p.ship.pos.y - q.ship.pos.y) > 15));
  check(`${MAX_PLAYERS} players fit, each ship in its own place, and the next is turned away`, server.game.players.length === MAX_PLAYERS && g.players.length === MAX_PLAYERS && apart && extra.errors.includes('server full'), `${g.players.length} players; latecomer: "${extra.errors[0]}"`);
  const last = crowd[0].sizes.slice(-20);
  const bytes = last.reduce((sum, n) => sum + n, 0) / last.length;
  console.log(`     (a snapshot with ${MAX_PLAYERS} players is ${(bytes / 1024).toFixed(1)} KB: about ${((bytes * 20 * 8) / 1e6).toFixed(1)} Mbit/s per client, uncompressed)`);
  // How long the rules take over one step, with everyone in: the budget is 16.7 ms.
  const steps = 600;
  const began = performance.now();
  for (let i = 0; i < steps; i++) stepGame(server.game, 1 / 60);
  const each = (performance.now() - began) / steps;
  console.log(`     (a step of the world with ${MAX_PLAYERS} players and ${server.game.entities.length} entities takes ${each.toFixed(3)} ms of the 16.7 it has)`);
  for (const c of [extra, ...crowd]) c.ws.close();
}

// --- An error in the rules ---------------------------------------------------------
{
  const kept = new MemoryStore();
  let stopped = false;
  const doomed = await startServer(PORT + 1, kept, () => { stopped = true; });
  const dora = await connect('Dora', {}, PORT + 1);
  // Something the rules cannot step: the next tick throws.
  (doomed.game.entities as unknown[]).push({ id: -1, kind: 'cannonball', pos: { x: 0, y: 0 }, motion: { vx: 0, vy: 0 }, get cannonball() { throw new Error('something the rules cannot step'); } });
  const said: unknown[] = [];
  const error = console.error;
  console.error = (...args) => said.push(args);
  await sleep(200);
  console.error = error;
  const at = doomed.game.time;
  await sleep(100);
  const saved = (await kept.account(token('Dora'), 'Dora'))!.state;
  check('an error in the rules stops the world, saves whoever is in it, and says so', stopped && doomed.game.time === at && saved?.ship.cls === 'Brig' && said.length === 1, `stopped: ${stopped}; the clock stood still: ${doomed.game.time === at}; saved: ${saved?.ship.cls === 'Brig'}; ${said.length} error reported`);
  dora.ws.close();
  doomed.game.entities.pop();
  await doomed.close();
}

// --- Saves in a form that is no longer written -----------------------------------------
{
  const old = new MemoryStore();
  const account = (await old.account(token('Olga'), 'Olga'))!;
  await old.savePlayer(account.id, { kills: 2, cls: 'Sloop', ship: { x: 0, y: 0, heading: 1, hp: 30, hold: { rum: 2 } }, character: { x: 0, y: 0, hp: 64 } });
  // Another, in the form from when a player had several ships and a body of their own.
  const pia = (await old.account(token('Pia'), 'Pia'))!;
  await old.savePlayer(pia.id, { kills: 5, ships: [{ cls: 'Sloop', x: 0, y: 0, heading: 1, hp: 30 }], current: 0, person: { x: 0, y: 0, heading: 1, hp: 64, pack: {}, place: { at: 'helm' } } });
  const again = await startServer(PORT + 2, old);
  const olga = await connect('Olga', {}, PORT + 2);
  const piaSees = await connect('Pia', {}, PORT + 2);
  const afresh = [olga, piaSees].map((c) => c.game()).every((g) => g.local.kills === 0 && g.player.kind === 'brig' && atHome(g.player));
  check('a player saved in a form no longer read starts afresh', afresh, `both in a new brig at home, with no kills: ${afresh}`);
  olga.ws.close();
  piaSees.ws.close();
  await again.close();
}

await rejoining;
await sleep(200);
await server.close();
await store.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall server checks passed');
process.exit(failures ? 1 : 0);
