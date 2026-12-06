// Headless sanity check of the sailing model: node scripts/sim-check.ts
import { availableAction, goOverboard, helmPosition, isAboard, isAtHelm, isSwimming, putAshore, standAtHelm, standOnDeck, WALK_SPEED } from '../src/sim/components/place.ts';
import { action, addPlayer, addShip, fleet, holdAction, holdInteract, interact, playerById, removePlayer, stepGame } from '../src/sim/game.ts';
import { addItem, createStorage, storageStacks, storageUsed, transfer } from '../src/sim/items.ts';
import { creatures, spawnCreature } from '../src/sim/components/creature.ts';
import type { CreatureEntity } from '../src/sim/components/creature.ts';
import { remove } from '../src/sim/entities.ts';
import { berthPose, castOff, DOCK_RANGE, DOCK_TIME, dockCheck, freeBerths, moor } from '../src/sim/components/mooring.ts';
import { counterpart, nearContainer } from '../src/sim/components/storage.ts';
import { sources, SUPPLY_RANGE, supplier } from '../src/sim/components/supply.ts';
import { face } from '../src/sim/components/heading.ts';
import { act, inspect, pickAt } from '../src/sim/inspect.ts';
import { applyCommand, queueCommand } from '../src/sim/commands.ts';
import { BLAST_RADIUS, STARTING_GRENADES, THROW_RANGE, THROW_TIME, throwGrenade } from '../src/sim/components/thrower.ts';
import { flatBuilding, loneShip, seenBy, shipAt, soloGame, buildingsOf } from './solo.ts';
import { dropItems } from '../src/sim/components/stack.ts';
import { each } from '../src/sim/entities.ts';
import type { Entity } from '../src/sim/entities.ts';
import { checkKinds, def, kindDef, KINDS } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import type { World } from '../src/sim/game.ts';
import type { Game, PlayerInput } from '../src/sim/game.ts';
import { pierClosest } from '../src/sim/islands.ts';
import { between, decode, encode } from '../src/net/wire.ts';
import { BUILD_REACH, WORK_TIME, cancelJob, checkPlacement, demolishBlock, jobProgress, markDemolish, markUpgrade, placeGhost as place, upgradeBlock } from '../src/sim/components/building.ts';
import { GUN_RANGE, orderFire } from '../src/sim/components/guns.ts';
import { collideShip, pointInHull, SINK_TIME } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { drive, speed } from '../src/sim/components/motion.ts';
import { ARRIVE } from '../src/sim/orders/move.ts';
import { ENEMY_KINDS } from '../src/sim/components/patrol.ts';
import { orderSail, sail, stow, topSpeed } from '../src/sim/components/sails.ts';
import { getHarbor, HOME, islandInCell, islandRadius, nearIsland, onLand } from '../src/sim/islands.ts';

const STEP = 1 / 60;
/** The harbours of a world where nothing has been built, for checks that sail a ship with no world round it. */
const HOME_ONLY = [HOME.harbor];

/** How far a storehouse reaches. */
const STOREHOUSE_RANGE = kindDef('storehouse').supply!.range;

/** Leave a ghost, and hand it back readable flat. */
const placeGhost = (...args: Parameters<typeof place>) => {
  const e = place(...args);
  return e && flatBuilding(e);
};

/** A kind of creature laid out flat, as the checks read one. */
function flatKind(id: 'crab' | 'boar' | 'gull') {
  const k = kindDef(id);
  return { id, name: k.name, maxHp: k.health!.max, radius: k.body!.radius, flies: k.body!.flies, ...k.creature! };
}
const CRAB = flatKind('crab');
const BOAR = flatKind('boar');
const GULL = flatKind('gull');
const FLAT_KINDS: Record<string, ReturnType<typeof flatKind>> = { crab: CRAB, boar: BOAR, gull: GULL };

/** A creature as the checks read and move one: laid out flat, over the entity itself. */
class CreatureView {
  e: CreatureEntity;
  constructor(e: CreatureEntity) { this.e = e; }
  get id() { return this.e.id; }
  get kind() { return FLAT_KINDS[this.e.kind]; }
  get x() { return this.e.pos.x; }
  set x(v: number) { this.e.pos.x = v; }
  get y() { return this.e.pos.y; }
  set y(v: number) { this.e.pos.y = v; }
  get hp() { return this.e.health.hp; }
  get state() { return this.e.creature.state; }
  get homeX() { return this.e.creature.homeX; }
  set homeX(v: number) { this.e.creature.homeX = v; }
  get homeY() { return this.e.creature.homeY; }
  set homeY(v: number) { this.e.creature.homeY = v; }
}
const viewOf = (e: CreatureEntity) => new CreatureView(e);
/** Every creature in a world. */
const creaturesOf = (g: World) => [...creatures(g)].map(viewOf);
/** Is it still in the world? */
const alive = (m: CreatureView) => !m.e.removed;
/** Take every creature out of a world. */
const clearCreatures = (g: World) => { for (const e of creatures(g)) remove(e); };

/** The bullets in flight in a world or a snapshot, laid out flat for the checks to read. */
function shotsIn(world: { entities: Entity[] }) {
  return world.entities.filter((e) => e.bullet && !e.removed).map((e) => ({ id: e.id, ...e.pos!, ...e.motion!, ...e.flight!, item: e.bullet!.item }));
}

/** The grenades in the air in a world or a snapshot, laid out flat for the checks to read. */
function grenadesIn(world: { entities: Entity[] }) {
  return world.entities.filter((e) => e.kind === 'grenade' && !e.removed).map((e) => ({ id: e.id, ...e.pos!, ...e.motion!, ...e.flight! }));
}

/** The loose goods in a world, laid out flat for the checks to read. */
function drops(world: World) {
  return [...each(world, 'pos', 'motion', 'stack')].map((e) => ({ id: e.id, ...e.pos, ...e.motion, ...e.stack }));
}

/** One step of the world with the player's controls held as given. */
function tick(g: Game, input: PlayerInput, dt: number): void {
  g.local.input = input;
  stepGame(g, dt);
}

// Open water for the sailing and gunnery checks: the first cell centre with no island within 450 m.
let SPAWN = { x: 0, y: 0 };
search: for (let r = 1; r < 8; r++)
  for (let cy = -r; cy <= r; cy++)
    for (let cx = -r; cx <= r; cx++) {
      const p = { x: (cx + 0.5) * 700, y: (cy + 0.5) * 700 };
      if (!nearIsland(p.x, p.y, 450)) { SPAWN = p; break search; }
    }
