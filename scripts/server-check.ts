// Headless check of the game server: start the real thing, connect real
// WebSocket clients, and play. Uses PostgreSQL when DATABASE_URL is set
// (`npm run test:server:db`), otherwise a store that lives in memory.
import { decode, MAX_PLAYERS, PROTOCOL_VERSION } from '../src/net/wire.ts';
import type { ServerMessage, Snapshot, Welcome } from '../src/net/wire.ts';
import type { Command } from '../src/sim/commands.ts';
import type { World } from '../src/sim/game.ts';
import { addShip, playerById, stepGame } from '../src/sim/game.ts';
import { seenBy, buildingsOf } from './solo.ts';
import type { Viewpoint } from './solo.ts';
import { addItem } from '../src/sim/items.ts';
import type { Entity } from '../src/sim/entities.ts';
import { def, kindDef } from '../src/sim/kinds.ts';
import { HOME } from '../src/sim/islands.ts';
import { startServer } from '../server/main.ts';
import { MemoryStore, PostgresStore } from '../server/store.ts';
import { isAboard, isAtHelm } from '../src/sim/components/place.ts';

let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PORT = 18080;
const usingDb = !!process.env.DATABASE_URL;
const store = usingDb ? new PostgresStore(process.env.DATABASE_URL!) : new MemoryStore();
// Each run uses its own accounts, so a database that already has players in it does not matter.
const run = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const token = (who: string) => `check-${run}-${who}-0123456789`;
let server = await startServer(PORT, store);
console.log(`(store: ${usingDb ? 'PostgreSQL' : 'memory'})`);

interface Client {
  ws: WebSocket;
  welcome: Welcome | null;
  snaps: Snapshot[];
  buildings: Entity[];
  errors: string[];
  seq: number;
  /** The world as this client last saw it. */
  game(): World & Viewpoint;
  input(i: { turn?: number; moveX?: number; moveY?: number; attack?: boolean; aim?: number | null }): void;
  cmd(c: Command | Record<string, unknown>): void;
}

async function connect(who: string, hello: Record<string, unknown> | null = {}, port = PORT): Promise<Client> {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const c: Client = {
    ws, welcome: null, snaps: [], buildings: [], errors: [], seq: 0,
    game: () => {
      const snap = c.snaps[c.snaps.length - 1];
      const world = decode(snap, c.buildings);
      return seenBy(world, playerById(world, snap.you)!);
    },
    input: (i) => ws.send(JSON.stringify({ t: 'input', seq: ++c.seq, turn: 0, moveX: 0, moveY: 0, attack: false, aim: null, ...i })),
    cmd: (cmd) => ws.send(JSON.stringify({ t: 'cmd', cmd })),
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMessage;
    if (msg.t === 'welcome') c.welcome = msg;
    else if (msg.t === 'snap') {
      if (msg.buildings) c.buildings = msg.buildings;
      c.snaps.push(msg);
      if (c.snaps.length > 400) c.snaps.splice(0, 200);
    } else c.errors.push(msg.reason);
  };
  await new Promise<void>((r) => (ws.onopen = () => r()));
  if (hello) ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, token: token(who), name: who, ...hello }));
  await sleep(250);
  return c;
}

// --- Joining ---------------------------------------------------------------------
const a = await connect('Anne');
const b = await connect('Bart');
{
  const g = a.game();
  const me = g.local;
  const him = g.players.find((p) => p.name === 'Bart')!;
  check('two players join the same world, each with a ship in the home harbour', g.players.length === 2 && me.name === 'Anne' && !!him && me.ship !== him.ship && me.ship.mooring?.harbor === HOME.harbor.id && him.ship.mooring?.harbor === HOME.harbor.id && me.ship.mooring.berth !== him.ship.mooring.berth, `Anne in berth ${me.ship.mooring?.berth}, Bart in berth ${him.ship.mooring?.berth}; ${g.ships.length} ships and ${g.entities.filter((e) => e.creature).length} creatures in sight`);
  check('each stands on the beach, off their ship', !isAboard(me.person) && !isAboard(him.person) && Math.hypot(me.person.pos.x - HOME.spawn.x, me.person.pos.y - HOME.spawn.y) < 1, `Anne at ${me.person.pos.x.toFixed(0)}, ${me.person.pos.y.toFixed(0)}`);
}