let failures = 0;
function check(name: string, ok: boolean, detail: string): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} — ${detail}`);
  if (!ok) failures++;
}

function run(seconds: number, setup: (s: Ship) => void, turn = 0) {
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  setup(s);
  let t = 0;
  for (let i = 0; i < seconds / STEP; i++) {
    sail(s, turn, STEP);
    collideShip(s, HOME_ONLY, STEP);
    t += STEP;
  }
  return s;
}

const full = run(40, (s) => { s.sails.notch = 3; });
check('full sail reaches top speed and holds it', Math.abs(speed(full.motion) - topSpeed(KINDS.brig.sails)) < 0.01, `${speed(full.motion).toFixed(2)} m/s`);

// Speed depends only on sail set: the same on every heading, and in proportion to the sail raised.
{
  const speeds = [0, 1, 2, 3, 4, 5].map((i) => speed(run(40, (s) => { s.sails.notch = 3; s.heading = i; }).motion));
  const notches = [1, 2, 3].map((n) => speed(run(40, (s) => { s.sails.notch = n; }).motion));
  check('speed is the same on every heading', Math.max(...speeds) - Math.min(...speeds) < 0.01, speeds.map((v) => v.toFixed(2)).join(', '));
  check('speed is in proportion to sail raised', notches.every((v, i) => Math.abs(v - (topSpeed(KINDS.brig.sails) * (i + 1)) / 3) < 0.01), notches.map((v) => v.toFixed(2)).join(', ') + ' m/s at 1/3, 2/3, full');
}

// Acceleration and deceleration are constant: equal speed gained or lost in equal times.
{
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.sails.notch = 3; s.sails.set = 1;
  const v: number[] = [];
  for (let i = 0; i < 3 / STEP; i++) { sail(s, 0, STEP); if ((i + 1) % 60 === 0) v.push(speed(s.motion)); }
  for (let i = 0; i < 10 / STEP; i++) sail(s, 0, STEP);
  s.sails.notch = 0; s.sails.set = 0;
  const d: number[] = [speed(s.motion)];
  for (let i = 0; i < 3 / STEP; i++) { sail(s, 0, STEP); if ((i + 1) % 60 === 0) d.push(speed(s.motion)); }
  const up = [v[0], v[1] - v[0], v[2] - v[1]];
  const down = [d[0] - d[1], d[1] - d[2], d[2] - d[3]];
  const flat = (a: number[]) => Math.max(...a) - Math.min(...a) < 0.01;
  check('acceleration and deceleration are constant', flat(up) && flat(down) && up[0] > 0.5 && down[0] > 0.5, `gains ${up[0].toFixed(2)} m/s each second, loses ${down[0].toFixed(2)}`);
}

// From a standstill with sails furled, hard-over rudder should still swing the bow.
const pivot = run(6, (s) => { s.sails.notch = 0; }, 1);
check('can turn while stopped', Math.abs(pivot.heading + Math.PI / 2) > 1, `turned ${(Math.abs(pivot.heading + Math.PI / 2) * 180 / Math.PI).toFixed(0)}° in 6 s`);

// Time to reach 80% of top speed from rest.
{
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.sails.notch = 3;
  let t = 0;
  while (speed(s.motion) < speed(full.motion) * 0.8 && t < 60) { sail(s, 0, STEP); t += STEP; }
  check('gets under way quickly', t < 7, `${t.toFixed(1)} s to 80% of top speed`);
}

const furled = run(40, (s) => { s.sails.notch = 0; });
check('furled sails stay put', speed(furled.motion) < 0.1, `${speed(furled.motion).toFixed(2)} m/s`);

const circle = run(120, (s) => { s.sails.notch = 3; }, 1);
check('hard-over rudder stays finite', Number.isFinite(circle.pos.x + circle.pos.y + circle.heading), `pos ${circle.pos.x.toFixed(0)},${circle.pos.y.toFixed(0)}`);

// Aim straight at the nearest island and make sure we stop at the shore.
let target = null;
for (let r = 1; r < 6 && !target; r++)
  for (let cy = -r; cy <= r && !target; cy++)
    for (let cx = -r; cx <= r && !target; cx++) target = islandInCell(cx, cy);
if (target) {
  const isl = target;
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.heading = Math.atan2(isl.y - s.pos.y, isl.x - s.pos.x);
  let hit = false;
  for (let i = 0; i < 600 / STEP && !hit; i++) {
    sail(s, 0, STEP);
    collideShip(s, HOME_ONLY, STEP);
    hit = s.hull.aground;
  }
  const d = Math.hypot(s.pos.x - isl.x, s.pos.y - isl.y);
  check('runs aground on an island', hit && d > isl.r * 0.5, `dist ${d.toFixed(0)} m, island r ${isl.r.toFixed(0)} m`);
} else {
  check('found an island near spawn', false, 'none within 5 cells');
}

// --- Gunnery -------------------------------------------------------------------
// A motionless hulk `dist` metres off the player's starboard beam.
function gunnery(dist: number, side: 0 | 1) {
  const g = soloGame(1, SPAWN);
  g.ships = [g.player];
 
  g.maxEnemies = 1;
  g.player.sails.notch = 0;
  const hulk = shipAt(g, g.player.pos.x + dist, g.player.pos.y, 'brig', 99); // player heads north, so east = starboard
  hulk.sails.notch = 0;
  const fired = orderFire(g.player, side);
  const again = orderFire(g.player, side);
  for (let i = 0; i < 4 / STEP; i++) tick(g, { turn: 0 }, STEP);
  return { g, hulk, fired, again };
}

const stbd = gunnery(100, 1);
check('starboard broadside hits a ship abeam', stbd.fired && stbd.hulk.health.hp < def(stbd.hulk, 'health').max, `target hp ${stbd.hulk.health.hp}/${def(stbd.hulk, 'health').max}`);
check('cannot fire again while firing/reloading', !stbd.again && stbd.g.player.guns[1].reload > 0, `reload ${stbd.g.player.guns[1].reload.toFixed(1)} s`);
const port = gunnery(100, 0);
check('port broadside misses a ship to starboard', port.hulk.health.hp === def(port.hulk, 'health').max && [...each(port.g, 'cannonball')].length === 0, `target hp ${port.hulk.health.hp}`);
const far = gunnery(GUN_RANGE + 60, 1);
check('out of range falls short', far.hulk.health.hp === def(far.hulk, 'health').max, `target hp ${far.hulk.health.hp}`);

// Keep firing until it goes down, then check a replacement arrives.
{
  const { g, hulk } = gunnery(60, 1);
  let t = 0;
  while (hulk.health.hp > 0 && t < 120) { orderFire(g.player, 1); tick(g, { turn: 0 }, STEP); t += STEP; }
  const sunkAt = t;
  for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const fresh = g.ships.find((s) => s !== g.player);
  check('sustained fire sinks the target', hulk.health.hp === 0 && g.local.kills === 1, `after ${sunkAt.toFixed(0)} s`);
  check('a new enemy spawns afterwards', !!fresh && fresh.id !== 99 && fresh.health.hp === def(fresh, 'health').max, `ships ${g.ships.length}`);
}

// --- Ship classes ----------------------------------------------------------------
// Top speed and turning circle per class at full sail.
{
  const stats = (['sloop', 'brig', 'galleon'] as const).map((kind) => {
    const s = loneShip(kind, SPAWN.x, SPAWN.y);
    s.sails.notch = 3;
    for (let i = 0; i < 30 / STEP; i++) sail(s, 0, STEP);
    const top = speed(s.motion);
    for (let i = 0; i < 10 / STEP; i++) sail(s, 1, STEP);
    return { kind, top, turnRate: Math.abs(s.sails.turning) };
  });
  const line = stats.map((r) => `${kindDef(r.kind).name} ${r.top.toFixed(1)} m/s, ${((r.turnRate * 180) / Math.PI).toFixed(0)}°/s`).join(' | ');
  check('sloop > brig > galleon for speed and agility', stats[0].top > stats[1].top && stats[1].top > stats[2].top && stats[0].turnRate > stats[1].turnRate && stats[1].turnRate > stats[2].turnRate, line);
}

// A sloop turns away when the player closes in; a brig does not care.
{
  const closing = (kind: KindId) => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    const e = shipAt(g, g.player.pos.x + 100, g.player.pos.y, kind, 50);
    e.heading = Math.PI; // pointing straight at the player
    e.patrol = { course: e.heading, timer: 30 };
    for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return Math.hypot(e.pos.x - g.player.pos.x, e.pos.y - g.player.pos.y);
  };
  const sloop = closing('sloop');
  const brig = closing('brig');
  check('sloop flees a nearby player', sloop > 150 && sloop > brig, `sloop ends ${sloop.toFixed(0)} m away, brig ${brig.toFixed(0)} m`);
}

// Starts with one of each class, and replaces losses to keep the count up.
{
  const g = soloGame(1, SPAWN);
  const names = g.ships.filter((s) => s.owner === undefined).map((s) => kindDef(s.kind).name).sort().join(', ');
  check('starts with one of each enemy class', g.ships.length === 1 + ENEMY_KINDS.length, names);
  g.ships.find((s) => s.owner === undefined)!.health.hp = 0;
  g.ships.find((s) => s.owner === undefined)!.hull.sinking = 1e-6;
  for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('replaces a sunk enemy', g.ships.length === 1 + ENEMY_KINDS.length && g.ships.every((s) => s.hull.sinking === 0), `ships ${g.ships.length}`);
}

// More guns per side means more hits per broadside.
{
  const hits = (kind: KindId) => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 1;
    const shooter = shipAt(g, SPAWN.x, SPAWN.y, kind, 0);
    shooter.sails.notch = 0;
    g.player = shooter;
    g.ships = [shooter];
    const hulk = shipAt(g, shooter.pos.x + 60, shooter.pos.y, 'galleon', 99);
    hulk.sails.notch = 0;
    orderFire(shooter, 1);
    for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return (def(hulk, 'health').max - hulk.health.hp) / 8;
  };
  const h = (['sloop', 'brig', 'galleon'] as const).map(hits);
  check('broadside weight scales with class', h[0] === 2 && h[1] === 4 && h[2] === 7, `hits at 60 m: sloop ${h[0]}, brig ${h[1]}, galleon ${h[2]}`);
}

// Let the AI patrol for 10 minutes: every class should keep moving and stay in touch.
{
  const g = soloGame(1, SPAWN);
  g.player.sails.notch = 0;
  const enemies = g.ships.filter((s) => s.owner === undefined);
  const aground = enemies.map(() => 0);
  const slow = enemies.map(() => 0);
  const n = 600 / STEP;
  for (let i = 0; i < n; i++) {
    tick(g, { turn: 0 }, STEP);
    enemies.forEach((e, k) => {
      if (e.hull.aground) aground[k]++;
      if (speed(e.motion) < 1) slow[k]++;
    });
  }
  enemies.forEach((e, k) => {
    const d = Math.hypot(e.pos.x - g.player.pos.x, e.pos.y - g.player.pos.y);
    check(`${kindDef(e.kind).name} patrol keeps sailing and stays near`, slow[k] / n < 0.1 && aground[k] / n < 0.05 && d < 1200, `slow ${((100 * slow[k]) / n).toFixed(0)}%, aground ${((100 * aground[k]) / n).toFixed(0)}%, ${d.toFixed(0)} m away`);
  });
}

// --- Deck walking and going ashore -------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  g.ships = [g.player];
 
  const ship = g.player;
  const c = g.person;
  const local = () => {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
    return { lx: (c.pos.x - ship.pos.x) * fx + (c.pos.y - ship.pos.y) * fy, ly: -(c.pos.x - ship.pos.x) * fy + (c.pos.y - ship.pos.y) * fx };
  };
  const hullK = () => { const p = local(); return Math.hypot(p.lx / (def(ship, 'hull').length / 2), p.ly / (def(ship, 'hull').beam / 2)); };

  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('character rides at the helm', isAboard(c) && isAtHelm(c) && hullK() < 1, `${Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y).toFixed(1)} m from midships`);

  // Leave the wheel and walk about while the ship sails on, turning hard beforehand so the deck is moving under them.
  const left = interact(g, g.local);
  let maxK = 0, minSpeed = 99, reachedBow = 0;
  for (let i = 0; i < 20 / STEP; i++) {
    // Walk a square in screen directions: the ship is under way the whole time.
    const phase = Math.floor((i * STEP) / 5) % 4;
    tick(g, { turn: 1, moveX: [0, 1, 0, -1][phase], moveY: [-1, 0, 1, 0][phase] }, STEP);
    maxK = Math.max(maxK, hullK());
    minSpeed = Math.min(minSpeed, speed(ship.motion));
    reachedBow = Math.max(reachedBow, local().lx);
  }
  check('leaving the helm keeps you aboard', left === 'leave-helm' && isAboard(c) && !isAtHelm(c), `action ${left}`);
  check('the rail keeps you on deck', maxK < 1, `furthest out ${(maxK * 100).toFixed(0)}% of the way to the rail`);
  check('can walk forward past the mainmast', reachedBow > 4, `got ${reachedBow.toFixed(1)} m forward of midships`);
  check('ship sails on, wheel centred, with nobody steering', minSpeed > 3 && Math.abs(ship.sails.turning) < 0.01, `slowest ${minSpeed.toFixed(1)} m/s, turn rate ${ship.sails.turning.toFixed(3)}`);

  // Masts block the way.
  {
    const mast = def(ship, 'sails').masts[0];
    let closest = 99;
    for (let i = 0; i < 12 / STEP; i++) {
      const p = local();
      const dx = mast.x - p.lx, dy = -p.ly;
      const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
      tick(g, { turn: 0, moveX: dx * fx - dy * fy, moveY: dx * fy + dy * fx }, STEP);
      const q = local();
      closest = Math.min(closest, Math.hypot(q.lx - mast.x, q.ly));
    }
    check('cannot walk through a mast', closest > 1.3 && closest < 1.5, `closest ${closest.toFixed(2)} m from its centre`);
  }

  // Back to the wheel.
  {
    let t = 0;
    while (availableAction(c, ship) !== 'take-helm' && t < 30) {
      const p = local();
      const dx = -def(ship, 'hull').length * 0.3 - p.lx, dy = -p.ly;
      const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
      tick(g, { turn: 0, moveX: dx * fx - dy * fy, moveY: dx * fy + dy * fx }, STEP);
      t += STEP;
    }
    const took = interact(g, g.local);
    tick(g, { turn: 1 }, STEP);
    check('walk back to the wheel and take it', took === 'take-helm' && isAtHelm(c) && ship.sails.rudder > 0, `after ${t.toFixed(1)} s`);
  }

  // Leave again, walk to the starboard rail and jump.
  interact(g, g.local);
  for (let i = 0; i < 3 / STEP; i++) {
    const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
    tick(g, { turn: 0, moveX: -fy, moveY: fx }, STEP);
  }
  const sideBefore = local().ly;
  const r1 = interact(g, g.local);
  const beside = Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y);
  check('jumping from the starboard rail lands in the water to starboard', r1 === 'overboard' && !isAboard(c) && isSwimming(c) && sideBefore > 1 && local().ly > def(ship, 'hull').beam / 2, `${beside.toFixed(1)} m from midships`);

  for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 1, moveX: 1, moveY: 0 }, STEP);
  const swim = Math.hypot(c.motion.vx, c.motion.vy);
  check('swims at swimming speed', Math.abs(swim - 2.2) < 0.05, `${swim.toFixed(2)} m/s`);
  check('abandoned ship furls and stops', speed(ship.motion) < 0.1 && ship.sails.notch === 0 && Math.abs(ship.sails.turning) < 0.01, `${speed(ship.motion).toFixed(2)} m/s`);

  // Swim far away: can't board. Swim back: can, and with the wheel free you take it straight away.
  for (let i = 0; i < 10 / STEP; i++) tick(g, { turn: 0, moveX: 1, moveY: 0 }, STEP);
  const far = interact(g, g.local);
  let t = 0;
  while (interact(g, g.local) !== 'board' && t < 60) {
    tick(g, { turn: 0, moveX: ship.pos.x - c.pos.x, moveY: ship.pos.y - c.pos.y }, STEP);
    t += STEP;
  }
  tick(g, { turn: 1 }, STEP);
  check('can only climb aboard when alongside, and take the empty helm', far === null && isAboard(c) && isAtHelm(c) && ship.sails.rudder > 0, `refused when far, boarded after swimming back ${t.toFixed(0)} s`);

  // Swimming straight at the hull must not pass through it.
  goOverboard(c, ship, g.harbors);
  let inside = 0;
  for (let i = 0; i < 8 / STEP; i++) {
    tick(g, { turn: 0, moveX: ship.pos.x - c.pos.x, moveY: ship.pos.y - c.pos.y }, STEP);
    if (hullK() < 0.999) inside++;
  }
  check('cannot swim through a hull', inside === 0, `${inside} steps inside`);

  // Walk across the nearest island: faster than swimming, and back to swimming on the far side.
  let isl = null;
  for (let r = 1; r < 6 && !isl; r++)
    for (let cy = -r; cy <= r && !isl; cy++)
      for (let cx = -r; cx <= r && !isl; cx++) isl = islandInCell(cx, cy);
  if (isl) {
    c.pos.x = isl.x - isl.r * 2; c.pos.y = isl.y; c.motion.vx = c.motion.vy = 0;
    let walked = false, topWalk = 0, swamAfter = false, wasSwimmingFirst = false;
    for (let i = 0; i < 400 / STEP && !swamAfter; i++) {
      tick(g, { turn: 0, moveX: 1, moveY: 0 }, STEP);
      if (!walked && isSwimming(c)) wasSwimmingFirst = true;
      if (!isSwimming(c)) { walked = true; topWalk = Math.max(topWalk, Math.hypot(c.motion.vx, c.motion.vy)); }
      else if (walked) swamAfter = true;
    }
    check('swim to an island, walk across it, swim off the far side', wasSwimmingFirst && walked && swamAfter && Math.abs(topWalk - WALK_SPEED) < 0.05, `walk speed ${topWalk.toFixed(2)} m/s`);
  }
}

// --- Items, cargo and loot -------------------------------------------------------------
{
  const st = createStorage(112);
  const a1 = addItem(st, 'timber', 5);
  const a2 = addItem(st, 'cutlass', 5);
  check('storage only takes what fits', a1 === 2 && a2 === 2 && storageUsed(st) === 112, `took ${a1} of 5 timber (50 each), then ${a2} of 5 cutlasses (6 each), ${storageUsed(st)}/112 used`);

  // Sink a loaded ship: its whole cargo ends up floating.
  const { g, hulk } = gunnery(60, 1);
  hulk.storage.items = {};
  addItem(hulk.storage, 'timber', 10);
  addItem(hulk.storage, 'rum', 3);
  addItem(hulk.storage, 'cutlass', 1);
  let t = 0;
  while (hulk.health.hp > 0 && t < 120) { orderFire(g.player, 1); tick(g, { turn: 0 }, STEP); t += STEP; }
  const floating = (id: string) => drops(g).filter((d) => d.item === id).reduce((n, d) => n + d.qty, 0);
  check('a sunk ship spills its cargo', floating('timber') === 10 && floating('rum') === 3 && floating('cutlass') === 1 && storageUsed(hulk.storage) === 0, `${drops(g).length} floating bundles: timber ${floating('timber')}, rum ${floating('rum')}, cutlass ${floating('cutlass')}`);
  const nearWreck = drops(g).every((d) => Math.hypot(d.x - hulk.pos.x, d.y - hulk.pos.y) < 40);
  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const stillThere = floating('timber') === 10 && drops(g).every((d) => Math.hypot(d.vx, d.vy) < 0.1);
  check('loot stays near the wreck and waits', nearWreck && stillThere, 'all within 40 m, at rest after 20 s');
}
{
  const fresh = () => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player]; g.player.sails.notch = 0;
    return g;
  };
  const run = (g: ReturnType<typeof fresh>, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };

  // Sail over loot: it goes into the hold.
  let g = fresh();
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  dropItems(g, g.player.pos.x + 200, g.player.pos.y, 'iron', 3, 0);
  run(g, 2);
  check('a crewed ship collects what it sails over', g.player.storage.items.timber === 3 && drops(g).length === 1 && drops(g)[0].item === 'iron', `hold timber ${g.player.storage.items.timber}, ${drops(g).length} bundle left out of reach`);

  // Nearly full hold: take what fits, leave the rest, say so once.
  g = fresh();
  addItem(g.player.storage, 'iron', 49);
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  run(g, 3);
  const refusals = g.events.filter((e) => e.type === 'no-room').length;
  check('a full hold leaves the rest floating', g.player.storage.items.timber === 1 && drops(g).length === 1 && drops(g)[0].qty === 2 && refusals === 1, `took ${g.player.storage.items.timber} of 3, ${drops(g)[0]?.qty} left, told the player ${refusals} time(s)`);

  // Nobody aboard: the ship collects nothing.
  g = fresh();
  goOverboard(g.person, g.player, g.harbors);
  dropItems(g, g.player.pos.x, g.player.pos.y, 'timber', 3, 0);
  run(g, 3);
  check('an empty ship collects nothing', storageUsed(g.player.storage) === 0 && drops(g).length === 1, `hold ${storageUsed(g.player.storage)} used`);

  // Swimming: a cutlass fits in the pack, a crate does not, and a second cutlass does not either.
  const c = g.person;
  dropItems(g, c.pos.x, c.pos.y, 'cutlass', 2, 0);
  dropItems(g, c.pos.x, c.pos.y, 'timber', 1, 0);
  run(g, 3);
  const left = (id: string) => drops(g).filter((d) => d.item === id && Math.hypot(d.x - c.pos.x, d.y - c.pos.y) < 2).reduce((n, d) => n + d.qty, 0);
  check('a swimmer can carry one cutlass and no cargo', isSwimming(c) && c.storage.items.cutlass === 1 && !c.storage.items.timber && left('cutlass') === 1 && left('timber') === 1 && storageUsed(g.player.storage) === 0, `pack: ${c.storage.items.cutlass} cutlass; left floating: ${left('cutlass')} cutlass, ${left('timber')} timber`);
}

// Every enemy sails with cargo that fits its hold; bigger ships carry more.
{
  const g = soloGame(1, SPAWN);
  const loads = g.ships.filter((s) => s.owner === undefined).map((s) => ({ name: kindDef(s.kind).name, used: storageUsed(s.storage), cap: s.storage.capacity }));
  const by = (n: string) => loads.find((l) => l.name === n)!;
  check('enemies carry cargo in proportion to their size', loads.every((l) => l.used > 0 && l.used <= l.cap) && by('Sloop').used < by('Brig').used && by('Brig').used < by('Galleon').used, loads.map((l) => `${l.name} ${l.used}/${l.cap}`).join(', '));
}

// --- Land creatures and melee -----------------------------------------------------------
{
  const home = () => {
    const g = soloGame();
    g.maxEnemies = 0; g.ships = [g.player];
    return g;
  };
  const run = (g: ReturnType<typeof home>, sec: number, input: Parameters<typeof stepGame>[1] = { turn: 0 }) => {
    for (let i = 0; i < sec / STEP; i++) tick(g, input, STEP);
  };
  /** Clear the island, then put one creature of a kind right in front of the player, who faces it. */
  const duel = (kind: typeof CRAB, gap = 1.2) => {
    const g = home();
    clearCreatures(g);
    for (const s of g.creatureSpawns) s.respawn = 0;
    g.creatureSpawns.push({ kind: kind.id, x: g.person.pos.x, y: g.person.pos.y - gap - kind.radius, respawn: 0 });
    const m = viewOf(spawnCreature(g, g.creatureSpawns.length - 1));
    g.person.heading = -Math.PI / 2;
    return { g, m };
  };

  let g = home();
  const c0 = g.person;
  const crabs = creaturesOf(g).filter((m) => m.kind === CRAB).length;
  const boars = creaturesOf(g).filter((m) => m.kind === BOAR).length;
  const gulls = creaturesOf(g).filter((m) => m.kind === GULL).length;
  const nearest = Math.min(...creaturesOf(g).map((m) => Math.hypot(m.x - c0.pos.x, m.y - c0.pos.y)));
  check('the home island is populated, with none on top of the player', crabs >= 5 && boars >= 3 && gulls >= 2 && creaturesOf(g).every((m) => !!m.kind.flies !== nearIsland(m.x, m.y, 0)) && nearest > 25, `${crabs} crabs, ${boars} boars, ${gulls} gulls off the beach, nearest ${nearest.toFixed(0)} m away`);

  // Left alone, they amble about near home and never bother a player who keeps away. Those on foot never leave dry land.
  let wet = 0, strayed = 0;
  for (let i = 0; i < 120 / STEP; i++) {
    tick(g, { turn: 0 }, STEP);
    if (i % 30) continue;
    for (const m of creaturesOf(g)) {
      if (!m.kind.flies && !nearIsland(m.x, m.y, 0)) wet++;
      if (Math.hypot(m.x - m.homeX, m.y - m.homeY) > 8) strayed++;
    }
  }
  check('idle creatures stay near home, on land, and leave a distant player alone', wet === 0 && strayed === 0 && c0.health.hp === def(c0, 'health').max, `${wet} off land, ${strayed} strayed, player hp ${c0.health.hp}`);

  // A seagull swoops, pecks and is away again before it can be answered; then it comes round for another.
  {
    const d = duel(GULL, 6);
    const c = d.g.person;
    let pecks = 0, farthest = 0, t = 0, firstAt = 0;
    while (pecks < 2 && t < 12) {
      const before = c.health.hp;
      tick(d.g, { turn: 0 }, STEP);
      t += STEP;
      if (c.health.hp < before) { pecks++; firstAt ||= t; }
      else if (pecks === 1) farthest = Math.max(farthest, Math.hypot(d.m.x - c.pos.x, d.m.y - c.pos.y));
    }
    check('a seagull pecks, wheels away out of reach and comes back', pecks === 2 && c.health.hp === def(c, 'health').max - 2 * GULL.damage && farthest > 5 && t - firstAt > GULL.cooldown, `${pecks} pecks ${(t - firstAt).toFixed(1)} s apart, ${farthest.toFixed(1)} m off in between; player on ${c.health.hp}`);

    // It follows over water, where nothing on foot can, but leaves a swimmer be.
    const w = duel(GULL, 6);
    const wc = w.g.person;
    const out = Math.atan2(wc.pos.y - HOME.island.y, wc.pos.x - HOME.island.x);
    let wet = false;
    for (let i = 0; i < 20 / STEP && !wet; i++) { tick(w.g, { turn: 0, moveX: Math.cos(out), moveY: Math.sin(out) }, STEP); wet = isSwimming(wc); }
    const hpWet = wc.health.hp;
    run(w.g, 8);
    check('a seagull leaves a swimmer alone', wet && wc.health.hp >= hpWet && w.m.state !== 'chase' && w.m.state !== 'windup', `swimming: ${wet}; hp ${hpWet.toFixed(0)} then ${wc.health.hp.toFixed(0)}; gull ${w.m.state}`);

    // Easy to kill once reached, and it leaves feathers.
    const k = duel(GULL, 1);
    addItem(k.g.person.storage, 'cutlass', 1);
    run(k.g, 0.1, { turn: 0, attack: true });
    const feathers = drops(k.g).filter((x) => x.item === 'feather').reduce((n, x) => n + x.qty, 0);
    check('one cutlass blow kills a seagull, which drops feathers', !alive(k.m) && feathers >= 1 && feathers <= 3, `gull ${alive(k.m) ? 'alive' : 'dead'}, ${feathers} feathers`);
  }

  // Fists versus a crab: several blows. A cutlass: one.
  const swingsToKill = (armed: boolean) => {
    const d = duel(CRAB);
    if (armed) addItem(d.g.person.storage, 'cutlass', 1);
    run(d.g, 6, { turn: 0, attack: true });
    return { swings: d.g.events.filter((e) => e.type === 'swing').length, dead: !alive(d.m), kills: d.g.events.filter((e) => e.type === 'creature-die').length, g: d.g };
  };
  const fists = swingsToKill(false);
  const blade = swingsToKill(true);
  const hitsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'creature-hit').length;
  check('fists kill a crab in four hits, a cutlass in one', fists.dead && blade.dead && hitsOf(fists.g) === 4 && hitsOf(blade.g) === 1, `fists ${hitsOf(fists.g)} hits, cutlass ${hitsOf(blade.g)} hit`);

  // A mace against a cutlass. Slower, but a boar it hits never gets its own blow in.
  {
    const fight = (weapon: 'cutlass' | 'mace') => {
      const d = duel(BOAR);
      addItem(d.g.person.storage, weapon, 1);
      let t = 0;
      while (alive(d.m) && t < 10) { tick(d.g, { turn: 0, attack: true }, STEP); t += STEP; }
      return { t, hits: hitsOf(d.g), hp: d.g.person.health.hp };
    };
    const blade = fight('cutlass');
    const mace = fight('mace');
    check('a mace kills a boar in two blows and takes none; a cutlass needs three and takes one', mace.hits === 2 && mace.hp === 100 && blade.hits === 3 && blade.hp < 100, `mace: ${mace.hits} blows in ${mace.t.toFixed(2)} s, player on ${mace.hp}; cutlass: ${blade.hits} blows in ${blade.t.toFixed(2)} s, player on ${blade.hp}`);

    const pace = (weapon: 'cutlass' | 'mace') => {
      const g = home();
      clearCreatures(g);
      addItem(g.person.storage, weapon, 1);
      run(g, 2, { turn: 0, attack: true });
      return g.events.filter((e) => e.type === 'swing').length;
    };
    check('a mace swings at half the pace of a cutlass', pace('mace') === 3 && pace('cutlass') === 5, `in 2 s: ${pace('mace')} mace swings, ${pace('cutlass')} cutlass swings`);

    // A blow aimed 50 degrees wide of the creature: inside a cutlass's sweep, outside a mace's.
    const wide = (weapon: 'cutlass' | 'mace') => {
      const d = duel(CRAB);
      addItem(d.g.person.storage, weapon, 1);
      run(d.g, 0.1, { turn: 0, attack: true, aim: -Math.PI / 2 + (50 * Math.PI) / 180 });
      return hitsOf(d.g);
    };
    check('a mace comes down on one spot where a cutlass sweeps', wide('cutlass') === 1 && wide('mace') === 0, `aimed 50 degrees wide: cutlass ${wide('cutlass')} hit, mace ${wide('mace')} hits`);

    // Hit a boar that is part-way through its wind-up: the blow never comes, and it is thrown back.
    const d = duel(BOAR);
    addItem(d.g.person.storage, 'mace', 1);
    let t = 0;
    while (d.m.state !== 'windup' && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; }
    run(d.g, 0.2);
    const before = Math.hypot(d.m.x - d.g.person.pos.x, d.m.y - d.g.person.pos.y);
    run(d.g, STEP, { turn: 0, attack: true });
    const after = Math.hypot(d.m.x - d.g.person.pos.x, d.m.y - d.g.person.pos.y);
    const reeling = d.m.state === 'recover';
    run(d.g, 0.6);
    check('a mace blow breaks a wind-up and throws the creature back', reeling && after - before > 0.9 && d.g.person.health.hp === 100 && d.m.state === 'recover', `boar went from winding up to ${reeling ? 'reeling' : d.m.state}, thrown ${(after - before).toFixed(2)} m; player on ${d.g.person.health.hp} 0.6 s later`);

    const pack = createStorage(d.g.person.storage.capacity);
    check('there is room on a person for a mace or a cutlass, not both', addItem(pack, 'mace', 1) === 1 && addItem(pack, 'cutlass', 1) === 0, `mace in, then ${storageUsed(pack)}/${pack.capacity} used and no room for a cutlass`);
  }

  // Ranged weapons: a pistol looses a ball that flies to the first creature in its way.
  {
    const spent = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shot-spent').length;
    const shotsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shoot').length;
    const armed = (kind: typeof CRAB, gap: number) => {
      const d = duel(kind, gap);
      addItem(d.g.person.storage, 'pistol', 1);
      return d;
    };

    // Well out of a cutlass's reach, and of the boar's notice.
    const far = armed(BOAR, 13);
    run(far.g, 0.1, { turn: 0, attack: true });
    const inFlight = shotsIn(far.g).length;
    run(far.g, 0.4);
    check('a pistol ball flies to a boar 13 m off and wounds it', inFlight === 1 && shotsIn(far.g).length === 0 && hitsOf(far.g) === 1 && far.m.hp === BOAR.maxHp - 40 && far.m.state === 'chase', `${inFlight} ball in flight, then ${hitsOf(far.g)} hit; boar on ${far.m.hp}/${BOAR.maxHp} and gone to ${far.m.state}`);

    const fight = (gap: number) => {
      const d = armed(BOAR, gap);
      let t = 0;
      while (alive(d.m) && t < 20) { tick(d.g, { turn: 0, attack: true }, STEP); t += STEP; }
      return { t, shots: shotsOf(d.g), hp: d.g.person.health.hp };
    };
    const long = fight(14);
    const close = fight(3);
    check('two pistol balls kill a boar three seconds apart; up close it gets a blow in between them', long.shots === 2 && close.shots === 2 && long.t > 3 && close.hp < long.hp && long.hp <= 100, `from 14 m: ${long.shots} shots, ${long.t.toFixed(2)} s, player on ${long.hp}; from 3 m: ${close.shots} shots, ${close.t.toFixed(2)} s, player on ${close.hp}`);

    const pace = home();
    clearCreatures(pace);
    addItem(pace.person.storage, 'pistol', 1);
    run(pace, 6.5, { turn: 0, attack: true });
    check('a pistol takes three seconds to reload, and a ball that meets nothing is spent at 16 m', shotsOf(pace) === 3 && spent(pace) === 3, `${shotsOf(pace)} shots in 6.5 s, ${spent(pace)} spent`);

    const beyond = armed(CRAB, 17);
    run(beyond.g, 1, { turn: 0, attack: true, aim: -Math.PI / 2 });
    check('a creature beyond range is not hit', hitsOf(beyond.g) === 0 && spent(beyond.g) === 1, `crab 17 m off: ${hitsOf(beyond.g)} hits, ${spent(beyond.g)} ball spent short of it`);

    // Two crabs in a line: the ball stops in the first.
    const line = armed(CRAB, 5);
    line.g.creatureSpawns.push({ kind: 'crab', x: line.m.x, y: line.m.y - 3, respawn: 0 });
    const behind = viewOf(spawnCreature(line.g, line.g.creatureSpawns.length - 1));
    run(line.g, 0.5, { turn: 0, attack: true, aim: -Math.PI / 2 });
    check('a ball stops in the first creature it meets', !alive(line.m) && behind.hp === CRAB.maxHp && spent(line.g) === 0, `near crab ${alive(line.m) ? 'alive' : 'dead'}, the one behind on ${behind.hp}/${CRAB.maxHp}`);

    // A pistol is no club: something beside you, not in the line of fire, is untouched.
    const beside = armed(CRAB, 1.2);
    run(beside.g, 0.3, { turn: 0, attack: true, aim: 0 });
    check('a pistol only hurts what the ball hits', hitsOf(beside.g) === 0 && shotsOf(beside.g) === 1, `crab at arm's length, pistol fired past it: ${hitsOf(beside.g)} hits`);

    // With no aim given, the shooter turns to the nearest creature in range.
    const auto = armed(CRAB, 9);
    auto.g.person.heading = 1;
    run(auto.g, 0.5, { turn: 0, attack: true });
    check('an unaimed shot turns to the nearest creature in range', !alive(auto.m), `crab 9 m off, shooter facing away: ${alive(auto.m) ? 'missed' : 'killed'}`);

    // Online, a ball is drawn between the two latest pictures of it, and one just loosed never appears behind the muzzle.
    const net = armed(CRAB, 15);
    const cy = net.g.person.pos.y;
    run(net.g, 0.02, { turn: 0, attack: true, aim: -Math.PI / 2 });
    const a = structuredClone(encode(net.g, net.g.local, 1, 0, [], false));
    run(net.g, 0.05);
    const b = structuredClone(encode(net.g, net.g.local, 2, 0, [], false));
    const mid = shotsIn(between(a, b, 0.5, -0.025))[0];
    const fresh = shotsIn(between({ ...a, entities: [] }, a, 0, -0.05))[0];
    check('a ball in flight is drawn half-way between two snapshots, and never behind the muzzle', Math.abs(mid.y - (shotsIn(a)[0].y + shotsIn(b)[0].y) / 2) < 1e-9 && Math.abs(mid.age - (shotsIn(a)[0].age + shotsIn(b)[0].age) / 2) < 1e-9 && fresh.age >= 0 && cy - fresh.y >= 1.2 - 1e-9, `half-way: ${(cy - mid.y).toFixed(2)} m out (snapshots at ${(cy - shotsIn(a)[0].y).toFixed(2)} and ${(cy - shotsIn(b)[0].y).toFixed(2)}); newly loosed and wound back 50 ms: ${(cy - fresh.y).toFixed(2)} m out`);
  }

  // The other ranged weapons, each against a boar and each at what it is for.
  {
    const shotsOf = (g: ReturnType<typeof home>) => g.events.filter((e) => e.type === 'shoot').length;
    const fight = (weapon: 'musket' | 'blunderbuss' | 'bow' | 'pistol', gap: number) => {
      const d = duel(BOAR, gap);
      addItem(d.g.person.storage, weapon, 1);
      let t = 0;
      while (alive(d.m) && t < 30) { tick(d.g, { turn: 0, attack: true, aim: -Math.PI / 2 }, STEP); t += STEP; }
      return { t, shots: shotsOf(d.g), hits: hitsOf(d.g), hp: d.g.person.health.hp, dead: !alive(d.m) };
    };

    const musket = fight('musket', 28);
    const pistolFar = fight('pistol', 28);
    check('a musket fells a boar with one ball from 28 m, where a pistol cannot reach', musket.dead && musket.shots === 1 && musket.hp === 100 && !pistolFar.dead && pistolFar.hits === 0, `musket: ${musket.shots} shot, ${musket.t.toFixed(2)} s; pistol: ${pistolFar.shots} shots in ${pistolFar.t.toFixed(0)} s, ${pistolFar.hits} hits`);

    const reload = home();
    clearCreatures(reload);
    addItem(reload.person.storage, 'musket', 1);
    run(reload, 9, { turn: 0, attack: true });
    check('a musket takes five seconds to reload', shotsOf(reload) === 2, `${shotsOf(reload)} shots in 9 s`);

    // A blunderbuss: every pellet lands at arm's length, few at the end of its range.
    const volley = (gap: number) => {
      const d = duel(BOAR, gap);
      addItem(d.g.person.storage, 'blunderbuss', 1);
      run(d.g, 0.02, { turn: 0, attack: true, aim: -Math.PI / 2 });
      const loosed = shotsIn(d.g).length + hitsOf(d.g);
      run(d.g, 0.5);
      return { loosed, hits: hitsOf(d.g), dead: !alive(d.m) };
    };
    const near = volley(1.2);
    const mid = volley(5.5);
    check('a blunderbuss looses six pellets: all land and kill a boar at arm\'s length, fewer land at 5.5 m', near.loosed === 6 && near.dead && near.hits === 6 && mid.hits < 6 && !mid.dead, `at 1.2 m: ${near.hits} of ${near.loosed} hit, boar ${near.dead ? 'dead' : 'alive'}; at 5.5 m: ${mid.hits} of ${mid.loosed} hit`);

    // Its fan catches several creatures at once. Where pellets go is chance, so try it in twenty different worlds.
    {
      let several = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const g = soloGame(seed);
        g.maxEnemies = 0; g.ships = [g.player];
        clearCreatures(g);
        const c = g.person;
        addItem(c.storage, 'blunderbuss', 1);
        const crabs = [0, -1.4, 1.4].map((dx) => {
          g.creatureSpawns.push({ kind: 'crab', x: c.pos.x + dx, y: c.pos.y - 4.5 - CRAB.radius, respawn: 0 });
          return viewOf(spawnCreature(g, g.creatureSpawns.length - 1));
        });
        run(g, 0.5, { turn: 0, attack: true, aim: -Math.PI / 2 });
        if (crabs.filter((m) => m.hp < CRAB.maxHp || !alive(m)).length >= 2) several++;
      }
      check('a blunderbuss blast usually hurts more than one creature', several >= 15, `${several} of 20 blasts at three crabs standing abreast hit at least two`);
    }

    const bow = fight('bow', 18);
    const bowPace = home();
    clearCreatures(bowPace);
    addItem(bowPace.person.storage, 'bow', 1);
    run(bowPace, 4.1, { turn: 0, attack: true });
    check('a bow looses an arrow every 0.8 s and takes five to kill a boar', shotsOf(bowPace) === 6 && bow.dead && bow.hits === 5, `${shotsOf(bowPace)} arrows in 4.1 s; boar from 18 m: ${bow.hits} hits, ${bow.t.toFixed(2)} s, player on ${bow.hp}`);

    // Each of these is a whole armful.
    const fits = (a: 'musket' | 'blunderbuss' | 'bow' | 'pistol', b: 'cutlass' | 'pistol') => {
      const pack = createStorage(home().person.storage.capacity);
      return addItem(pack, a, 1) === 1 && addItem(pack, b, 1) === 1;
    };
    check('no ranged weapon can be carried with a second weapon', !fits('musket', 'cutlass') && !fits('blunderbuss', 'cutlass') && !fits('bow', 'cutlass') && !fits('pistol', 'cutlass') && !fits('bow', 'pistol'), 'musket 9, blunderbuss 8, bow 6, pistol 6, cutlass 6, in a pack of 10');
  }

  // The crab dropped something, and walking onto it picks it up.
  {
    const g = blade.g;
    const c = g.person;
    const dropped = drops(g).reduce((n, d) => n + d.qty, 0);
    const meat = drops(g).filter((d) => d.item === 'crabmeat').reduce((n, d) => n + d.qty, 0);
    let t = 0;
    while (drops(g).length && t < 10) {
      const d = drops(g)[0];
      tick(g, { turn: 0, moveX: d.x - c.pos.x, moveY: d.y - c.pos.y }, STEP);
      t += STEP;
    }
    check('a dead creature drops loot the player can pick up on foot', meat >= 1 && drops(g).length === 0 && (c.storage.items.crabmeat ?? 0) === meat && c.storage.items.cutlass === 1, `dropped ${dropped} item(s); pack now holds ${storageUsed(c.storage)}/${c.storage.capacity}`);

    // Carry it down the pier and aboard: the loot goes into the hold, the sword stays on you.
    // Step onto the line of the pier first: the loot may have lain to one side of it, and a
    // straight line from there to the far end goes through the water on the wrong side.
    t = 0;
    while (availableAction(c, g.player) !== 'board' && t < 40) {
      tick(g, { turn: 0, moveX: (HOME.pier.x1 - c.pos.x) * 20, moveY: HOME.pier.y1 - c.pos.y }, STEP);
      t += STEP;
    }
    interact(g, g.local);
    check('boarding stows loot in the hold but keeps the weapon', isAtHelm(c) && (g.player.storage.items.crabmeat ?? 0) === meat && !c.storage.items.crabmeat && c.storage.items.cutlass === 1, `hold ${storageUsed(g.player.storage)}, pack ${storageUsed(c.storage)}`);
  }

  // Swinging at nothing, or with your back turned, hits nothing; aim assist turns you to a near target.
  {
    const d = duel(CRAB, 6);
    run(d.g, 0.1, { turn: 0, attack: true });
    const missed = hitsOf(d.g) === 0;
    const e = duel(CRAB);
    e.g.person.heading = Math.PI / 2; // back turned
    run(e.g, 0.1, { turn: 0, attack: true });
    check('swings only hit what is in reach; a near target is faced automatically', missed && hitsOf(e.g) === 1, `out of reach: ${hitsOf(d.g)} hits; back turned but adjacent: ${hitsOf(e.g)} hit`);
  }

  // With an aim given, the punch goes where it was aimed: no auto-facing.
  {
    const away = duel(CRAB);
    run(away.g, 0.1, { turn: 0, attack: true, aim: Math.PI / 2 });
    const at = duel(CRAB);
    at.g.person.heading = Math.PI / 2;
    run(at.g, 0.1, { turn: 0, attack: true, aim: -Math.PI / 2 });
    // Walking the other way mid-swing does not turn them round.
    const back = duel(CRAB);
    run(back.g, 0.2, { turn: 0, attack: true, aim: -Math.PI / 2, moveX: 0, moveY: 1 });
    check('an aimed swing goes where it is aimed and turns the character', hitsOf(away.g) === 0 && Math.abs(away.g.person.heading - Math.PI / 2) < 1e-9 && hitsOf(at.g) === 1 && Math.abs(back.g.person.heading + Math.PI / 2) < 1e-9, `aimed away: ${hitsOf(away.g)} hits; aimed at it: ${hitsOf(at.g)} hit; facing held while backing off`);
  }

  // Stand still next to a boar: it winds up, hits, and eventually kills. Death drops the pack and sends you home.
  {
    const d = duel(BOAR);
    const c = d.g.person;
    addItem(c.storage, 'tusk', 2);
    c.pos.x += 20; d.m.x += 20; d.m.homeX += 20; // fight away from the spawn point so the respawn is visible
    const where = { x: c.pos.x, y: c.pos.y };
    let firstHit = -1, t = 0;
    while (!d.g.events.some((e) => e.type === 'player-die') && t < 60) {
      tick(d.g, { turn: 0 }, STEP);
      t += STEP;
      if (firstHit < 0 && c.health.hp < def(c, 'health').max) firstHit = t;
    }
    const hits = d.g.events.filter((e) => e.type === 'player-hit').length;
    const dropped = drops(d.g).filter((x) => x.item === 'tusk').reduce((n, x) => n + x.qty, 0);
    const dropNear = drops(d.g).every((x) => Math.hypot(x.x - where.x, x.y - where.y) < 12);
    check('a creature telegraphs, then hurts', firstHit > BOAR.windup - 0.05 && firstHit < 2, `first blow landed after ${firstHit.toFixed(2)} s`);
    check('dying drops what you carry and returns you home at full health', hits === Math.ceil(100 / BOAR.damage) && dropped === 2 && dropNear && storageUsed(c.storage) === 0 && c.health.hp === def(c, 'health').max && Math.hypot(c.pos.x - HOME.spawn.x, c.pos.y - HOME.spawn.y) < 0.01, `killed by ${hits} blows in ${t.toFixed(0)} s; ${dropped} tusks left where they fell`);
  }

  // Step back during the wind-up and the blow misses.
  {
    const d = duel(CRAB);
    const c = d.g.person;
    let t = 0;
    while (d.m.state !== 'windup' && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; }
    run(d.g, CRAB.windup + 0.2, { turn: 0, moveX: 0, moveY: 1 });
    check('backing off during the wind-up dodges the blow', d.m.state !== 'windup' && c.health.hp === def(c, 'health').max, `hp ${c.health.hp} after the crab struck at air`);
  }

  // Creatures will not follow into the water, and a hurt player recovers once left alone.
  {
    const d = duel(BOAR);
    const c = d.g.person;
    run(d.g, 2.5);
    const hurtTo = c.health.hp;
    // Run for the sea (due south, past the pier) and float there.
    let t = 0, wetCreature = 0;
    while (t < 40) {
      tick(d.g, { turn: 0, moveX: 0.3, moveY: isSwimming(c) && nearIsland(c.pos.x, c.pos.y, 12) === null ? 0 : 1 }, STEP);
      if (!nearIsland(d.m.x, d.m.y, 0)) wetCreature++;
      t += STEP;
    }
    check('creatures do not follow into the sea, and health comes back', isSwimming(c) && wetCreature === 0 && hurtTo < def(c, 'health').max && c.health.hp === def(c, 'health').max && d.m.state === 'idle', `hurt to ${hurtTo}, back to ${c.health.hp} after swimming off; boar went ${d.m.state}`);
  }

  // A killed creature comes back, but not while you are standing on its spot.
  {
    const d = duel(CRAB);
    addItem(d.g.person.storage, 'cutlass', 1);
    run(d.g, 1, { turn: 0, attack: true });
    run(d.g, 60);
    const whileNear = creaturesOf(d.g).length;
    d.g.person.pos.x += 60;
    run(d.g, 8);
    check('creatures respawn once the player has moved away', whileNear === 0 && creaturesOf(d.g).length === 1, `${whileNear} while camping the spot, ${creaturesOf(d.g).length} after leaving`);
  }
}

// --- Harbour -----------------------------------------------------------------------
{
  const H = HOME.harbor;
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  /** A game with the player at the helm in open water just off the end of the harbour pier. */
  const approach = (kind: KindId = 'brig', dist = 30) => {
    const g = soloGame(1, { x: H.pier.x1 + dist, y: H.pier.y1 - 10 }, kind);
    g.maxEnemies = 0; g.ships = [g.player];
    g.player.sails.notch = 0;
    return g;
  };
  /** Tie a dummy ship up in a berth. */
  const fill = (g: Game, berth: number) => {
    const s = shipAt(g, 0, 0, 'sloop');
    moor(s, H, berth, true);
    return s;
  };

  // A new game starts with the ship tied up, and a moored ship goes nowhere.
  {
    const g = soloGame();
    const p = g.player;
    const at = { x: p.pos.x, y: p.pos.y };
    p.sails.notch = 3;
    run(g, 10);
    check('the ship starts moored in the home harbour and stays put', p.mooring?.berth === 0 && Math.hypot(p.pos.x - at.x, p.pos.y - at.y) < 1e-6 && freeBerths(g, H) === H.berths.length - 1, `moved ${Math.hypot(p.pos.x - at.x, p.pos.y - at.y).toFixed(2)} m under full sail; ${freeBerths(g, H)} of ${H.berths.length} berths free`);
  }

  // Out at sea, holding F is still the jump overboard.
  {
    const g = soloGame(1, SPAWN);
    check('away from a harbour, holding F jumps overboard', dockCheck(g, g.player) === null && holdAction(g, g.local) === 'overboard', `hold action: ${holdAction(g, g.local)}`);
  }

  // Close in, hold F: the ship is hauled into the nearest berth that fits and held there.
  {
    const far = approach('brig', DOCK_RANGE + 10);
    const g = approach();
    const offered = holdAction(g, g.local);
    holdInteract(g, g.local);
    run(g, DOCK_TIME + 0.5);
    const p = g.player;
    const pose = berthPose(H.berths[p.mooring?.berth ?? 0], def(p, 'hull'));
    const off = Math.hypot(p.pos.x - pose.x, p.pos.y - pose.y);
    check('a ship in range docks with a hold of F and ends up lying in a berth', holdAction(far, far.local) === 'overboard' && offered === 'dock' && p.mooring?.berth === 2 && p.mooring.t === 1 && off < 1e-6 && isAtHelm(g.person) && g.events.some((e) => e.type === 'docked'), `offered ${offered}; berth ${p.mooring?.berth}, ${off.toFixed(2)} m from its place; out of range offers ${holdAction(far, far.local)}`);

    // Cast off and sail away; the berth is free again.
    const before = freeBerths(g, H);
    const second = holdAction(g, g.local);
    holdInteract(g, g.local);
    p.sails.notch = 3;
    run(g, 10);
    const gone = Math.hypot(p.pos.x - pose.x, p.pos.y - pose.y);
    check('holding F again casts off and frees the berth', second === 'cast-off' && !p.mooring && gone > 40 && freeBerths(g, H) === before + 1, `sailed ${gone.toFixed(0)} m in 10 s; ${before} then ${freeBerths(g, H)} berths free`);
  }

  // Only a berth long enough will do.
  {
    const sloop = approach('sloop');
    const galleon = approach('galleon');
    const gCheck = dockCheck(galleon, galleon.player);
    holdInteract(galleon, galleon.local);
    holdInteract(sloop, sloop.local);
    const brig = approach();
    fill(brig, 0); fill(brig, 2); // both long berths taken, short ones free
    const bCheck = dockCheck(brig, brig.player);
    const sloop2 = approach('sloop');
    fill(sloop2, 0); fill(sloop2, 2);
    check('a ship docks only if a free berth is long enough for it', sloop.player.mooring !== undefined && gCheck?.refusal === 'too-big' && !galleon.player.mooring && isAboard(galleon.person) && galleon.events.some((e) => e.type === 'dock-refused') && bCheck?.refusal === 'too-big' && dockCheck(sloop2, sloop2.player)?.refusal === null, `sloop docks; galleon: ${gCheck?.refusal}; brig with only short berths free: ${bCheck?.refusal}; sloop there: ok`);
  }

  // Berths are limited: when all are taken nobody else gets in, until one is vacated.
  {
    const g = approach('sloop');
    const hulks = H.berths.map((_, i) => fill(g, i));
    const full = dockCheck(g, g.player);
    const offered = holdAction(g, g.local);
    holdInteract(g, g.local);
    const refused = !g.player.mooring;
    hulks[3].hull.sinking = 0.1; // one of them goes down at its berth
    const after = dockCheck(g, g.player);
    check('a full harbour turns ships away until a berth is vacated', full?.refusal === 'full' && offered === 'refused' && refused && freeBerths(g, H) === 1 && after?.berth === 3, `all ${H.berths.length} taken: ${full?.refusal}; after one sinks: berth ${after?.berth} offered`);
  }
}