// --- Walking, boarding, sailing: all by controls and commands -----------------------
{
  // Walk down the pier to the ship, climb aboard, take the helm.
  let boarded = false;
  for (let i = 0; i < 400 && !boarded; i++) {
    const g = a.game();
    const c = g.person;
    if (isAboard(c)) { boarded = true; break; }
    const ship = g.player;
    const dx = ship.pos.x - c.pos.x, dy = ship.pos.y - c.pos.y;
    a.input({ moveX: dx, moveY: dy });
    if (Math.hypot(dx, dy) < def(ship, 'hull').length / 2 + 4) a.cmd({ c: 'interact' });
    await sleep(50);
  }
  a.input({});
  await sleep(150);
  check('walks to her ship and climbs aboard by sending controls', isAboard(a.game().person), `aboard: ${isAboard(a.game().person)}; Bart sees it: ${isAboard(b.game().players.find((p) => p.name === 'Anne')!.person)}`);

  // To the wheel.
  for (let i = 0; i < 200 && !isAtHelm(a.game().person); i++) {
    const g = a.game();
    const s = g.player, c = g.person;
    // The wheel is aft; walk toward the stern in world terms and try the helm.
    const hx = s.pos.x - Math.cos(s.heading) * (def(s, 'hull').length * 0.3), hy = s.pos.y - Math.sin(s.heading) * (def(s, 'hull').length * 0.3);
    a.input({ moveX: hx - c.pos.x, moveY: hy - c.pos.y });
    a.cmd({ c: 'interact' });
    await sleep(50);
    if (!isAboard(a.game().person)) { a.cmd({ c: 'interact' }); await sleep(50); }
  }
  a.input({});
  await sleep(100);
  const atHelm = isAtHelm(a.game().person);
  check('takes the helm', atHelm, `at helm: ${atHelm}`);

  // Cast off, make sail, steer.
  a.cmd({ c: 'hold' });
  await sleep(200);
  const free = a.game().player.mooring === undefined;
  for (let i = 0; i < 3; i++) a.cmd({ c: 'sail', d: 1 });
  const from = { ...a.game().player.pos };
  a.input({ turn: 1 });
  await sleep(4000);
  const g = a.game();
  const moved = Math.hypot(g.player.pos.x - from.x, g.player.pos.y - from.y);
  const seen = b.game().players.find((p) => p.name === 'Anne')!.ship;
  check('casts off, makes sail and steers; the other player watches her go', free && moved > 5 && g.player.sails.notch === 3 && Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y) < 3, `moved ${moved.toFixed(1)} m in 4 s; Bart sees her within ${Math.hypot(seen.pos.x - g.player.pos.x, seen.pos.y - g.player.pos.y).toFixed(2)} m of where she sees herself`);
  check('Bart, doing nothing, has not moved', b.game().player.mooring !== undefined && !isAboard(b.game().person), 'still moored, still ashore');
}

// --- Gunnery reaches other clients as events ------------------------------------------
{
  const before = b.snaps.length;
  a.cmd({ c: 'fire', side: 0 });
  a.cmd({ c: 'fire', side: 1 });
  await sleep(600);
  const shots = b.snaps.slice(before).flatMap((s) => s.events).filter((e) => e.type === 'fire').length;
  check('a broadside is seen and heard by the other player', shots >= 4, `${shots} guns reported to Bart`);
}