// --- Construction ------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  /** A home game with the player at the helm of the moored ship. */
  const fresh = () => {
    const g = soloGame();
    g.maxEnemies = 0; g.ships = [g.player];
    standAtHelm(g.person, g.player);
    return g;
  };
  const count = (g: Game, item: 'timber' | 'iron') => g.player.storage.items[item] ?? 0;
  const isl = HOME.island;
  const east = { x: isl.x + islandRadius(isl, 0) + 5, y: isl.y }; // just off the east shore
  /** Move the player's ship to lie stopped off the east shore. */
  const shipEast = (g: Game) => {
    castOff(g.player);
    g.player.pos.x = east.x + 45; g.player.pos.y = east.y + 40; g.player.motion.vx = g.player.motion.vy = 0; g.player.sails.notch = 0; g.player.sails.set = 0;
  };

  // Where things may go.
  {
    const g = fresh();
    const land = checkPlacement(g, 'chest', 340.3, 459.6);
    const sea = checkPlacement(g, 'chest', 420, 560);
    placeGhost(g, 'chest', 340, 460);
    const taken = checkPlacement(g, 'chest', 340.4, 460.2);
    const shore = checkPlacement(g, 'harbor-small', east.x, east.y);
    const inland = checkPlacement(g, 'harbor-small', isl.x, isl.y);
    const crowded = checkPlacement(g, 'harbor-small', HOME.pier.x0 + 30, HOME.pier.y0);
    check('chests go on a land grid, harbours on a clear shoreline', land.ok && land.x === 340 && land.y === 460 && !sea.ok && !taken.ok && shore.ok && Math.abs(shore.rot) < 0.01 && !inland.ok && !crowded.ok, `sea: "${sea.reason}"; occupied: "${taken.reason}"; inland harbour: "${inland.reason}"; beside home harbour: "${crowded.reason}"`);
  }

  // A person sets things out where they stand, not from across the island.
  {
    const g = fresh();
    const c = g.person;
    putAshore(c, HOME.spawn.x, HOME.spawn.y, HOME.spawn.facing);
    const near = checkPlacement(g, 'chest', c.pos.x - 3, c.pos.y - 3, c.pos);
    const far = checkPlacement(g, 'chest', c.pos.x - 3, c.pos.y - 12, c.pos);
    const before = buildingsOf(g).length;
    applyCommand(g, g.local, { c: 'place', kind: 'chest', x: c.pos.x - 3, y: c.pos.y - 12 });
    const refused = buildingsOf(g).length === before;
    applyCommand(g, g.local, { c: 'place', kind: 'chest', x: c.pos.x - 3, y: c.pos.y - 3 });
    // The home pier's own shore is spoken for, so try the harbour's reach on the east shore: from here it is far off.
    const harbour = checkPlacement(g, 'harbor-small', east.x, east.y, c.pos);
    const onTheSpot = checkPlacement(g, 'harbor-small', east.x, east.y, { x: east.x - 3, y: east.y });
    check('a building can only be set out within reach of whoever places it', near.ok && !far.ok && far.reason === 'Too far away' && refused && buildingsOf(g).length === before + 1 && !harbour.ok && onTheSpot.ok, `${BUILD_REACH} m reach: chest 4 m off ${near.ok ? 'allowed' : 'refused'}, 12 m off "${far.reason}"; harbour across the island "${harbour.reason}", from its own shore ${onTheSpot.ok ? 'allowed' : 'refused'}`);
  }

  // Placing is free and leaves a ghost; the moored ship's crew builds it from the hold.
  {
    const g = fresh();
    const s = placeGhost(g, 'chest', 340, 460)!;
    const atPlace = { timber: count(g, 'timber'), built: s.built };
    run(g, 2);
    check('a ghost costs nothing to place and is built from the ship\'s hold', atPlace.timber === 24 && !atPlace.built && s.built && count(g, 'timber') === 22 && s.storage?.capacity === 200 && g.events.some((e) => e.type === 'built'), `timber 24 at placing, ${count(g, 'timber')} once built`);

    // Out of the ship's reach nothing happens, however long you wait.
    const far = placeGhost(g, 'chest', isl.x, isl.y - 100)!;
    run(g, 20);
    check('a ghost beyond the ship\'s reach waits', !far.built && jobProgress(far) === 0 && count(g, 'timber') === 22 && supplier(g, far) === null, `${Math.hypot(g.player.pos.x - far.x, g.player.pos.y - far.y).toFixed(0)} m from the ship (reach ${SUPPLY_RANGE} m)`);
  }

  // No material, no building; it resumes when the hold has some.
  {
    const g = fresh();
    g.player.storage.items = {};
    const s = placeGhost(g, 'chest', 340, 460)!;
    run(g, 5);
    const stalled = !s.built && s.missing === 'timber';
    addItem(g.player.storage, 'timber', 1);
    run(g, 2);
    const half = jobProgress(s);
    addItem(g.player.storage, 'timber', 1);
    run(g, 2);
    check('building waits for missing materials and resumes', stalled && half === 0.5 && s.built, `stalled on ${stalled ? 'timber' : '?'}, half built with one crate, finished with two`);
  }

  // A ship under way does not supply.
  {
    const g = fresh();
    castOff(g.player);
    g.player.sails.notch = 1;
    run(g, 3);
    const s = placeGhost(g, 'chest', 340, 460)!;
    run(g, 2);
    check('a ship under way does not supply', !s.built && count(g, 'timber') === 24, `moving at ${speed(g.player.motion).toFixed(1)} m/s, ${Math.hypot(g.player.pos.x - s.x, g.player.pos.y - s.y).toFixed(0)} m away`);
  }

  // Build a harbour somewhere new, dock at it, improve it, then take it down.
  {
    const g = fresh();
    const s = placeGhost(g, 'harbor-small', east.x, east.y)!;
    run(g, 10);
    const waited = !s.built;
    shipEast(g);
    run(g, 5);
    const h = getHarbor(g.harbors, s.id);
    const afterBuild = { timber: count(g, 'timber'), iron: count(g, 'iron') };
    check('a harbour is built once the ship lies off the site', waited && s.built && !!h && h.berths.length === 2 && g.harbors.length === 2 && afterBuild.timber === 16 && afterBuild.iron === 6, `hold after: ${afterBuild.timber} timber, ${afterBuild.iron} iron; ${g.harbors.length} harbours in the world`);

    const offer = dockCheck(g, g.player);
    holdInteract(g, g.local);
    run(g, DOCK_TIME + 0.5);
    const berth = g.player.mooring?.berth;
    const lying = { x: g.player.pos.x, y: g.player.pos.y };
    check('ships can dock at a player-built harbour', offer?.harbor.id === s.id && g.player.mooring?.harbor === s.id && g.player.mooring.t === 1, `docked in berth ${berth} of ${h?.name}`);

    // Improve it: costs the difference, and the moored ship stays where she is.
    const why = markUpgrade(s);
    run(g, 8);
    const big = getHarbor(g.harbors, s.id);
    check('upgrading costs the difference and keeps moored ships in place', why === '' && s.kind === 'harbor-large' && s.upgrade === null && big?.berths.length === 4 && count(g, 'timber') === 4 && count(g, 'iron') === 2 && g.player.mooring?.berth === berth && Math.hypot(g.player.pos.x - lying.x, g.player.pos.y - lying.y) < 1e-6 && upgradeBlock(s) !== '', `now a ${kindDef(s.kind).name} with ${big?.berths.length} berths; hold ${count(g, 'timber')} timber, ${count(g, 'iron')} iron`);

    // Take it down: not while a ship is moored; afterwards the materials come back.
    const refused = markDemolish(g, s);
    castOff(g.player);
    const allowed = markDemolish(g, s);
    run(g, 1);
    check('removing a building returns its materials, but not from under a moored ship', refused !== '' && allowed === '' && !buildingsOf(g).includes(s) && g.harbors.length === 1 && getHarbor(g.harbors, s.id) === undefined && count(g, 'timber') === 24 && count(g, 'iron') === 8, `first try: "${refused}"; then removed, hold back to ${count(g, 'timber')} timber, ${count(g, 'iron')} iron`);
  }

  // Cancelling a half-supplied ghost gives back what was delivered.
  {
    const g = fresh();
    shipEast(g);
    const s = placeGhost(g, 'harbor-small', east.x, east.y)!;
    run(g, 1.2);
    const part = jobProgress(s);
    const inHold = count(g, 'timber') + count(g, 'iron');
    cancelJob(g, s);
    check('cancelling a ghost returns what was delivered', part > 0 && part < 1 && inHold < 32 && !buildingsOf(g).includes(s) && count(g, 'timber') === 24 && count(g, 'iron') === 8, `${Math.round(part * 100)}% supplied when cancelled; hold restored`);
    const g2 = soloGame();
    check('a new game starts with only the home harbour', g2.harbors.length === 1 && buildingsOf(g2).length === 1 && buildingsOf(g2)[0].fixed === true && demolishBlock(g2, buildingsOf(g2)[0]) !== '', `${g2.harbors.length} harbour`);
  }
}

// --- Storehouses -------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const hold = g.player.storage;
  const isl = HOME.island;

  // Built like anything else, from the moored ship.
  const house = placeGhost(g, 'storehouse', 350, 440)!;
  const plannedSupplies = sources(g, { x: isl.x, y: isl.y - 100 }).length;
  run(g, 6);
  check('a storehouse is built from the ship and starts empty', house.built && house.storage?.capacity === 2500 && storageUsed(house.storage) === 0 && plannedSupplies === 0 && (hold.items.timber ?? 0) === 14, `capacity ${house.storage?.capacity}; hold left with ${hold.items.timber} timber, ${hold.items.iron} iron`);

  // With the ship lying in its area, the storehouse trades with the hold; otherwise with the pack.
  const other = counterpart(g, house, g.local);
  for (const st of storageStacks(hold)) transfer(hold, house.storage!, st.id, st.qty);
  const stored = { timber: house.storage!.items.timber ?? 0, iron: house.storage!.items.iron ?? 0 };
  check('a storehouse unloads a ship lying anywhere in its area', other.storage === hold && storageUsed(hold) === 0 && stored.timber === 14 && stored.iron === 6, `took ${stored.timber} timber and ${stored.iron} iron from a ship ${Math.hypot(g.player.pos.x - house.x, g.player.pos.y - house.y).toFixed(0)} m away`);

  // It supplies sites the ship could never reach, with the hold empty.
  const far = placeGhost(g, 'chest', isl.x, isl.y - 100)!;
  const dist = Math.hypot(far.x - house.x, far.y - house.y);
  run(g, 2);
  check('a storehouse supplies building sites across the island', far.built && supplier(g, far) === null && (house.storage!.items.timber ?? 0) === 12 && dist > SUPPLY_RANGE, `chest built ${dist.toFixed(0)} m from the storehouse and ${Math.hypot(g.player.pos.x - far.x, g.player.pos.y - far.y).toFixed(0)} m from the ship`);

  // But its reach is a distance, not "the island".
  const edge = sources(g, { x: house.x + STOREHOUSE_RANGE - 1, y: house.y }).length;
  const beyond = sources(g, { x: house.x + STOREHOUSE_RANGE + SUPPLY_RANGE + 200, y: house.y }).length;
  check('a storehouse reaches a fixed distance', edge >= 1 && beyond === 0, `reach ${STOREHOUSE_RANGE} m`);

  // Improving it holds more and keeps what it held; it can pay for that out of its own stock.
  house.storage!.items.timber = 40; house.storage!.items.iron = 14;
  markUpgrade(house);
  run(g, 8);
  const second = { kind: house.kind, cap: house.storage!.capacity, timber: house.storage!.items.timber };
  markUpgrade(house);
  run(g, 20);
  check('each upgrade holds more and keeps the contents', second.kind === 'storehouse-2' && second.cap === 8000 && second.timber === 26 && house.kind === 'storehouse-3' && house.storage!.capacity === 25000 && storageUsed(house.storage!) === 0 && upgradeBlock(house) !== '', `2500 → ${second.cap} → ${house.storage!.capacity}; timber 40 → ${second.timber} → ${house.storage!.items.timber ?? 0}`);

  // Opening it: only when standing at it, and with the pack when no ship lies in reach.
  const c = g.person;
  const away = nearContainer(g, g.local);
  c.pos.x = house.x; c.pos.y = house.y + 5;
  const at = nearContainer(g, g.local);
  standAtHelm(g.person, g.player);
  castOff(g.player); g.player.sails.notch = 3;
  run(g, 3);
  g.person.place = { at: 'ashore' };
  check('a container opens only when you stand at it, and trades with your pack when no ship is stopped in reach', away === null && at === house && counterpart(g, house, g.local).storage === c.storage, `counterpart with the ship under way: ${counterpart(g, house, g.local).name}`);
}