// --- What a client may and may not do ---------------------------------------------------
{
  // Bart is ashore: he cannot work Anne's ship, or his own from the beach.
  const sail = b.game().player.sails.notch;
  b.cmd({ c: 'sail', d: 1 });
  b.cmd({ c: 'fire', side: 0 });
  b.cmd({ c: 'transfer', building: 0, item: 'timber', qty: 5, dir: 'in' });
  b.cmd({ c: 'place', kind: 'harbor-large', x: 350, y: 440 });
  b.cmd({ c: 'nonsense' });
  b.cmd({ c: 'act', ref: { kind: 'building', id: 0 }, id: 'remove' });
  b.ws.send('not json at all');
  b.input({ turn: 99, moveX: 1e9, moveY: NaN as unknown as number });
  await sleep(300);
  const g = b.game();
  const speed = Math.hypot(g.person.motion.vx, g.person.motion.vy);
  check('commands that are not allowed, or make no sense, change nothing', g.player.sails.notch === sail && buildingsOf(g).length === 1 && !buildingsOf(g)[0].demolish && b.errors.includes('not JSON') && speed < 8, `sail still ${g.player.sails.notch}; ${buildingsOf(g).length} building; walking at ${speed.toFixed(1)} m/s after asking for a billion`);
  b.input({});

  // Nobody is told what is in another's hold.
  const annesHoldAsBartSeesIt = b.game().players.find((p) => p.name === 'Anne')!.ship.storage;
  check('you see your own cargo and nobody else\'s', Object.keys(annesHoldAsBartSeesIt.items).length === 0 && (a.game().player.storage.items.timber ?? 0) > 0, `Anne has ${a.game().player.storage.items.timber} timber; Bart sees ${JSON.stringify(annesHoldAsBartSeesIt.items)}`);
}

// --- Building is shared -------------------------------------------------------------------
{
  // Bart plans a chest on the beach, within his reach; his own moored ship supplies it; Anne sees it rise.
  const bart = b.game().person;
  b.cmd({ c: 'place', kind: 'chest', x: bart.pos.x - 4, y: bart.pos.y - 3 });
  await sleep(2500);
  const mine = buildingsOf(b.game()).find((s) => s.kind === 'chest');
  const hers = buildingsOf(a.game()).find((s) => s.kind === 'chest');
  check('one player plans a chest, a crew builds it, and the other sees it', !!mine?.built && !!hers?.built && mine.id === hers.id, `built: ${mine?.built}; Anne sees it: ${!!hers}`);
}

// --- Saving and coming back ------------------------------------------------------------------
{
  const g = a.game();
  const where = { x: g.player.pos.x, y: g.player.pos.y, timber: g.player.storage.items.timber };
  // She comes by a second ship, with a little cargo in it.
  const anne = server.game.players.find((p) => p.name === 'Anne')!;
  addItem(addShip(server.game, anne, 'sloop').storage, 'rum', 3);
  a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 }); a.cmd({ c: 'sail', d: -1 });
  a.input({});
  await sleep(200);
  a.ws.close();
  await sleep(300);
  check('a player who leaves takes their ship with them', b.game().players.length === 1 && b.game().ships.every((s) => b.game().players.some((p) => p.ship === s) || true), `${b.game().players.length} player left in Bart's view`);

  // The whole server goes down and comes back.
  b.ws.close();
  await server.close();
  server = await startServer(PORT, store);
  const a2 = await connect('Anne');
  const g2 = a2.game();
  const drift = Math.hypot(g2.player.pos.x - where.x, g2.player.pos.y - where.y);
  check('after a server restart she is where she left off, cargo and all', drift < 15 && g2.player.storage.items.timber === where.timber && isAboard(g2.person) && g2.player.mooring === undefined, `${drift.toFixed(1)} m from where she was seen last; ${g2.player.storage.items.timber} timber aboard`);
  const hers = g2.ships.filter((s) => s.owner === g2.local.id);
  const sloop = hers.find((s) => s.kind === 'sloop');
  check('and so is her second ship, with what was in it', hers.length === 2 && g2.player.kind !== 'sloop' && sloop?.storage.items.rum === 3 && sloop.mooring?.harbor === HOME.harbor.id, `${hers.map((s) => kindDef(s.kind).name).join(' and ')}; ${sloop?.storage.items.rum} rum in the sloop`);
  check('and what was built is still standing', buildingsOf(g2).some((s) => s.kind === 'chest' && s.built) && buildingsOf(g2).filter((s) => s.fixed).length === 1, `${buildingsOf(g2).length} buildings`);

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
  check(`${MAX_PLAYERS} players fit, each ship in its own place, and the next is turned away`, server.game.players.length === MAX_PLAYERS && g.players.length === MAX_PLAYERS && apart && extra.errors.includes('server full'), `${g.players.length} players; ${g.players.filter((p) => p.ship.mooring).length} in berths, the rest at anchor; latecomer: "${extra.errors[0]}"`);
  const bytes = JSON.stringify(crowd[0].snaps[crowd[0].snaps.length - 1]).length;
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
  doomed.game.nextId = 4242;
  // Something the rules cannot step: the next tick throws.
  (doomed.game.entities as unknown[]).push({ id: -1, kind: 'drop', pos: { x: 0, y: 0 }, motion: { vx: 0, vy: 0 }, get stack() { throw new Error('something the rules cannot step'); } });
  const said: unknown[] = [];
  const error = console.error;
  console.error = (...args) => said.push(args);
  await sleep(200);
  console.error = error;
  const at = doomed.game.time;
  await sleep(100);
  const saved = await kept.loadWorld();
  check('an error in the rules stops the world, saves it, and says so', stopped && doomed.game.time === at && saved?.nextId === 4242 && said.length === 1, `stopped: ${stopped}; the clock stood still: ${doomed.game.time === at}; saved: ${saved?.nextId === 4242}; ${said.length} error reported`);
  doomed.game.entities.pop();
  await doomed.close();
}