// --- Inspecting things --------------------------------------------------------------
{
  const g = soloGame();
  const c = g.person;
  const m = creaturesOf(g)[0];
  const enemy = g.ships.find((s) => s.owner === undefined)!;
  dropItems(g, c.pos.x + 3, c.pos.y - 3, 'tusk', 1, 0);
  const d = drops(g)[drops(g).length - 1];
  const chest = placeGhost(g, 'chest', 340, 460)!;
  const home = buildingsOf(g)[0];

  // One call finds whatever is at a point, whatever kind it is.
  const picks = [pickAt(g, m.x, m.y), pickAt(g, d.x, d.y), pickAt(g, enemy.pos.x, enemy.pos.y), pickAt(g, g.player.pos.x, g.player.pos.y), pickAt(g, chest.x, chest.y), pickAt(g, HOME.pier.x1, HOME.pier.y1 - 2), pickAt(g, c.pos.x - 20, c.pos.y - 20)];
  const kinds = picks.map((r) => r?.kind ?? 'nothing').join(', ');
  check('a click finds creatures, loot, ships, buildings and the home harbour alike', kinds === 'creature, drop, ship, ship, building, building, nothing' && picks[0]?.id === m.id && picks[3]?.id === g.player.id && picks[5]?.id === home.id, kinds);

  // Every kind describes itself in the same shape, with its distance.
  const all = picks.slice(0, 6).map((r) => inspect(g, r!, g.local)!);
  const titled = all.every((v) => v.info.title.length > 0 && v.info.r > 0 && v.info.lines.some((l) => l.t === 'text' && l.left === 'Distance'));
  const enemyInfo = inspect(g, { kind: 'ship', id: enemy.id }, g.local)!;
  const hidden = enemyInfo.info.lines.some((l) => l.t === 'text' && l.left.startsWith('Cargo unknown'));
  check('everything describes itself the same way, and strangers keep their secrets', titled && hidden && all[0].info.title === m.kind.name && all[5].info.title === 'Home Harbour', all.map((v) => v.info.title).join(' | '));

  // Actions are offered as data and carried out by id.
  const ghostActs = inspect(g, picks[4]!, g.local)!.actions.map((a) => a.id).join(',');
  const homeActs = inspect(g, picks[5]!, g.local)!.actions;
  const result = act(g, picks[4]!, 'cancel', g.local);
  const gone = inspect(g, picks[4]!, g.local) === null && !buildingsOf(g).includes(chest);
  const refused = act(g, picks[5]!, 'remove', g.local);
  check('actions come as data and are carried out by id; ones not on offer do nothing', ghostActs === 'cancel' && result.deselect === true && gone && homeActs.some((a) => a.id === 'remove' && !a.enabled) && refused.deselect === undefined && buildingsOf(g).includes(home) && !home.demolish, `ghost offers: ${ghostActs}; home harbour: "${homeActs.find((a) => a.id === 'remove')?.label}"`);

  // A storehouse offers to open only when you stand at it, and opening is handed back to the client.
  const house = placeGhost(g, 'storehouse', 350, 440)!;
  for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const ref = { kind: 'building' as const, id: house.id };
  const farOpen = inspect(g, ref, g.local)!.actions.find((a) => a.id === 'open');
  c.pos.x = house.x; c.pos.y = house.y + 5;
  const nearOpen = inspect(g, ref, g.local)!.actions.find((a) => a.id === 'open');
  check('what is on offer depends on where you stand', farOpen?.enabled === false && nearOpen?.enabled === true && act(g, ref, 'open', g.local).open === house && inspect(g, ref, g.local)!.actions.some((a) => a.id === 'upgrade' && !!a.note), `far: "${farOpen?.label}"; near: "${nearOpen?.label}"`);
}

// --- Starting at home ----------------------------------------------------------------
{
  const g = soloGame();
  g.maxEnemies = 0;
  g.ships = [g.player];
 
  const ship = g.player;
  const c = g.person;
  const berth = { x: ship.pos.x, y: ship.pos.y };
  check('starts on the home beach, off the ship', !isAboard(c) && !isAtHelm(c) && !!nearIsland(c.pos.x, c.pos.y, 0), `${Math.hypot(c.pos.x - ship.pos.x, c.pos.y - ship.pos.y).toFixed(0)} m from the ship`);

  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const drift = Math.hypot(ship.pos.x - berth.x, ship.pos.y - berth.y);
  check('ship stays in its berth', drift < 0.5 && !ship.hull.aground, `drifted ${drift.toFixed(2)} m`);

  // Walk down the pier: dry all the way, and able to board from it.
  let wet = 0, t = 0;
  while (availableAction(c, ship) !== 'board' && t < 30) {
    tick(g, { turn: 0, moveX: HOME.pier.x1 - c.pos.x, moveY: HOME.pier.y1 - c.pos.y }, STEP);
    if (isSwimming(c)) wet++;
    t += STEP;
  }
  const onPier = !nearIsland(c.pos.x, c.pos.y, 0) && onLand(g.harbors, c.pos.x, c.pos.y);
  check('can walk down the pier without getting wet', wet === 0 && t < 30, `reached boarding range in ${t.toFixed(1)} s`);
  const boarded = interact(g, g.local);
  check('boards from the pier and takes the helm', onPier && boarded === 'board' && isAtHelm(c), `action ${boarded}`);

  // Jumping from the helm should land on the pier, not in the water on the far side.
  goOverboard(c, ship, g.harbors);
  check('going overboard at the berth steps onto the pier', !isSwimming(c) && onLand(g.harbors, c.pos.x, c.pos.y), isSwimming(c) ? 'landed in the water' : 'landed dry');

  // Sail out, come back and ram the pier side-on: the ship must not pass through it.
  interact(g, g.local);
  ship.pos.x = HOME.pier.x1 + 60; ship.pos.y = HOME.pier.y1 - 20; ship.heading = Math.PI; ship.sails.notch = 3;
  let minGap = 99;
  for (let i = 0; i < 30 / STEP; i++) {
    sail(ship, 0, STEP);
    collideShip(ship, HOME_ONLY, STEP);
    minGap = Math.min(minGap, Math.abs(ship.pos.x - HOME.pier.x1));
  }
  check('ships cannot sail through the pier', ship.pos.x > HOME.pier.x1 && minGap > HOME.pier.width / 2, `stopped ${minGap.toFixed(1)} m from its centreline`);
}