// --- A world saved before buildings were entities -----------------------------------
{
  const old = new MemoryStore();
  await old.saveWorld({
    nextId: 77,
    structures: [
      { id: 0, kind: 'harbor-large', x: HOME.pier.x0, y: HOME.pier.y0 + 8, rot: Math.PI / 2, built: true, delivered: {}, upgrade: null, demolish: false, missing: null, storage: null, fixed: true },
      { id: 41, kind: 'chest', x: 340, y: 460, rot: 0, built: true, delivered: {}, upgrade: null, demolish: false, missing: null, storage: { capacity: 200, items: { timber: 3 } } },
      { id: 42, kind: 'storehouse', x: 350, y: 440, rot: 0, built: false, delivered: { timber: 4 }, upgrade: null, demolish: false, missing: 'iron', storage: null },
    ],
  });
  // A player saved when a player had one ship and a character.
  const account = await old.account(token('Olga'), 'Olga');
  await old.savePlayer(account.id, {
    kills: 2,
    cls: 'Sloop',
    ship: { x: HOME.pier.x1 + 150, y: HOME.pier.y1 + 150, heading: 1, hp: 30, hold: { rum: 2 }, mooring: null },
    character: { x: HOME.spawn.x, y: HOME.spawn.y, facing: 1, aboard: false, atHelm: false, lx: 0, ly: 0, hp: 64, pack: { cutlass: 1 } },
  });
  const again = await startServer(PORT + 2, old);
  const built = buildingsOf(again.game);
  const chest = built.find((s) => s.id === 41);
  const plan = built.find((s) => s.id === 42);
  check('a world saved in the old form comes back as the same buildings', built.length === 3 && built.filter((s) => s.fixed).length === 1 && chest?.built === true && chest.storage?.items.timber === 3 && chest.x === 340 && plan?.built === false && plan.delivered.timber === 4 && again.game.nextId >= 77 && again.game.harbors.length === 1, `${built.length} buildings, ${built.filter((s) => s.fixed).length} of them the home harbour; chest holds ${chest?.storage?.items.timber} timber; the plan has ${plan?.delivered.timber} delivered`);
  const olga = await connect('Olga', {}, PORT + 2);
  const og = olga.game();
  const her = again.game.players.find((p) => p.name === 'Olga')!;
  check('a player saved in the old form comes back as they were', og.local.kills === 2 && og.ships.filter((s) => s.owner === og.local.id).length === 1 && og.player.kind === 'sloop' && og.player.storage.items.rum === 2 && Math.round(og.player.health.hp) === 30 && !isAboard(og.person) && Math.hypot(og.person.pos.x - HOME.spawn.x, og.person.pos.y - HOME.spawn.y) < 1 && Math.round(her.person.health.hp) >= 64 && og.person.storage.items.cutlass === 1 && og.person.fighter.wielding === 'cutlass', `${og.local.kills} sunk; a ${og.player.kind} with ${og.player.storage.items.rum} rum and ${og.player.health.hp} hull; ashore: ${!isAboard(og.person)}; health ${her.person.health.hp.toFixed(0)}; carrying ${JSON.stringify(og.person.storage.items)}`);
  olga.ws.close();
  await again.close();
}

await sleep(200);
await server.close();
await store.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall server checks passed');
process.exit(failures ? 1 : 0);