// --- More than one ship ----------------------------------------------------------------
{
  // Out at sea, at the helm of a brig; a sloop of hers lies stopped a little way off.
  const g = soloGame(1, { x: HOME.pier.x1 + 600, y: HOME.pier.y1 + 900 });
  const me = g.local;
  const c = g.person;
  const brig = g.player;
  addItem(brig.storage, 'timber', 5);
  const sloop = addShip(g, me, 'sloop');
  const atHome = sloop.mooring?.harbor === HOME.harbor.id;
  check('another ship arrives at home: hers, empty, and not the one she sails', fleet(g, me).length === 2 && sloop.owner === me.id && storageUsed(sloop.storage) === 0 && atHome && me.ship === brig, `${fleet(g, me).map((s) => kindDef(s.kind).name).join(' and ')}; the sloop is ${atHome ? 'in a home berth' : 'not berthed'}`);

  castOff(sloop);
  sloop.pos.x = brig.pos.x + 80; sloop.pos.y = brig.pos.y; sloop.heading = 0;
  addItem(sloop.storage, 'rum', 2);
  const beside = (s: typeof brig) => { c.pos.x = s.pos.x - Math.sin(s.heading) * (def(s, 'hull').beam / 2 + 1); c.pos.y = s.pos.y + Math.cos(s.heading) * (def(s, 'hull').beam / 2 + 1); };
  const run = (seconds: number, turn = 0) => { for (let i = 0; i < seconds / STEP; i++) tick(g, { turn }, STEP); };

  // Left alone, the sloop goes nowhere, and the world does not mistake her for an enemy.
  brig.sails.notch = 3;
  const sloopAt = { x: sloop.pos.x, y: sloop.pos.y };
  run(20);
  const strangers = g.ships.filter((s) => s.owner === undefined).length;
  check('a ship with nobody aboard lies where she was left', Math.hypot(sloop.pos.x - sloopAt.x, sloop.pos.y - sloopAt.y) < 1 && speed(brig.motion) > 3 && strangers === g.maxEnemies, `the sloop moved ${Math.hypot(sloop.pos.x - sloopAt.x, sloop.pos.y - sloopAt.y).toFixed(2)} m while the brig made ${speed(brig.motion).toFixed(1)} m/s; ${strangers} enemy ships`);

  // Over the side, across to the sloop, and up: now the sloop answers the helm and the brig is the one left.
  interact(g, g.local);
  goOverboard(c, brig, g.harbors);
  beside(g.ships.find((s) => s.owner === undefined)!);
  const stranger = action(g, g.local);
  beside(sloop);
  const offered = action(g, g.local);
  interact(g, g.local);
  const took = me.ship === sloop && g.player === sloop && isAboard(c) && isAtHelm(c);
  sloop.sails.notch = 3;
  run(15, 1);
  const brigAt = { x: brig.pos.x, y: brig.pos.y };
  const h0 = sloop.heading;
  run(10, 1);
  check('she can board any ship of hers, and the one she boards is the one she sails', stranger === null && offered === 'board' && took && speed(sloop.motion) > 3 && sloop.heading !== h0 && speed(brig.motion) < 0.2 && Math.hypot(brig.pos.x - brigAt.x, brig.pos.y - brigAt.y) < 1, `beside a stranger: ${stranger}; beside her sloop: ${offered}; sloop at ${speed(sloop.motion).toFixed(1)} m/s, brig at ${speed(brig.motion).toFixed(2)} m/s`);

  // She is told what is in every hold of hers, and each ship says whose it is.
  const sent = JSON.parse(JSON.stringify(encode(g, me, 1, 0, [], true)));
  const seenWorld = decode(sent, sent.buildings);
  const seen = seenBy(seenWorld, playerById(seenWorld, me.id)!);
  const far = inspect(g, { kind: 'ship', id: brig.id }, g.local)!;
  check('both ships are hers on the wire and in the detail view, cargo and all', seen.local.ship.id === sloop.id && seen.ships.filter((s) => s.owner === me.id).length === 2 && seen.ships.find((s) => s.id === brig.id)!.storage.items.timber === 5 && seen.player.storage.items.rum === 2 && far.info.title.startsWith('Your ship') && far.info.lines.some((l) => l.t === 'text' && l.left === 'Timber') && far.info.lines.some((l) => l.t === 'text' && l.right === 'Nobody aboard'), `${far.info.title}; brig's timber as seen over the wire: ${seen.ships.find((s) => s.id === brig.id)!.storage.items.timber}`);

  // Losing the ship she is not aboard leaves her where she is. Losing the one under her puts her on the beach.
  brig.hull.sinking = 1e-6;
  run(SINK_TIME + 1);
  const brigHome = brig.hull.sinking === 0 && brig.health.hp === def(brig, 'health').max && Math.hypot(brig.pos.x - HOME.pier.x1, brig.pos.y - HOME.pier.y1) < 400;
  const stillSailing = isAboard(c) && me.ship === sloop && sloop.hull.sinking === 0;
  sloop.hull.sinking = 1e-6;
  run(SINK_TIME + 1);
  check('a sunk ship comes back at home whether or not she was aboard', brigHome && stillSailing && !isAboard(c) && onLand(g.harbors, c.pos.x, c.pos.y) && sloop.hull.sinking === 0 && fleet(g, me).length === 2, `brig back at home: ${brigHome}; she sailed on in the sloop: ${stillSailing}; then ashore: ${!isAboard(c)}`);
}

// --- Grenades --------------------------------------------------------------------
{
  const run = (g: Game, sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const count = (g: Game, type: string) => g.events.filter((e) => e.type === type).length;
  /** The player walking the deck of their ship, stopped in open water, with a motionless hulk 16 m off the beam. */
  const atSea = () => {
    const g = soloGame(1, SPAWN);
    g.ships = [g.player];
   
    g.maxEnemies = 0;
    stow(g.player.sails); drive(g.player.motion, 0, 0);
    standOnDeck(g.person, g.player, helmPosition(g.player).x, 0);
    const hulk = shipAt(g, g.player.pos.x + 16, g.player.pos.y, 'brig', 99);
    hulk.sails.notch = 0;
    run(g, STEP);
    return { g, hulk, me: g.local, c: g.person };
  };

  // Onto a deck: it goes off and the ship is hurt. Into the sea beside her: nothing, however close.
  const deck = atSea();
  const had = deck.c.storage.items.grenade;
  const threw = throwGrenade(deck.g, deck.me, deck.hulk.pos.x, deck.hulk.pos.y);
  const again = throwGrenade(deck.g, deck.me, deck.hulk.pos.x, deck.hulk.pos.y);
  const inAir = grenadesIn(deck.g).length;
  run(deck.g, 1);
  check('everyone starts with a few grenades, and a throw uses one', had === STARTING_GRENADES && threw && deck.c.storage.items.grenade === had - 1, `started with ${had}, ${deck.c.storage.items.grenade} after a throw`);
  check('a grenade thrown onto a deck goes off and hurts the ship', inAir === 1 && grenadesIn(deck.g).length === 0 && count(deck.g, 'explode') === 1 && deck.hulk.health.hp < def(deck.hulk, 'health').max && deck.g.player.health.hp === def(deck.g.player, 'health').max, `${count(deck.g, 'explode')} explosion; hulk on ${deck.hulk.health.hp}/${def(deck.hulk, 'health').max}, thrower's ship on ${deck.g.player.health.hp}/${def(deck.g.player, 'health').max}`);
  check('a second grenade cannot follow straight after the first', !again, `second throw at once: ${again ? 'thrown' : 'refused'}`);

  const wet = atSea();
  // A spot in the water a metre and a half off the hulk's side: well inside the blast, had it gone off.
  const side = { x: wet.hulk.pos.x - def(wet.hulk, 'hull').beam / 2 - 1.5, y: wet.hulk.pos.y };
  const close = pointInHull(wet.hulk, side.x, side.y, BLAST_RADIUS) && !pointInHull(wet.hulk, side.x, side.y, 0) && !pointInHull(wet.g.player, side.x, side.y, 0);
  throwGrenade(wet.g, wet.me, side.x, side.y);
  run(wet.g, 1);
  check('a grenade that lands in the sea beside a ship only splashes', close && count(wet.g, 'splash') === 1 && count(wet.g, 'explode') === 0 && wet.hulk.health.hp === def(wet.hulk, 'health').max, `landed ${close ? 'within' : 'NOT within'} the blast of her hull: ${count(wet.g, 'splash')} splash, ${count(wet.g, 'explode')} explosion, hulk on ${wet.hulk.health.hp}/${def(wet.hulk, 'health').max}`);

  // Too far: it comes down at the end of the throw, short of where it was aimed.
  const long = atSea();
  throwGrenade(long.g, long.me, long.c.pos.x - 100, long.c.pos.y);
  const from = { x: long.c.pos.x, y: long.c.pos.y };
  run(long.g, 1);
  const fell = long.g.events.find((e) => e.type === 'splash') as { x: number; y: number } | undefined;
  const went = fell ? Math.hypot(fell.x - from.x, fell.y - from.y) : NaN;
  check('a grenade thrown at somewhere out of reach falls short', Math.abs(went - THROW_RANGE) < 0.01, `aimed 100 m off, came down ${went.toFixed(1)} m off`);

  // Who may throw, and when.
  const who = atSea();
  const onDeck = who.c.place;
  standAtHelm(who.c, who.g.player);
  const atHelm = throwGrenade(who.g, who.me, who.hulk.pos.x, who.hulk.pos.y);
  who.c.place = { at: 'swimming' };
  const swimming = throwGrenade(who.g, who.me, who.hulk.pos.x, who.hulk.pos.y);
  who.c.place = onDeck;
  let thrown = 0;
  for (let i = 0; i < STARTING_GRENADES + 2; i++) {
    applyCommand(who.g, who.me, { c: 'throw', x: who.hulk.pos.x, y: who.hulk.pos.y });
    thrown += grenadesIn(who.g).length;
    run(who.g, THROW_TIME + 0.1);
  }
  check('no throwing from the wheel or the water, and none once they are gone', !atHelm && !swimming && thrown === STARTING_GRENADES && !who.c.storage.items.grenade, `at the helm: ${atHelm}; swimming: ${swimming}; ${thrown} thrown by command out of ${STARTING_GRENADES + 2} tries`);

  // The last of a ship's strength: she sinks, and the thrower is credited.
  const kill = atSea();
  kill.hulk.health.hp = 1;
  throwGrenade(kill.g, kill.me, kill.hulk.pos.x, kill.hulk.pos.y);
  run(kill.g, 1);
  check('a grenade can sink a ship, to the thrower\'s credit', kill.hulk.hull.sinking > 0 && kill.me.kills === 1, `hulk sinking: ${kill.hulk.hull.sinking > 0}; kills ${kill.me.kills}`);

  // Ashore: thrown onto the pier beside a moored ship, it hurts her, even though she is the thrower's own.
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const spot = pierClosest(HOME.pier, g.player.pos.x, g.player.pos.y);
  const beside = onLand(g.harbors, spot.x, spot.y) && pointInHull(g.player, spot.x, spot.y, BLAST_RADIUS) && !pointInHull(g.player, spot.x, spot.y, 0);
  const far = Math.hypot(spot.x - g.person.pos.x, spot.y - g.person.pos.y);
  // Walk to within a throw of it, staying on the pier.
  if (far > THROW_RANGE) { g.person.pos.x = spot.x; g.person.pos.y = spot.y; }
  const ashore = !isAboard(g.person) && throwGrenade(g, g.local, spot.x, spot.y);
  run(g, 1);
  check('a grenade that goes off on the pier hurts the ship moored beside it, the thrower\'s own included', beside && ashore && count(g, 'explode') === 1 && g.player.health.hp < def(g.player, 'health').max, `pier spot ${beside ? 'beside' : 'NOT beside'} her hull; thrown: ${ashore}; ship on ${g.player.health.hp}/${def(g.player, 'health').max}`);

  // Online, a grenade is drawn between the two latest pictures of it, and one just thrown never appears behind the hand.
  const net = atSea();
  throwGrenade(net.g, net.me, net.hulk.pos.x, net.hulk.pos.y);
  run(net.g, 0.2);
  const s1 = structuredClone(encode(net.g, net.me, 1, 0, [], false));
  run(net.g, 0.05);
  const s2 = structuredClone(encode(net.g, net.me, 2, 0, [], false));
  const mid = grenadesIn(between(s1, s2, 0.5, -0.025))[0];
  const fresh = grenadesIn(between({ ...s1, entities: [] }, s1, 0, -5))[0];
  const [g1, g2] = [grenadesIn(s1)[0], grenadesIn(s2)[0]];
  // Where it left the hand: back along its path by as long as it has been in the air.
  const hand = { x: g1.x - g1.vx * g1.age, y: g1.y - g1.vy * g1.age };
  const out = (g: { x: number; y: number }) => Math.hypot(g.x - hand.x, g.y - hand.y);
  const seen = grenadesIn(decode(s2, [])).length;
  check('a grenade in flight reaches the client and is drawn half-way between two snapshots', seen === 1 && Math.abs(mid.x - (g1.x + g2.x) / 2) < 1e-9 && Math.abs(fresh.age) < 1e-9 && out(fresh) < 1e-9, `client sees ${seen}; half-way at ${out(mid).toFixed(2)} m out (snapshots at ${out(g1).toFixed(2)} and ${out(g2).toFixed(2)}); wound back too far: ${out(fresh).toFixed(2)} m out`);

  // Coming aboard, the grenades stay in your pockets.
  const b = atSea();
  check('grenades stay on you aboard', isAboard(b.c) && b.c.storage.items.grenade === STARTING_GRENADES, `aboard with ${b.c.storage.items.grenade}`);
}

// --- Kinds -------------------------------------------------------------------------
check('every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');

// --- Entities on the wire -----------------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  dropItems(g, g.player.pos.x + 50, g.player.pos.y, 'timber', 3, 4);
  const s1 = structuredClone(encode(g, g.local, 1, 0, [], false));
  for (let i = 0; i < 3; i++) tick(g, { turn: 0 }, STEP);
  const s2 = structuredClone(encode(g, g.local, 2, 0, [], false));
  const drop = (snap: { entities: Entity[] }) => snap.entities.filter((e) => e.kind === 'drop');
  const [e1, e2] = [drop(s1)[0], drop(s2)[0]];
  const mid = drop(between(s1, s2, 0.5, -0.025))[0];
  const seen = drop(decode(s2, []));
  const moved = Math.hypot(e2.pos!.x - e1.pos!.x, e2.pos!.y - e1.pos!.y);
  const halfway = Math.abs(mid.pos!.x - (e1.pos!.x + e2.pos!.x) / 2) < 1e-9 && Math.abs(mid.pos!.y - (e1.pos!.y + e2.pos!.y) / 2) < 1e-9;
  check('loose goods reach the client as an entity, and are drawn half-way between two snapshots', seen.length === 1 && seen[0].kind === 'drop' && seen[0].stack?.qty === 3 && moved > 0 && halfway, `client sees ${seen.length} ${seen[0]?.kind} of ${seen[0]?.stack?.qty} ${seen[0]?.stack?.item}; it drifted ${moved.toFixed(3)} m between the two`);
}

// A ship crosses the wire as an entity. What she carries is told only to whoever she belongs to, and how she patrols to nobody.
{
  const g = soloGame(1, SPAWN);
  const snap = structuredClone(encode(g, g.local, 1, 0, [], true));
  const sent = snap.entities.filter((e) => e.hull);
  const mine = sent.filter((e) => e.owner === g.local.id);
  const others = sent.filter((e) => e.owner === undefined);
  const laden = g.ships.filter((s) => s.owner === undefined && storageUsed(s.storage) > 0).length;
  const seen = seenBy(decode(snap, snap.buildings!), g.local);
  const shown = seen.ships.filter((s) => s.owner === undefined);
  check('a ship is sent as an entity, and only her owner is told what she carries', sent.length === g.ships.length && mine.length === 1 && !!mine[0].storage && others.length === ENEMY_KINDS.length && laden === others.length && others.every((e) => !e.storage && !e.patrol && !!e.sails && !!e.guns) && shown.every((s) => storageUsed(s.storage) === 0 && s.storage.capacity > 0), `${sent.length} ships sent; ${others.filter((e) => e.storage).length} of ${others.length} enemy holds told; ${others.filter((e) => e.patrol).length} patrols told`);
}

// A person crosses the wire as an entity too. Everyone sees what is in their hand; only they are told what else they carry.
{
  const g = soloGame();
  const other = addPlayer(g, 'Other');
  addItem(other.person.storage, 'cutlass', 1);
  tick(g, { turn: 0 }, STEP);
  const snap = structuredClone(encode(g, g.local, 1, 0, [], true));
  const people = snap.entities.filter((e) => e.place);
  const mine = people.find((e) => e.owner === g.local.id);
  const theirs = people.find((e) => e.owner === other.id);
  const seen = decode(snap, snap.buildings!);
  const them = playerById(seen, other.id)!.person;
  check('a person is sent as an entity, and only they are told what they carry', people.length === 2 && (mine?.storage?.items.grenade ?? 0) === STARTING_GRENADES && !!mine?.thrower && !!theirs && !theirs.storage && !theirs.thrower && theirs.fighter?.wielding === 'cutlass' && them.id === other.person.id && storageUsed(them.storage) === 0 && them.place.at === 'ashore', `${people.length} people sent; the other's pack told: ${!!theirs?.storage}; seen holding a ${theirs?.fighter?.wielding}`);
}

// --- Orders ---------------------------------------------------------------------------
// A ship of the player's with nobody aboard can be sent somewhere. She casts off, sails there and stops.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const sloop = addShip(g, me, 'sloop');
  const other = addPlayer(g, 'Other');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const a = off(260, 0);
  const b = off(260, 160);
  const run = (sec: number) => { for (let i = 0; i < sec / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const far = (p: { x: number; y: number }) => Math.hypot(sloop.pos.x - p.x, sloop.pos.y - p.y);

  // What may not be ordered.
  applyCommand(g, other, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  const stranger = sloop.orders!.length;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', x: HOME.island.x, y: HOME.island.y } });
  const ashore = sloop.orders!.length;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'dance' } });
  applyCommand(g, me, { c: 'order', unit: g.ships.find((s) => s.owner === other.id)!.id, order: { do: 'move', ...a } });
  const theirs = g.ships.find((s) => s.owner === other.id)!.orders!.length;
  check('only her owner can order a ship, and only to open water', stranger === 0 && ashore === 0 && sloop.orders!.length === 0 && theirs === 0, `orders taken from a stranger: ${stranger}; to the middle of the island: ${ashore}; for someone else's ship: ${theirs}`);

  // There and stopped, then on to a second point given with the first still to do.
  const wasMoored = !!sloop.mooring;
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...b }, queue: true });
  const given = sloop.orders!.length;
  const told = inspect(g, { kind: 'ship', id: sloop.id }, me)!;
  const snap = structuredClone(encode(g, me, 1, 0, [], false));
  const seenByOther = structuredClone(encode(g, other, 1, 0, [], false));
  let atA = false;
  for (let i = 0; i < 240 / STEP && sloop.orders!.length > 0; i++) { tick(g, { turn: 0 }, STEP); if (sloop.orders!.length === 1 && !atA) atA = far(a) < ARRIVE + 1; }
  run(10);
  check('a ship under orders casts off, sails to each point in turn and stops at the last', wasMoored && given === 2 && atA && !sloop.mooring && far(b) < ARRIVE + 15 && speed(sloop.motion) < 0.5 && sloop.orders!.length === 0, `given ${given} orders while ${wasMoored ? 'moored' : 'adrift'}; passed the first: ${atA}; ended ${far(b).toFixed(0)} m from the second at ${speed(sloop.motion).toFixed(2)} m/s`);
  check('her owner is told her orders, in the detail view and on the wire, and nobody else is', told.info.lines.some((l) => l.t === 'text' && l.left === 'Orders') && told.actions.some((x) => x.id === 'stop') && snap.entities.find((e) => e.id === sloop.id)?.orders?.length === 2 && seenByOther.entities.find((e) => e.id === sloop.id)?.orders === undefined, `detail view: ${told.info.lines.some((l) => l.t === 'text' && l.left === 'Orders')}; sent to her owner: ${snap.entities.find((e) => e.id === sloop.id)?.orders?.length}; to another: ${seenByOther.entities.find((e) => e.id === sloop.id)?.orders?.length}`);

  // Calling them off, and taking the wheel, both end her orders.
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  run(1);
  applyCommand(g, me, { c: 'act', ref: { kind: 'ship', id: sloop.id }, id: 'stop' });
  const calledOff = sloop.orders!.length;
  run(15);
  const lying = speed(sloop.motion);
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  putAshore(me.person, sloop.pos.x, sloop.pos.y + def(sloop, 'hull').beam / 2 + 1, 0);
  me.person.place = { at: 'swimming' };
  const boarded = interact(g, me);
  run(0.1);
  applyCommand(g, me, { c: 'order', unit: sloop.id, order: { do: 'move', ...a } });
  check('calling off her orders stops her, and she takes none with her owner aboard', calledOff === 0 && lying < 0.5 && boarded === 'board' && me.ship === sloop && sloop.orders!.length === 0, `orders after calling off: ${calledOff}, then lying at ${lying.toFixed(2)} m/s; ${boarded}; orders with her owner aboard: ${sloop.orders!.length}`);
}

// A ship of the player's with nobody aboard can be sent against another ship. She chases, turns her side to her and fires until she goes down.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const escort = addShip(g, me, 'brig');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const attack = (target: number, queue = false) => applyCommand(g, me, { c: 'order', unit: escort.id, order: { do: 'attack', target }, queue });
  const hunt = (prey: { hull: { sinking: number } }, sec: number) => { let t = 0; while (t < sec && prey.hull.sinking === 0) { tick(g, { turn: 0 }, STEP); t += STEP; } return t; };

  // What may not be attacked.
  attack(escort.id);
  attack(g.player.id);
  attack(me.person.id);
  attack(987654);
  const refused = escort.orders!.length;

  // One lying still, then one under sail.
  const still = shipAt(g, off(320, 80).x, off(320, 80).y, 'sloop');
  orderSail(still.sails, 0);
  const sailing = shipAt(g, off(420, -150).x, off(420, -150).y, 'brig');
  face(sailing, out + Math.PI / 2);
  attack(still.id);
  attack(sailing.id, true);
  const told = inspect(g, { kind: 'ship', id: escort.id }, me)!.info.lines.find((l) => l.t === 'text' && l.left === 'Orders');
  const first = hunt(still, 150);
  tick(g, { turn: 0 }, STEP);
  const between = escort.orders!.length;
  const second = hunt(sailing, 300);
  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('only another ship can be attacked: not herself, not one of her owner\'s, and nothing that is not a ship', refused === 0, `orders taken: ${refused}`);
  check('a ship ordered to attack sinks one ship after another, and then lies to', still.hull.sinking > 0 && between === 1 && sailing.hull.sinking > 0 && me.kills === 2 && escort.orders!.length === 0 && speed(escort.motion) < 0.5 && escort.hull.sinking === 0, `the one lying still sunk: ${still.hull.sinking > 0} after ${first.toFixed(0)} s; then ${between} order left; the one under sail sunk: ${sailing.hull.sinking > 0} after ${second.toFixed(0)} s; kills ${me.kills}; then lying at ${speed(escort.motion).toFixed(2)} m/s with ${escort.orders!.length} orders`);
  check('her detail view says what she is attacking', told?.t === 'text' && /Attacking a sloop/.test(told.right ?? '') && /then 1 more/.test(told.right ?? ''), `Orders: ${told?.t === 'text' ? told.right : ''}`);
}

// A ship of the player's with nobody aboard can be sent to gather loose goods. She takes those she was pointed at, then what else floats close by.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const me = g.local;
  const escort = addShip(g, me, 'brig');
  const out = HOME.spawn.facing;
  const head = { x: HOME.pier.x1, y: HOME.pier.y1 };
  const off = (along: number, across: number) => ({ x: head.x + Math.cos(out) * along - Math.sin(out) * across, y: head.y + Math.sin(out) * along + Math.cos(out) * across });
  const gather = (from: number, queue = false) => applyCommand(g, me, { c: 'order', unit: escort.id, order: { do: 'gather', from }, queue });
  const stacks = () => [...each(g, 'pos', 'stack')];
  const before = stacks().length;
  dropItems(g, off(260, 0).x, off(260, 0).y, 'timber', 18, 14);
  const wreck = stacks().slice(before);
  dropItems(g, off(260, 420).x, off(260, 420).y, 'iron', 6, 0);
  const far = stacks().at(-1)!;
  dropItems(g, HOME.island.x, HOME.island.y, 'rum', 1, 0);
  const inland = stacks().at(-1)!;

  // What may not be gathered.
  gather(g.player.id);
  gather(inland.id);
  const kept = { ...escort.storage.items };
  addItem(escort.storage, 'timber', 9999);
  gather(wreck[0].id);
  const refused = escort.orders!.length;
  escort.storage.items = kept;

  gather(wreck[0].id);
  const told = inspect(g, { kind: 'ship', id: escort.id }, me)!.info.lines.find((l) => l.t === 'text' && l.left === 'Orders');
  g.events.length = 0;
  let t = 0;
  while (t < 240 && escort.orders!.length > 0) { tick(g, { turn: 0 }, STEP); t += STEP; }
  const heard = g.events.filter((e) => e.type === 'pickup' && e.to === me.id).length;
  check('only loose goods afloat can be gathered, and only by a ship with room', refused === 0, `orders taken for a ship, for goods inland and with a full hold: ${refused}`);
  check('a ship ordered to gather takes what she was pointed at and what floats near it, and leaves what is far off', wreck.length === 3 && (escort.storage.items.timber ?? 0) === 18 && !far.removed && far.stack.qty === 6 && escort.orders!.length === 0 && /Gathering timber/.test(told?.t === 'text' ? told.right ?? '' : ''), `${wreck.length} bundles; ${escort.storage.items.timber ?? 0} of 18 timber aboard after ${t.toFixed(0)} s; iron 420 m off still there: ${!far.removed}; her owner told ${heard} times; Orders: ${told?.t === 'text' ? told.right : ''}`);
}

// --- A crew for each player --------------------------------------------------------------
// Each player's jobs wait only behind their own. A job whose player has left is still done.
{
  const g = soloGame();
  g.maxEnemies = 0;
  const me = g.local;
  const other = addPlayer(g, 'Other');
  addItem(me.ship.storage, 'timber', 40);
  const at = me.person.pos;
  const spots = [0, 3, 6, 9].map((dx) => checkPlacement(g, 'chest', at.x + dx, at.y)).filter((p) => p.ok);
  const mine1 = place(g, 'chest', spots[0].x, spots[0].y, undefined, me.id)!;
  const mine2 = place(g, 'chest', spots[1].x, spots[1].y, undefined, me.id)!;
  const theirs1 = place(g, 'chest', spots[2].x, spots[2].y, undefined, other.id)!;
  const theirs2 = place(g, 'chest', spots[3].x, spots[3].y, undefined, other.id)!;
  // Time for two pieces of work, which is one chest.
  for (let t = 0; t < WORK_TIME * 1.5; t += STEP) tick(g, { turn: 0 }, STEP);
  const together = mine1.building.built && theirs1.building.built && !mine2.building.built && !theirs2.building.built;
  removePlayer(g, other);
  for (let t = 0; t < WORK_TIME * 2; t += STEP) tick(g, { turn: 0 }, STEP);
  check('each player has a crew of their own, and a job whose player has left is still done', spots.length === 4 && together && mine2.building.built && theirs2.building.built && mine2.building.askedBy === undefined, `${spots.length} places; after time for one chest: mine ${mine1.building.built}, theirs ${theirs1.building.built}, second of mine ${!together && mine2.building.built}; after they left: mine ${mine2.building.built}, theirs ${theirs2.building.built}`);
}

// --- Commands wait for the next step -------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  const me = g.local;
  const before = g.player.sails.notch;
  queueCommand(g, me, { c: 'sail', d: -1 });
  const waiting = g.player.sails.notch === before && g.pending.length === 1;
  tick(g, { turn: 0 }, STEP);
  const applied = g.player.sails.notch === before - 1 && g.pending.length === 0;
  // A command from someone who has left by the time it would be carried out is dropped.
  queueCommand(g, me, { c: 'sail', d: -1 });
  removePlayer(g, me);
  stepGame(g, STEP);
  const dropped = me.ship.sails.notch === before - 1 && g.pending.length === 0;
  check('a command changes nothing until the next step, and one from a player who has left is dropped', waiting && applied && dropped, `sail ${before} while waiting, ${before - 1} after the step; after leaving: ${me.ship.sails.notch}`);
}

process.exit(failures ? 1 : 0);
