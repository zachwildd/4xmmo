// Headless sanity check of the sailing model: node scripts/sim-check.ts
import { BOUNTY, earn, spend } from '../src/sim/components/gold.ts';
import { addPlayer, addShip, fleet, lookingAt, removePlayer, startAtSea, stepGame, takeHelm } from '../src/sim/game.ts';
import { createWorld } from '../src/sim/game.ts';
import { wrapAngle } from '../src/sim/math.ts';
import { CHUNK } from '../src/sim/chunks.ts';
import { firstObstacleBetween } from '../src/sim/components/footprint.ts';
import { applyCommand, queueCommand } from '../src/sim/commands.ts';
import { loneShip, seenBy, shipAt, soloGame } from './solo.ts';
import { byId, create, each, remove as removeEntity } from '../src/sim/entities.ts';
import type { Component, Entity } from '../src/sim/entities.ts';
import { checkKinds, def, eachOf, kindDef, KINDS, MAX_HULL_CIRCLES } from '../src/sim/kinds.ts';
import type { KindId } from '../src/sim/kinds.ts';
import type { Game, GameEvent, Player, PlayerInput } from '../src/sim/game.ts';
import { Ledger, Picture, toldNothing } from '../src/net/changes.ts';
import { between, decode } from '../src/net/wire.ts';
import type { Snapshot } from '../src/net/wire.ts';
import { damageShip } from '../src/sim/components/hull.ts';
import { fireCannonball } from '../src/sim/components/cannonball.ts';
import { heightOf } from '../src/sim/components/flight.ts';
import { breakAt, isBroken, MENDS_IN, REST, rigMet, spotsOf } from '../src/sim/components/breakage.ts';
import { RIPPLE, gunReady, mendGun, takesAim, wreckGun } from '../src/sim/components/guns.ts';
import { handling } from '../src/sim/components/sails.ts';
import { fireTorpedo } from '../src/sim/components/torpedo.ts';
import { GUNS } from '../src/sim/kinds/guns.ts';
import type { GunDef } from '../src/sim/kinds/guns.ts';
import { bankLoaded, bankOf, bears, canFire, fit, fitBlock, gunReach, gunsToward, hasBank, makeReady, muzzle, muzzleOn, pivot as pivotOf, restoreGuns, fireAt, shotSpeed, sideOf } from '../src/sim/components/guns.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { buyBlock, collideShip, hullMetBetween, hullShape, pointInHull, rebuild, separateShips, ships, SINK_TIME } from '../src/sim/components/hull.ts';
import type { Ship } from '../src/sim/components/hull.ts';
import { drive, speed } from '../src/sim/components/motion.ts';
import { place } from '../src/sim/components/pos.ts';
import { ENEMY_KINDS, spawnEnemy } from '../src/sim/components/patrol.ts';
import { setSail, partBlock, restoreParts, sail, stow, topSpeed } from '../src/sim/components/sails.ts';
import { buyItemBlock, putIn, restoreInventory } from '../src/sim/inventory.ts';
import type { ItemSort } from '../src/sim/inventory.ts';
import { blobRadius, directionAwayFromShape, distanceToShape } from '../src/sim/shapes.ts';
import type { Shape } from '../src/sim/shapes.ts';
import { directionAwayFromNearestLand, distanceToNearestShoreline, firstPointWithin, HOME, islandInCell, onLand } from '../src/sim/islands.ts';

const STEP = 1 / 60;
/** A world for ships that sail alone, to take what happens to them: a knock against the shore is told here. */
const SEA = createWorld(1);
/** The world as this player's client would have it, had they just joined. */
function seenOf(g: Game, who: Player): Snapshot {
  const ledger = new Ledger();
  ledger.look(g);
  return new Picture().add(JSON.parse(ledger.tell(g, who, toldNothing(), 1, 0, [])));
}
/** One step of the world with the player's controls held as given. */
/** A player asks to buy an item, as the refit screen does before one is fitted. */
function buy(g: Game, who: Player, sort: ItemSort, item: string, n = 1): void {
  applyCommand(g, who, { c: 'buy', sort, item, n });
}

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
      if (distanceToNearestShoreline(p.x, p.y) >= 450) { SPAWN = p; break search; }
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
    collideShip(s, SEA, STEP);
    t += STEP;
  }
  return s;
}

const full = run(40, (s) => { s.sails.notch = 3; });
check('full sail reaches top speed and holds it', Math.abs(speed(full.motion) - topSpeed(full)) < 0.01, `${speed(full.motion).toFixed(2)} m/s`);

// Speed depends only on sail set: the same on every heading, and in proportion to the sail raised.
{
  const speeds = [0, 1, 2, 3, 4, 5].map((i) => speed(run(40, (s) => { s.sails.notch = 3; s.heading = i; }).motion));
  const notches = [1, 2, 3].map((n) => speed(run(40, (s) => { s.sails.notch = n; }).motion));
  check('speed is the same on every heading', Math.max(...speeds) - Math.min(...speeds) < 0.01, speeds.map((v) => v.toFixed(2)).join(', '));
  check('speed is in proportion to sail raised', notches.every((v, i) => Math.abs(v - (topSpeed(full) * (i + 1)) / 3) < 0.01), notches.map((v) => v.toFixed(2)).join(', ') + ' m/s at 1/3, 2/3, full');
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
    collideShip(s, SEA, STEP);
    hit = s.hull.aground;
  }
  const d = Math.hypot(s.pos.x - isl.x, s.pos.y - isl.y);
  check('runs aground on an island', hit && d > isl.r * 0.5, `dist ${d.toFixed(0)} m, island r ${isl.r.toFixed(0)} m`);
} else {
  check('found an island near spawn', false, 'none within 5 cells');
}

// Running hard into land hurts a ship, and says how hard she struck.
if (target) {
  const s = loneShip('brig', SPAWN.x, SPAWN.y);
  s.heading = Math.atan2(target.y - s.pos.y, target.x - s.pos.x);
  s.sails.notch = 3;
  const before = SEA.events.length;
  let hit = false;
  for (let i = 0; i < 600 / STEP && !hit; i++) {
    sail(s, 0, STEP);
    collideShip(s, SEA, STEP);
    hit = s.hull.aground;
  }
  const knocks = SEA.events.slice(before).filter((e) => e.type === 'collision') as Extract<GameEvent, { type: 'collision' }>[];
  const hurtFor = kindDef('brig').health!.max - s.health.hp;
  check('running hard aground hurts a ship, and says how hard she struck', hit && hurtFor > 0 && knocks.length === 1 && knocks[0].ship === s.id && knocks[0].speed > 2.5, `took ${hurtFor} off her hull; ${knocks.length} collision at ${knocks[0]?.speed.toFixed(1)} m/s`);
}

// Two ships that meet push each other apart, and neither is hurt however hard they met.
{
  const g = soloGame(1, SPAWN);
  const a = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 97);
  const b = shipAt(g, SPAWN.x + 24, SPAWN.y, 'brig', 98);
  g.ships = [a, b];
  a.heading = 0;
  b.heading = 0;
  drive(a.motion, 5, 0);
  drive(b.motion, -5, 0);
  separateShips(g);
  const max = kindDef('brig').health!.max;
  const apart = b.pos.x - a.pos.x;
  const closing = a.motion.vx - b.motion.vx;
  check('two ships meeting hard are pushed apart and stopped, and neither is hurt', apart > 24 && closing < 0.01 && a.health.hp === max && b.health.hp === max && !g.events.some((e) => e.type === 'collision'), `${apart.toFixed(1)} m apart from 24, closing at ${closing.toFixed(1)} m/s from 10; hulls ${a.health.hp} and ${b.health.hp} of ${max}`);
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
  // Aim at a point on the side asked for: the hulk is to starboard, so a shot to port is one that misses.
  const aimX = g.player.pos.x + (side === 1 ? dist : -dist);
  const fired = fireAt(g, g.player, aimX, g.player.pos.y);
  const again = fireAt(g, g.player, aimX, g.player.pos.y);
  for (let i = 0; i < 4 / STEP; i++) tick(g, { turn: 0 }, STEP);
  return { g, hulk, fired, again };
}

// A hull is circles in her own frame; with none given she is an oval of her length and beam.
{
  const brig = loneShip('brig', 0, 0); // heading north: her bow is toward -y
  const { length, beam } = KINDS.brig.hull;
  check('a hull with no circles given is an oval of seven', hullShape(KINDS.brig.hull).circles.length === 7 && hullShape(KINDS.brig.hull).circles.length <= MAX_HULL_CIRCLES, `${hullShape(KINDS.brig.hull).circles.length} circles`);
  check('her reach is about half her length', Math.abs(hullShape(KINDS.brig.hull).reach - length / 2) < 1.5, `${hullShape(KINDS.brig.hull).reach.toFixed(1)} m of ${length / 2} m`);
  check('a point at her middle is in her hull', pointInHull(brig, 0, 0), '');
  check('a point just inside her bow is in her hull', pointInHull(brig, 0, -(length / 2 - 2)), '');
  check('a point just inside her beam is in her hull', pointInHull(brig, beam / 2 - 0.5, 0), '');
  check('a point well off her beam is not', !pointInHull(brig, beam / 2 + 2, 0), '');
  check('a point well off her bow is not', !pointInHull(brig, 0, -(length / 2 + 2)), '');
  // A run across a hull is caught where it enters, even if no step of it ends inside her.
  const across = hullMetBetween(brig, -40, 0, 40, 0);
  check('a run right across a hull meets it where it comes in', !!across && across.x < 0 && Math.abs(across.x) < beam / 2 + 1 && !pointInHull(brig, -40, 0) && !pointInHull(brig, 40, 0), across ? `met at ${across.x.toFixed(1)}, ${across.y.toFixed(1)}` : 'missed');
  check('a run that passes beside her misses', hullMetBetween(brig, beam / 2 + 3, -40, beam / 2 + 3, 40) === null, '');
  check('a run that stops short of her misses', hullMetBetween(brig, -40, 0, -beam / 2 - 3, 0) === null, '');
  const inside = hullMetBetween(brig, 0, 0, 30, 0);
  check('a run that starts inside her meets her where it starts', !!inside && inside.x === 0 && inside.y === 0, '');
  check('a run along her length meets her at her bow', (() => { const m = hullMetBetween(brig, 0, -60, 0, 60); return !!m && Math.abs(m.y + length / 2) < 2.5; })(), '');
  const bastioned = { length: 30, beam: 7, circles: [[0, 0, 3.5], [4.5, 4.4, 1.3]] as [number, number, number][] };
  check('a circle that sticks out sets her reach', Math.abs(hullShape(bastioned).reach - (Math.hypot(4.5, 4.4) + 1.3)) < 1e-9, `${hullShape(bastioned).reach.toFixed(2)} m`);
}

// Ships are kept apart by their hulls, not by a ring round each.
{
  const pair = (dx: number, dy: number) => {
    const g = soloGame(1, SPAWN);
    const a = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0);
    const b = shipAt(g, SPAWN.x + dx, SPAWN.y + dy, 'brig', 98);
    g.ships = [a, b];
    for (const e of g.entities) if (e !== a && e !== b && e.hull) e.removed = true;
    for (let i = 0; i < 20; i++) separateShips(g);
    return Math.hypot(b.pos.x - a.pos.x, b.pos.y - a.pos.y);
  };
  const { length, beam } = KINDS.brig.hull;
  const beside = pair(3, 0);
  const astern = pair(0, 25);
  check('two brigs side by side are parted to about a beam apart', Math.abs(beside - beam) < 1, `${beside.toFixed(1)} m apart, beam ${beam} m`);
  check('two brigs with bow run into stern are parted to about a length apart', Math.abs(astern - length) < 1.5, `${astern.toFixed(1)} m apart, length ${length} m`);
  check('two brigs lying a beam and a half apart are left where they are', Math.abs(pair(beam * 1.5, 0) - beam * 1.5) < 1e-9, '');
}

// The Reaver: her bastions and her ram are part of her hull, and her guns stand in the bastions.
{
  const reaver = loneShip('reaver', 0, 0); // heading north: her bow is toward -y, starboard toward +x
  const { beam, circles } = KINDS.reaver.hull;
  const mounts = KINDS.reaver.guns.mounts;
  check('the Reaver has five guns a side, one in each bastion', mounts.length === 10 && mounts.filter((m) => m.y > 0).length === 5 && circles.length <= MAX_HULL_CIRCLES, `${mounts.length} mounts, ${circles.length} circles`);
  check('a point in a bastion, outside her beam, is in her hull', pointInHull(reaver, beam / 2 + 0.8, 0, 0) && !pointInHull(reaver, beam / 2 + 0.8, 2.25, 0), `${beam / 2 + 0.8} m off her middle line: at a bastion, and between two`);
  check('a run across her ram, ahead of her bow, meets it', !!hullMetBetween(reaver, -20, -17, 20, -17, 0) && !hullMetBetween(reaver, -20, -21, 20, -21, 0), '');
  check('her guns swing wider than a broadside gun', mounts.every((m) => m.arc > KINDS.brig.guns.mounts[0].arc), `${mounts[0].arc} against ${KINDS.brig.guns.mounts[0].arc}`);
  // A mount is where its gun turns; the muzzle is out from it by the length of the gun.
  const muzzles = mounts.map((m, i) => muzzleOn(m, reaver.guns.mounts[i]));
  check('every muzzle is at the outside of its bastion', muzzles.every((at) => pointInHull(reaver, at.y, -at.x, 0.2) && !pointInHull(reaver, at.y * 1.15, -at.x, 0)), '');
  check('every mount is as far in from its muzzle as its gun is long, and inside her hull', mounts.every((m, i) => Math.abs(Math.hypot(muzzles[i].x - m.x, muzzles[i].y - m.y) - GUNS[m.standard].length) < 1e-9 && pointInHull(reaver, m.y, -m.x, 0)), mounts.map((m) => m.y.toFixed(2)).join(' '));
}

const stbd = gunnery(100, 1);
check('starboard broadside hits a ship abeam', stbd.fired && stbd.hulk.health.hp < def(stbd.hulk, 'health').max, `target hp ${stbd.hulk.health.hp}/${def(stbd.hulk, 'health').max}`);
check('cannot fire again while firing/reloading', !stbd.again && stbd.g.player.guns.mounts.some((gun) => gun.reload > 0), `reload ${Math.max(...stbd.g.player.guns.mounts.map((gun) => gun.reload)).toFixed(1)} s`);
const impacts = (g: Game, surface: string) => g.events.filter((e) => e.type === 'impact' && e.surface === surface) as Extract<Game['events'][number], { type: 'impact' }>[];
check('a ball that strikes a hull says so, with her id and the way it was going', impacts(stbd.g, 'hull').some((e) => e.ship === stbd.hulk.id && e.shot === 'cannonball' && Math.abs(Math.cos(e.dir)) > 0.9), `${impacts(stbd.g, 'hull').length} hull impacts, on ship ${impacts(stbd.g, 'hull')[0]?.ship}`);
const port = gunnery(100, 0);
check('port broadside misses a ship to starboard', port.hulk.health.hp === def(port.hulk, 'health').max && [...each(port.g, 'cannonball')].length === 0, `target hp ${port.hulk.health.hp}`);
check('balls that miss come down in the water as impacts, none on a hull', impacts(port.g, 'water').length > 0 && impacts(port.g, 'hull').length === 0, `${impacts(port.g, 'water').length} on the water`);
{
  // A ball does what its kind does, times the power of the gun it came from: here a cannonball's 8, from guns of power 1 and 1.25.
  const struck = (power: number) => {
    const { g, hulk } = gunnery(60, 0);
    fireCannonball(g, g.player, g.player.pos.x, g.player.pos.y, 120, 0, 1, 'cannonball', power);
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return def(hulk, 'health').max - hulk.health.hp;
  };
  check('a hit takes off what the shot does, times the power of the gun', struck(1) === 8 && struck(1.25) === 10, `a cannonball from a gun of power 1: ${struck(1)}; of power 1.25: ${struck(1.25)}`);
}
{
  // Shot rises and falls. Aimed 240 m off it is well up half-way there, and goes over a sloop but not into the sea before its time.
  const over = (at: number, aim: number, kind: KindId = 'sloop') => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player];
    const hulk = shipAt(g, g.player.pos.x + at, g.player.pos.y, kind, 1000);
    let top = 0;
    fireCannonball(g, g.player, g.player.pos.x, g.player.pos.y, 120, 0, aim / 120);
    for (let i = 0; i < 3 / STEP; i++) { tick(g, { turn: 0 }, STEP); for (const b of each(g, 'cannonball', 'flight')) top = Math.max(top, heightOf(b.flight)); }
    return { hit: hulk.health.hp < def(hulk, 'health').max, top, down: impacts(g, 'water').length };
  };
  const long = over(120, 240);
  const at = over(240, 240);
  const short = over(40, 80);
  check('a long shot goes over a sloop half-way to its aim, and into one lying at it', !long.hit && long.down === 1 && at.hit && at.down === 0 && long.top > 4 && long.top < 9, `at its highest ${long.top.toFixed(1)} m; half-way ${long.hit ? 'hit' : 'missed'}, at the aim ${at.hit ? 'hit' : 'missed'}`);
  check('a short shot is too low to go over anything', short.hit, `aimed 80 m off past a sloop at 40 m, ${short.top.toFixed(1)} m at its highest: ${short.hit ? 'hit' : 'went over'}`);
}
const far = gunnery(gunReach(port.g.player) + 60, 1);
check('out of range falls short', far.hulk.health.hp === def(far.hulk, 'health').max, `target hp ${far.hulk.health.hp}`);

// Keep firing until it goes down, then check a replacement arrives.
{
  const { g, hulk } = gunnery(60, 1);
  const goldAtFirst = g.local.ship.gold;
  let t = 0;
  while (hulk.health.hp > 0 && t < 120) { fireAt(g, g.player, hulk.pos.x, hulk.pos.y); tick(g, { turn: 0 }, STEP); t += STEP; }
  const sunkAt = t;
  for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const fresh = g.ships.find((s) => s !== g.player);
  check('sustained fire sinks the target', hulk.health.hp === 0 && g.local.kills === 1, `after ${sunkAt.toFixed(0)} s`);
  check('a new player has no gold, and sinking a ship pays the bounty', goldAtFirst === 0 && g.local.ship.gold === BOUNTY, `${goldAtFirst} gold at first, ${g.local.ship.gold} after sinking one ship`);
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

// The lists kept of the entities say what looking through them all would, whatever has come and gone.
{
  const g = soloGame(1, SPAWN);
  const scan = (...has: Component[]) => g.entities.filter((e) => !e.removed && has.every((k) => e[k] !== undefined)).map((e) => e.id).join();
  const asks: Component[][] = [['hull'], ['pos', 'hull', 'guns'], ['cannonball', 'pos'], ['health'], ['pos', 'patrol']];
  const wrong: string[] = [];
  const compare = (when: string) => {
    for (const ask of asks) if ([...each(g, ...ask)].map((e) => e.id).join() !== scan(...ask)) wrong.push(`${ask.join('+')} ${when}`);
    for (const e of g.entities) if (byId(g, e.id) !== (e.removed ? undefined : e)) wrong.push(`id ${e.id} ${when}`);
  };
  compare('at the start');
  const e = spawnEnemy(g, 'brig');
  compare('after one is made');
  fireCannonball(g, e, e.pos.x, e.pos.y, 50, 0, 0.5);
  compare('with a ball in the air');
  removeEntity(e);
  compare('after one is marked to leave');
  tick(g, { turn: 0 }, STEP);
  compare('after the sweep');
  for (let i = 0; i < 120; i++) { tick(g, { turn: 0 }, STEP); if (i % 20 === 0) compare(`at tick ${i}`); }
  check('the lists kept of the entities never fall out of step with them', wrong.length === 0, wrong.length ? wrong.slice(0, 5).join('; ') : `${asks.length} questions asked at 11 moments`);
}

// A crowded sea: what a step of the rules costs must not run away as ships are added. A step has
// 16.7 ms, and is to take less than half of that here, so that a slower computer has room.
{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  for (let i = 0; i < 300; i++) {
    const s = spawnEnemy(g, 'brig');
    s.pos.x = 3000 + (i % 20) * 90;
    s.pos.y = 3000 + Math.floor(i / 20) * 90;
  }
  for (let i = 0; i < 60; i++) tick(g, { turn: 0 }, STEP);
  const times: number[] = [];
  for (let i = 0; i < 120; i++) {
    const began = performance.now();
    tick(g, { turn: 0 }, STEP);
    times.push(performance.now() - began);
  }
  const middle = times.sort((a, b) => a - b)[60];
  check('a step with 300 more ships takes less than half the time it has', middle < 8.3, `${middle.toFixed(2)} ms of 16.7`);
}

// Starts with one of each class, and replaces losses to keep the count up.
{
  const g = soloGame(1, SPAWN);
  const names = g.ships.filter((s) => s.owner === undefined).map((s) => kindDef(s.kind).name).sort().join(', ');
  check('starts with one of each enemy class', g.ships.length === 1 + ENEMY_KINDS.length, names);
  g.ships.find((s) => s.owner === undefined)!.health.hp = 0;
  g.ships.find((s) => s.owner === undefined)!.hull.sinking = 1e-6;
  for (let i = 0; i < 60 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('replaces a sunk enemy, up to as many as the world keeps', g.ships.length === 1 + g.maxEnemies && g.ships.every((s) => s.hull.sinking === 0), `ships ${g.ships.length}`);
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
    fireAt(g, shooter, hulk.pos.x, hulk.pos.y);
    for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return def(hulk, 'health').max - hulk.health.hp;
  };
  const h = (['sloop', 'brig', 'galleon'] as const).map(hits);
  // Two light cannon at 5 a hit, four cannon at 8, seven heavy cannon at 12.
  check('broadside weight scales with class, by how many guns bear and how hard each hits', h[0] === 10 && h[1] === 32 && h[2] === 84, `taken off a hull at 60 m: sloop ${h[0]}, brig ${h[1]}, galleon ${h[2]}`);
}

// Each gun loads on its own, at its own gun's rate.
{
  const fire = (kind: KindId, side: 0 | 1) => {
    const g = soloGame(1, SPAWN);
    const ship = shipAt(g, SPAWN.x, SPAWN.y, kind, 0);
    g.ships = [ship];
    g.player = ship;
    ship.sails.notch = 0;
    fireAt(g, ship, ship.pos.x + (side === 1 ? 60 : -60), ship.pos.y);
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return ship;
  };
  const brig = fire('brig', 1);
  const mounts = def(brig, 'guns').mounts;
  check('a brig has four guns a side', mounts.length === 8 && mounts.filter((m) => m.face > 0).length === 4, `${mounts.length} mounts`);
  check('firing one side loads that side only', mounts.every((m, i) => (m.face > 0 ? brig.guns.mounts[i].reload > 0 : brig.guns.mounts[i].reload === 0)), brig.guns.mounts.map((gun) => gun.reload.toFixed(1)).join(' '));
  {
    // Straight out from each side of her, near and then too far.
    const out = (side: 1 | -1, far: number) => gunsToward(brig, brig.pos.x - Math.sin(brig.heading) * side * far, brig.pos.y + Math.cos(brig.heading) * side * far);
    const [fired, fresh, beyond] = [out(1, 100), out(-1, 100), out(-1, 400)];
    const ahead = gunsToward(brig, brig.pos.x + Math.cos(brig.heading) * 100, brig.pos.y + Math.sin(brig.heading) * 100);
    const none = (guns: typeof fired) => guns.length === 4 && guns.every((o) => !o.reaches);
    check('she can tell which guns on a side reach a point, and how far each is loaded', fired.length === 4 && fired.every((o) => o.reaches && o.loaded < 0.9) && fresh.length === 4 && fresh.every((o) => o.reaches && o.loaded === 1) && none(beyond) && none(ahead), `fired side ${fired.map((o) => o.loaded.toFixed(2)).join(' ')}; other side ${fresh.map((o) => o.loaded).join(' ')}; at 400 m ${beyond.filter((o) => o.reaches).length} of ${beyond.length}, dead ahead ${ahead.filter((o) => o.reaches).length} of ${ahead.length}`);
  }
  check('a side that has fired is less loaded than one that has not', bankLoaded(brig, 'starboard') < 0.9 && bankLoaded(brig, 'port') === 1, `starboard ${bankLoaded(brig, 'starboard').toFixed(2)}, port ${bankLoaded(brig, 'port').toFixed(2)}`);
  const sloop = fire('sloop', 1);
  const galleon = fire('galleon', 1);
  const longest = (ship: Ship) => Math.max(...ship.guns.mounts.map((gun) => gun.reload));
  check('a gun loads at the rate of its own kind', Math.abs(longest(sloop) - 3.6) < 0.5 && Math.abs(longest(brig) - 5.5) < 0.5 && Math.abs(longest(galleon) - 8.4) < 0.7, `longest left after a second: sloop ${longest(sloop).toFixed(1)}, brig ${longest(brig).toFixed(1)}, galleon ${longest(galleon).toFixed(1)}`);

  // Which gun stands on a mount is the ship's own: it starts as her kind's, and one can be changed without the rest.
  const fresh = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  check('a new ship has on each mount the gun her kind names for it', fresh.guns.mounts.length === mounts.length && fresh.guns.mounts.every((gun, i) => gun.gun === mounts[i].standard), fresh.guns.mounts.map((gun) => gun.gun).join(' '));
  const g = soloGame(1, SPAWN);
  const refit = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0);
  g.ships = [refit];
  g.player = refit;
  refit.sails.notch = 0;
  fit(refit, 0, 'light-cannon');
  const unloaded = refit.guns.mounts[0].reload;
  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  // Mount 0 faces to port, so it is the port side that is fired; mount 2 is the next gun on that side.
  fireAt(g, refit, refit.pos.x - 60, refit.pos.y);
  for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const [light, , plain] = refit.guns.mounts;
  check('a gun fitted in place of another starts unloaded', unloaded === 4, `${unloaded.toFixed(1)} s to load when fitted`);
  // A gun goes only where there is room for it: a brig's mounts take a cannon or smaller. Each of these ships is her player's, and each player has the guns that would go on, so that it is the mount that decides.
  const home = soloGame(1, 'home', 'brig');
  const me = home.local;
  const moored = home.player;
  const dock = soloGame(1, 'home', 'sloop');
  const small = dock.player;
  const yard = soloGame(1, 'home', 'galleon');
  const big = yard.player;
  for (const rich of [me, dock.local, yard.local]) earn(rich.ship, 1000);
  buy(home, me, 'gun', 'light-cannon');
  for (const id of ['light-cannon', 'cannon']) putIn(yard.local.inventory, 'gun', id);
  const blocks = [fitBlock(moored, 0, 'light-cannon', me), fitBlock(moored, 0, 'heavy-cannon', me), fitBlock(moored, 0, 'cannon', me), fitBlock(moored, 8, 'light-cannon', me), fitBlock(small, 0, 'cannon', dock.local), fitBlock(big, 0, 'light-cannon', yard.local), fitBlock(big, 0, 'cannon', yard.local)];
  check('a gun fits a mount with room for it, and not a smaller mount, a mount she has not got, or one it stands on already', blocks[0] === '' && blocks[1] === 'Too big for this mount' && blocks[2] === 'That gun is there already' && blocks[3] === 'She has no such mount' && blocks[4] === 'Too big for this mount' && blocks[5] === '' && blocks[6] === '', blocks.map((why) => why || 'fits').join(' · '));
  // The fit command: only for a ship of yours, and only what fitBlock allows. Anything else is ignored. Fitting costs no gold.
  const gunsOf = (ship: Ship) => ship.guns.mounts.map((gun) => gun.gun).join(' ');
  const asBuilt = gunsOf(moored);
  const stranger = shipAt(home, SPAWN.x, SPAWN.y, 'brig');
  for (const bad of [
    { c: 'fit', ship: moored.id, mount: 0, gun: 'heavy-cannon' },
    { c: 'fit', ship: moored.id, mount: 8, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: -1, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: 0.5, gun: 'light-cannon' },
    { c: 'fit', ship: moored.id, mount: 0, gun: 'toString' },
    { c: 'fit', ship: moored.id, mount: 0, gun: 7 },
    { c: 'fit', ship: 'her', mount: 0, gun: 'light-cannon' },
    { c: 'fit', ship: stranger.id, mount: 0, gun: 'light-cannon' },
  ]) applyCommand(home, me, bad);
  const notHers = fitBlock(stranger, 0, 'light-cannon', me);
  const refused = gunsOf(moored) === asBuilt && gunsOf(stranger) === asBuilt && me.ship.gold === 950 && notHers === 'Not your ship';
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 3, gun: 'light-cannon' });
  const fitted = gunsOf(moored);
  check('the fit command changes one gun of a ship of yours, and nothing else it is asked', refused && fitted === 'cannon cannon cannon light-cannon cannon cannon cannon cannon' && moored.guns.mounts[3].reload === 4, `${fitted}; another's: ${notHers}; ${me.ship.gold} gold left of 1000`);
  // A light cannon is 50 gold. With 49 gold there is no having another.
  const goldLeft = me.ship.gold;
  spend(me.ship, me.ship.gold - 49);
  const whyNot = buyItemBlock('gun', 'light-cannon', 1, me);
  buy(home, me, 'gun', 'light-cannon');
  const broke = fitBlock(moored, 4, 'light-cannon', me);
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 4, gun: 'light-cannon' });
  check('a gun is bought with the gold of the player, and one they have not got is not fitted', goldLeft === 950 && whyNot === 'Not enough gold' && broke === 'You have none to fit' && gunsOf(moored) === fitted && me.ship.gold === 49, `gold 1000 → ${goldLeft} for a light cannon, the hold as it was; with 49 gold: ${whyNot}, ${broke}`);
  {
    // What is bought goes into the player's inventory. Fitting moves things between it and a ship, and costs nothing. A broken gun does not go back in.
    const g = soloGame(1, SPAWN);
    const { local: who, player: ship } = g;
    earn(who.ship, 1300);
    const put = (mount: number, gun: string) => applyCommand(g, who, { c: 'fit', ship: ship.id, mount, gun });
    const has = () => `${who.ship.gold} gold, ${JSON.stringify(who.inventory.gun)}`;
    put(0, 'rpg');
    const before = `${ship.guns.mounts[0].gun}, ${has()}`;
    buy(g, who, 'gun', 'rpg', 2);
    const bought = `${ship.guns.mounts[0].gun}, ${has()}`;
    check('buying takes the gold and puts what is bought in the inventory, and nothing is fitted that is not there', before === 'cannon, 1300 gold, {}' && bought === 'cannon, 300 gold, {"rpg":2}', `asked to fit an RPG with none: ${before}; bought two: ${bought}`);
    put(0, 'rpg');
    const on = has();
    put(0, 'cannon');
    const off = has();
    check('fitting moves a gun from the inventory to the ship and the old one back, for no gold', on === '300 gold, {"rpg":1,"cannon":1}' && off === '300 gold, {"rpg":2}', `on: ${on}; off again: ${off}`);
    put(1, 'rpg');
    put(2, 'rpg');
    put(3, 'rpg');
    check('two of a gun go on two mounts and no more', ship.guns.mounts.map((m) => m.gun).slice(0, 4).join(' ') === 'cannon rpg rpg cannon' && has() === '300 gold, {"cannon":2}', has());
    wreckGun(ship.guns, 1);
    put(1, 'cannon');
    check('a broken gun that is taken off is lost', ship.guns.mounts[1].gun === 'cannon' && has() === '300 gold, {"cannon":1}', has());
    const sails = (part: string) => applyCommand(g, who, { c: 'fit-part', ship: ship.id, slot: 'cloth', part });
    buy(g, who, 'cloth', 'fine');
    sails('fine');
    sails('canvas');
    earn(who.ship, 150);
    applyCommand(g, who, { c: 'buy-ship', kind: 'sloop' });
    sails('fine');
    check('sails go through the inventory too, and from one ship of the player\'s to another', ship.kind === 'sloop' && ship.sails.fitted.cloth === 'fine' && who.ship.gold === 0 && JSON.stringify(who.inventory.cloth) === '{"canvas":1}', `${ship.sails.fitted.cloth} sails on the ${ship.kind}, ${who.ship.gold} gold, ${JSON.stringify(who.inventory.cloth)}`);
    const rubbish = [undefined, null, 7, 'rpg', [], { gun: 'rpg' }, { gun: { rpg: -1, cannon: 1.5, toString: 2, canvas: 1 }, cloth: { fine: '2' } }].map((saved) => JSON.stringify(restoreInventory(saved)));
    const good = JSON.stringify(restoreInventory({ gun: { rpg: 2 }, rudder: { balanced: 1 } }));
    check('a save puts the inventory back, and anything in it that is not a count of some item is passed over', rubbish.every((r) => r === '{"gun":{},"cloth":{},"rudder":{}}') && good === '{"gun":{"rpg":2},"cloth":{},"rudder":{"balanced":1}}', `${good}; rubbish: ${new Set(rubbish).size} result`);
  }
  // A ship of the player's that is under way, not at anchor: her guns are changed there as well as anywhere. The light cannon takes the place of
  // a cannon, which cost twice as much, and nothing is paid back for the gun taken off.
  const sea = soloGame(1, SPAWN);
  earn(sea.local.ship, 50);
  buy(sea, sea.local, 'gun', 'light-cannon');
  const atSea = fitBlock(sea.player, 1, 'light-cannon', sea.local);
  applyCommand(sea, sea.local, { c: 'fit', ship: sea.player.id, mount: 1, gun: 'light-cannon' });
  check('a gun is fitted at sea as it is at home, and nothing is paid back for the gun it takes the place of', atSea === '' && sea.player.guns.mounts[1].gun === 'light-cannon' && sea.local.ship.gold === 0, `unmoored: ${atSea || 'fits'}; ${sea.local.ship.gold} gold left of 50`);
  // A ship that is going down is past refitting, whatever her player has.
  const lost = soloGame(1, SPAWN);
  earn(lost.local.ship, 1000);
  lost.player.hull.sinking = 1e-6;
  const sinking = fitBlock(lost.player, 1, 'light-cannon', lost.local);
  applyCommand(lost, lost.local, { c: 'fit', ship: lost.player.id, mount: 1, gun: 'light-cannon' });
  check('no gun is fitted to a ship that is sinking', sinking === 'She is sinking' && lost.player.guns.mounts[1].gun === 'cannon' && lost.local.ship.gold === 1000, `${sinking}; ${lost.local.ship.gold} gold left of 1000`);
  // A bronze gun is the better gun of its size. It costs twice the gold of the iron one, and makes more of the same shot.
  const noGold = buyItemBlock('gun', 'bronze-cannon', 1, me);
  earn(me.ship, 151);
  buy(home, me, 'gun', 'bronze-cannon');
  applyCommand(home, me, { c: 'fit', ship: moored.id, mount: 5, gun: 'bronze-cannon' });
  const bronzed = moored.guns.mounts[5].gun === 'bronze-cannon' && me.ship.gold === 0;
  earn(me.ship, 1000);
  const tooBig = fitBlock(moored, 6, 'bronze-heavy-cannon', me);
  const paths = (['light-cannon', 'cannon', 'heavy-cannon'] as const).map((id) => `${GUNS[id].name} ${GUNS[id].price} → ${GUNS[GUNS[id].upgradeTo].name} ${GUNS[GUNS[id].upgradeTo].price}`);
  const dearer = (['light-cannon', 'cannon', 'heavy-cannon'] as const).every((id) => GUNS[GUNS[id].upgradeTo].price === 2 * GUNS[id].price);
  check('a bronze gun costs twice the gold, goes where an iron one of its size goes, and each iron gun names the bronze one it is changed for', noGold === 'Not enough gold' && bronzed && tooBig === 'Too big for this mount' && dearer, `with 49 gold: ${noGold}; ${paths.join(', ')}`);
  {
    // Four bronze cannon to starboard against a hulk 60 m off: four cannonballs at 8, each made 10 by the gun.
    const { g, hulk } = gunnery(60, 0);
    def(g.player, 'guns').mounts.forEach((m, i) => fit(g.player, i, 'bronze-cannon'));
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0 }, STEP);
    fireAt(g, g.player, hulk.pos.x, hulk.pos.y);
    for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
    const off = def(hulk, 'health').max - hulk.health.hp;
    check('a broadside of bronze cannon hits a quarter harder than one of iron', off === 40 && gunReach(g.player) === 250, `${off} off a hull, where iron takes 32; reach ${gunReach(g.player)} m`);
  }
  {
    // Changing a ship for one of another kind. A brig under way, hurt, with her guns just fired, becomes a Reaver for 1000 gold.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    setSail(ship.sails, 3);
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0.5 }, STEP);
    fireAt(g, ship, ship.pos.x + 80 * Math.cos(ship.heading + Math.PI / 2), ship.pos.y + 80 * Math.sin(ship.heading + Math.PI / 2));
    for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
    ship.health.hp = 40;
    earn(me.ship, 1200);
    const before = { id: ship.id, owner: ship.owner, x: ship.pos.x, y: ship.pos.y, heading: ship.heading, vx: ship.motion.vx, vy: ship.motion.vy, notch: ship.sails.notch, set: ship.sails.set, reloading: ship.guns.mounts.filter((gun) => gun.reload > 0).length };
    const allowed = buyBlock('reaver', me);
    applyCommand(g, me, { c: 'buy-ship', kind: 'reaver' });
    const old = me.laidUp[0];
    check('the ship she takes the place of is kept, laid up as she was and out of the world', me.laidUp.length === 1 && old.kind === 'brig' && old.health.hp === 40 && old.id !== ship.id && old.guns.mounts.length === 8 && !g.entities.includes(old), `${me.laidUp.map((one) => `a ${one.kind} with ${one.health.hp} of her hull left`).join(', ')}`);
    const same = g.player === ship && ship.id === before.id && ship.owner === before.owner && ship.owner === me.id && ship.pos.x === before.x && ship.pos.y === before.y && ship.heading === before.heading && ship.motion.vx === before.vx && ship.motion.vy === before.vy && ship.sails.notch === before.notch && ship.sails.set === before.set;
    check('a ship changed for another kind is the same ship: her id, owner, place, heading, way and sail are kept', allowed === '' && ship.kind === 'reaver' && same && speed(ship.motion) > 5, `a ${kindDef(ship.kind).name}, id ${ship.id}, still making ${speed(ship.motion).toFixed(1)} m/s with ${ship.sails.notch} of sail ordered`);
    const standard = def(ship, 'guns').mounts;
    const armed = ship.guns.mounts.length === standard.length && ship.guns.mounts.every((gun, i) => gun.gun === (standard[i].standard ?? null) && gun.reload === 0 && gun.fireIn === -1);
    check('she is unhurt, carries the new kind\'s standard guns, loaded', ship.health.hp === KINDS.reaver.health.max && before.reloading > 0 && armed && standard.length === 10, `hull 40 → ${ship.health.hp}; ${ship.guns.mounts.length} guns, ${ship.guns.mounts.filter((gun) => gun.reload > 0).length} loading where ${before.reloading} were`);
    check('the price of the new kind is paid in gold', me.ship.gold === 200 && KINDS.reaver.hull.price === 1000, `1200 gold → ${me.ship.gold}`);
    // She still sails and fights as any ship of her new kind: under full sail, and firing to starboard.
    for (let i = 0; i < 6 / STEP; i++) tick(g, { turn: 0.3 }, STEP);
    const fired = fireAt(g, ship, ship.pos.x + 80 * Math.cos(ship.heading + Math.PI / 2), ship.pos.y + 80 * Math.sin(ship.heading + Math.PI / 2));
    for (let i = 0; i < 2 / STEP; i++) tick(g, { turn: 0 }, STEP);
    const loading = ship.guns.mounts.filter((gun) => gun.reload > 0).length;
    check('a ship that has been changed still sails and fires', fired && loading === 5 && speed(ship.motion) > topSpeed(ship) * 0.9, `${speed(ship.motion).toFixed(1)} m/s of ${topSpeed(ship).toFixed(1)}; ${loading} guns of a side fired`);
  }
  {
    // What is refused costs nothing and changes nothing: too little gold, a kind they have, one that is not for sale, what is not a kind of ship or not a kind at all, and anything while theirs is going down.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    earn(me.ship, 1000);
    const whys = [buyBlock('reaver', me), buyBlock('galleon', me), buyBlock('brig', me), buyBlock('cutter', me), buyBlock('tree', me)];
    for (const kind of ['galleon', 'brig', 'cutter', 'tree', 'toString', 7, undefined]) applyCommand(g, me, { c: 'buy-ship', kind });
    ship.hull.sinking = 1e-6;
    const sinking = buyBlock('reaver', me);
    applyCommand(g, me, { c: 'buy-ship', kind: 'reaver' });
    check('a ship is not bought with too little gold, if they have one, if it is not for sale, or while theirs is sinking, and none of it costs anything', whys.join('|') === '|Not enough gold|You have one already|Not for sale|Not for sale' && sinking === 'Your ship is sinking' && ship.kind === 'brig' && me.laidUp.length === 0 && me.ship.gold === 1000, `with 1000 gold: reaver ${whys[0] || 'allowed'}, galleon ${whys[1]}, brig ${whys[2]}, cutter ${whys[3]}, tree ${whys[4]}; going down: ${sinking}; ${me.ship.gold} gold, still a ${ship.kind}`);
  }
  {
    // A ship that is laid up can still be bettered, stays out of the world, and is not lost with the one that is sailed.
    const g = soloGame(1, SPAWN);
    const me = g.local;
    earn(me.ship, 1600 + 200 + 150);
    applyCommand(g, me, { c: 'buy-ship', kind: 'galleon' });
    const old = me.laidUp[0];
    buy(g, me, 'gun', 'bronze-cannon');
    buy(g, me, 'cloth', 'fine');
    applyCommand(g, me, { c: 'fit', ship: old.id, mount: 0, gun: 'bronze-cannon' });
    applyCommand(g, me, { c: 'fit-part', ship: old.id, slot: 'cloth', part: 'fine' });
    applyCommand(g, me, { c: 'buy-ship', kind: 'brig' });
    const bettered = old.guns.mounts[0].gun === 'bronze-cannon' && old.sails.fitted.cloth === 'fine' && g.player.guns.mounts[0].gun !== 'bronze-cannon' && me.ship.gold === 100 && old.gold === 0;
    const thief = addPlayer(g, 'Thief');
    earn(thief.ship, 1000);
    putIn(thief.inventory, 'gun', 'bronze-cannon');
    applyCommand(g, thief, { c: 'fit', ship: old.id, mount: 1, gun: 'bronze-cannon' });
    const safe = old.guns.mounts[1].gun === 'cannon' && thief.ship.gold === 1000;
    g.player.hull.sinking = 1e-6;
    for (let i = 0; i < 12 / STEP; i++) tick(g, { turn: 0 }, STEP);
    check('a ship that is laid up can be bettered by her owner and nobody else, and is kept when the one they sail goes down', bettered && safe && g.player.hull.sinking === 0 && me.ship.gold === 0 && me.laidUp.length === 1 && me.laidUp[0] === old && !g.entities.includes(old), `her first gun a ${old.guns.mounts[0].gun}, ${old.sails.fitted.cloth} sails; after sinking: ${me.ship.gold} gold, a ${g.player.kind} afloat and ${me.laidUp.map((one) => one.kind).join(', ')} laid up`);
    // Every ship but the cutter is for sale.
    const lines = (Object.keys(KINDS) as KindId[]).filter((id) => kindDef(id).hull).map((id) => `${id} ${kindDef(id).hull!.price ?? 'not for sale'}`);
    check('every kind of ship has a price, but for the one nobody buys', lines.join('; ') === 'sloop 300; cutter not for sale; brig 600; galleon 1500; reaver 1000; galleass 5000; destroyer 3000' && checkKinds().length === 0, lines.join('; '));
  }
  {
    // Sails and rudder are parts. A new ship has her kind's standard ones, which change nothing.
    const plain = soloGame(1, SPAWN);
    const better = soloGame(1, SPAWN);
    check('a new ship carries canvas sails and a plain rudder', JSON.stringify(plain.player.sails.fitted) === '{"cloth":"canvas","rudder":"plain"}' && JSON.stringify(shipAt(plain, SPAWN.x + 200, SPAWN.y, 'galleon').sails.fitted) === '{"cloth":"canvas","rudder":"plain"}', JSON.stringify(plain.player.sails.fitted));
    // One brig is left as she is, and the other has both parts bought for her. Each then sails the same course: three seconds from rest, on to her top speed, and round with the wheel hard over.
    earn(better.local.ship, 300);
    buy(better, better.local, 'cloth', 'fine');
    buy(better, better.local, 'rudder', 'balanced');
    applyCommand(better, better.local, { c: 'fit-part', ship: better.player.id, slot: 'cloth', part: 'fine' });
    applyCommand(better, better.local, { c: 'fit-part', ship: better.player.id, slot: 'rudder', part: 'balanced' });
    check('a part is bought and fitted, each by a command', JSON.stringify(better.player.sails.fitted) === '{"cloth":"fine","rudder":"balanced"}' && better.local.ship.gold === 0, `${JSON.stringify(better.player.sails.fitted)}, ${better.local.ship.gold} gold left of 300`);
    const course = (g: typeof plain) => {
      setSail(g.player.sails, 3);
      for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
      const early = speed(g.player.motion);
      for (let i = 0; i < 17 / STEP; i++) tick(g, { turn: 0 }, STEP);
      const top = speed(g.player.motion);
      for (let i = 0; i < 8 / STEP; i++) tick(g, { turn: 1 }, STEP);
      return { early, top, turning: g.player.sails.turning };
    };
    const was = course(plain);
    const is = course(better);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
    check('fine sails raise her top speed by a tenth, and she gains speed 15% quicker', near(is.top / was.top, 1.1) && near(is.early / was.early, 1.15) && near(is.top, topSpeed(better.player)) && near(was.top, topSpeed(plain.player)), `top speed ${was.top.toFixed(2)} → ${is.top.toFixed(2)} m/s; after 3 s from rest ${was.early.toFixed(2)} → ${is.early.toFixed(2)} m/s`);
    check('a balanced rudder turns her 15% faster', was.turning > 0.3 && near(is.turning / was.turning, 1.15), `${was.turning.toFixed(3)} → ${is.turning.toFixed(3)} rad/s with the wheel hard over`);

    // Changing her for another kind gives her that kind's standard parts: nothing fitted is carried over.
    earn(better.local.ship, 1000);
    applyCommand(better, better.local, { c: 'buy-ship', kind: 'reaver' });
    check('a ship changed for another kind has that kind\'s standard sails and rudder', better.player.kind === 'reaver' && JSON.stringify(better.player.sails.fitted) === '{"cloth":"canvas","rudder":"plain"}', `a ${kindDef(better.player.kind).name} with ${JSON.stringify(better.player.sails.fitted)}`);
  }
  {
    // What is refused costs nothing and changes nothing: too little gold, a part or a slot there is not, the part she has, a ship going down, and somebody else's.
    const g = soloGame(1, SPAWN);
    const ship = g.player;
    const me = g.local;
    earn(me.ship, 149);
    const stranger = shipAt(g, SPAWN.x + 200, SPAWN.y, 'brig');
    const whys = [partBlock(ship, 'cloth', 'fine', me), partBlock(ship, 'cloth', 'balanced', me), partBlock(ship, 'rudder', 'plain', me), partBlock(ship, 'cloth', 'toString', me), partBlock(stranger, 'cloth', 'canvas', me)];
    for (const bad of [
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'rudder', part: 'balanced' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'balanced' },
      { c: 'fit-part', ship: ship.id, slot: 'rudder', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'canvas' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'toString' },
      { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 7 },
      { c: 'fit-part', ship: ship.id, slot: 'mast', part: 'fine' },
      { c: 'fit-part', ship: ship.id, slot: 'constructor', part: 'fine' },
      { c: 'fit-part', ship: ship.id, part: 'fine' },
      { c: 'fit-part', ship: 'her', slot: 'cloth', part: 'fine' },
      { c: 'fit-part', ship: stranger.id, slot: 'cloth', part: 'fine' },
      { c: 'buy', sort: 'cloth', item: 'fine', n: 1 },
      { c: 'buy', sort: 'cloth', item: 'fine', n: 0 },
      { c: 'buy', sort: 'cloth', item: 'fine', n: -1 },
      { c: 'buy', sort: 'cloth', item: 'fine', n: 0.5 },
      { c: 'buy', sort: 'cloth', item: 'fine' },
      { c: 'buy', sort: 'cloth', item: 'canvas', n: 1 },
      { c: 'buy', sort: 'gun', item: 'toString', n: 1 },
      { c: 'buy', sort: 'constructor', item: 'fine', n: 1 },
    ]) applyCommand(g, me, bad);
    const untouched = JSON.stringify([ship.sails.fitted, stranger.sails.fitted]) === '[{"cloth":"canvas","rudder":"plain"},{"cloth":"canvas","rudder":"plain"}]' && me.ship.gold === 149 && JSON.stringify(me.inventory) === '{"gun":{},"cloth":{},"rudder":{}}';
    earn(me.ship, 1);
    putIn(me.inventory, 'cloth', 'fine');
    ship.hull.sinking = 1e-6;
    const sinking = partBlock(ship, 'cloth', 'fine', me);
    applyCommand(g, me, { c: 'fit-part', ship: ship.id, slot: 'cloth', part: 'fine' });
    check('nothing is bought with too little gold, or that is not for sale, and a part is not fitted if the player has none, if there is no such part or slot, if she has it already, while she is sinking, or to another\'s ship, and none of it costs anything', whys.join('|') === 'You have none to fit|There is no such part|That is fitted already|There is no such part|Not your ship' && sinking === 'She is sinking' && untouched && ship.sails.fitted.cloth === 'canvas' && me.ship.gold === 150, `${whys.join(' | ')} | ${sinking}; ${JSON.stringify(ship.sails.fitted)}, ${me.ship.gold} gold of 150`);

    // A save puts her parts back, and anything in it that is not a part is passed over.
    const saved = shipAt(g, SPAWN.x + 400, SPAWN.y, 'sloop');
    restoreParts(saved.sails, { cloth: 'fine', rudder: 'balanced' });
    const back = JSON.stringify(saved.sails.fitted);
    for (const rubbish of [undefined, null, 'fine', 7, [], { cloth: 'balanced', rudder: 'fine' }, { cloth: 'toString', rudder: 3 }, { cloth: null }]) restoreParts(saved.sails, rubbish);
    const half = shipAt(g, SPAWN.x + 600, SPAWN.y, 'sloop');
    restoreParts(half.sails, { cloth: 'silk', rudder: 'balanced' });
    check('a save puts her parts back, and what is not a part in it is ignored', back === '{"cloth":"fine","rudder":"balanced"}' && JSON.stringify(saved.sails.fitted) === back && JSON.stringify(half.sails.fitted) === '{"cloth":"canvas","rudder":"balanced"}' && checkKinds().length === 0, `restored: ${back}; after rubbish: ${JSON.stringify(saved.sails.fitted)}; a cloth there is not, and a rudder there is: ${JSON.stringify(half.sails.fitted)}`);
  }
  {
    // A cutter with a gun bought for an empty mount becomes a sloop: four light cannon, as any sloop, and the gun bought is gone with the mount it stood on.
    const g = soloGame(1, SPAWN, 'cutter');
    const ship = g.player;
    earn(g.local.ship, 400);
    buy(g, g.local, 'gun', 'bronze-light-cannon');
    applyCommand(g, g.local, { c: 'fit', ship: ship.id, mount: 5, gun: 'bronze-light-cannon' });
    const asCutter = ship.guns.mounts.map((gun) => gun.gun ?? 'none').join(' ');
    applyCommand(g, g.local, { c: 'buy-ship', kind: 'sloop' });
    const asSloop = ship.guns.mounts.map((gun) => gun.gun ?? 'none').join(' ');
    check('nothing fitted is carried over: a cutter with a gun bought for her becomes a sloop with a sloop\'s guns', asCutter === 'light-cannon light-cannon none none none bronze-light-cannon' && ship.kind === 'sloop' && asSloop === 'light-cannon light-cannon light-cannon light-cannon' && g.local.ship.gold === 0, `${asCutter} → ${asSloop}; ${g.local.ship.gold} gold left of 400`);
  }
  {
    // A hulk lying close alongside a brig at sea is parted from the galleon she becomes.
    const sea = soloGame(1, SPAWN);
    earn(sea.local.ship, 1500);
    const hulk = shipAt(sea, SPAWN.x + 9, SPAWN.y, 'brig', 99);
    stow(sea.player.sails);
    applyCommand(sea, sea.local, { c: 'buy-ship', kind: 'galleon' });
    for (let i = 0; i < 5 / STEP; i++) tick(sea, { turn: 0 }, STEP);
    const apart = Math.hypot(hulk.pos.x - sea.player.pos.x, hulk.pos.y - sea.player.pos.y);
    const finite = [sea.player, hulk].every((o) => [o.pos.x, o.pos.y, o.heading, o.motion.vx, o.motion.vy].every(Number.isFinite));
    check('a ship changed for a bigger one alongside another is parted from her', finite && apart >= 10 - 0.1, `alongside a hulk 9 m off: ${apart.toFixed(1)} m apart after 5 s`);
  }
  // What a save says of her guns is put back a mount at a time, and what cannot be is left as she is built.
  const back = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  restoreGuns(back.guns, def(back, 'guns'), ['light-cannon', 'heavy-cannon', 'carronade', 7, 'toString', 'light-cannon']);
  const kept = gunsOf(back);
  restoreGuns(back.guns, def(back, 'guns'), undefined);
  check('saved guns are put back, but not one that is gone or too big, and a save with none changes nothing', kept === 'light-cannon cannon cannon cannon cannon light-cannon cannon cannon' && gunsOf(back) === kept && back.guns.mounts.every((gun) => gun.reload === 0), kept);
  // A ship with two sorts of gun reaches only as far as the one that throws least far: `fresh` is as built, `refit` has one light cannon.
  check('a ship reaches as far as the shortest of her guns', gunReach(fresh) === 228 && gunReach(refit) === 170 && gunReach(small) === 170 && gunReach(big) === 260, `brig ${gunReach(fresh)} m; with one light cannon ${gunReach(refit)} m; sloop ${gunReach(small)} m; galleon ${gunReach(big)} m`);
  check('a fitted gun loads at its own rate, and its neighbours at theirs', mounts[0].face < 0 && mounts[2].face < 0 && ([[light, 4], [plain, 6]] as const).every(([gun, whole]) => gun.reload >= whole - 1.02 && gun.reload <= whole - 1 + 3 * RIPPLE + 0.02), `a second after firing: the light cannon ${light.reload.toFixed(1)} s, the cannon beside it ${plain.reload.toFixed(1)} s`);
}

// A mount may be empty. A cutter is new with a gun on the foremost mount of each side and none on the other four.
{
  const gunsOf = (ship: Ship) => ship.guns.mounts.map((gun) => gun.gun ?? 'empty').join(' ');
  const { g, hulk } = (() => {
    // The cutter heads north with a hulk 60 m off her starboard beam, and nothing has fired yet.
    const g = soloGame(1, SPAWN, 'cutter');
    g.ships = [g.player];
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    const hulk = shipAt(g, g.player.pos.x + 60, g.player.pos.y, 'brig', 99);
    hulk.sails.notch = 0;
    return { g, hulk };
  })();
  const cutter = g.player;
  const mounts = def(cutter, 'guns').mounts;
  const asBuilt = gunsOf(cutter);
  check('a cutter is new with two guns, the foremost of each side, and four empty mounts', asBuilt === 'light-cannon light-cannon empty empty empty empty' && mounts[0].face < 0 && mounts[1].face > 0 && mounts.every((m) => m.x <= mounts[0].x && m.takes === 1), asBuilt);
  check('she reaches as far as the guns she has, and her sides are as loaded as those guns are', gunReach(cutter) === 170 && bankLoaded(cutter, 'port') === 1 && bankLoaded(cutter, 'starboard') === 1 && canFire(cutter, hulk.pos.x, hulk.pos.y), `reach ${gunReach(cutter)} m; port ${bankLoaded(cutter, 'port')}, starboard ${bankLoaded(cutter, 'starboard')}`);
  const fired = fireAt(g, cutter, hulk.pos.x, hulk.pos.y);
  const ordered = cutter.guns.mounts.filter((gun) => gun.fireIn >= 0).length;
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const off = def(hulk, 'health').max - hulk.health.hp;
  // One light cannon to starboard, at 5 a hit. The empty mounts beside it have not been loading or firing.
  check('she fires only the guns she has: one of the three mounts on the side that bears', fired && ordered === 1 && off === 5 && cutter.guns.mounts[1].reload > 0 && cutter.guns.mounts.every((gun, i) => i === 1 || (gun.reload === 0 && gun.fireIn < 0)), `${ordered} gun ordered to fire; ${off} off the hulk; reloads ${cutter.guns.mounts.map((gun) => gun.reload.toFixed(1)).join(' ')}`);

  // A gun is stood on an empty mount as it is on any other: it starts unloaded, loads, and then fires with the rest of its side.
  fit(cutter, 3, 'light-cannon');
  const unloaded = cutter.guns.mounts[3].reload;
  for (let i = 0; i < 5 / STEP; i++) tick(g, { turn: 0 }, STEP);
  fireAt(g, cutter, hulk.pos.x, hulk.pos.y);
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const offNow = def(hulk, 'health').max - hulk.health.hp;
  check('a gun fits an empty mount, starts unloaded, and fires with the others once it has loaded', gunsOf(cutter) === 'light-cannon light-cannon empty light-cannon empty empty' && unloaded === 4 && offNow === 15, `${gunsOf(cutter)}; ${unloaded} s to load when fitted; ${offNow} off the hulk after a second broadside`);

  // The same through the command a player sends, at sea: an empty mount of a cutter is filled, and the gold is taken when the command is carried out.
  {
    const g = soloGame(1, SPAWN, 'cutter');
    earn(g.local.ship, 60);
    queueCommand(g, g.local, { c: 'buy', sort: 'gun', item: 'light-cannon', n: 1 });
    queueCommand(g, g.local, { c: 'fit', ship: g.player.id, mount: 2, gun: 'light-cannon' });
    const waiting = gunsOf(g.player) === 'light-cannon light-cannon empty empty empty empty' && g.local.ship.gold === 60;
    tick(g, { turn: 0 }, STEP);
    check('a gun is bought and fitted to an empty mount of a cutter under way, both in one step', waiting && gunsOf(g.player) === 'light-cannon light-cannon light-cannon empty empty empty' && g.local.ship.gold === 10, `${gunsOf(g.player)}; ${g.local.ship.gold} gold left of 60`);
  }

  // What a save says of an empty mount is put back as one, on a ship whose kind has a gun there too.
  const saved: unknown = JSON.parse(JSON.stringify(cutter.guns.mounts.map((gun) => gun.gun)));
  const back = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'cutter', 0);
  restoreGuns(back.guns, def(back, 'guns'), saved);
  const brig = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'brig', 0);
  restoreGuns(brig.guns, def(brig, 'guns'), [null, 'light-cannon', null, 'carronade', 7]);
  check('a saved ship gets back her empty mounts and her guns, and a mount the save says nothing sensible of is as her kind has it', gunsOf(back) === gunsOf(cutter) && gunsOf(brig) === 'empty light-cannon empty cannon cannon cannon cannon cannon', `cutter: ${gunsOf(back)}; brig: ${gunsOf(brig)}`);

  // A ship with no gun on any mount: nothing to fire, no reach, and nothing goes wrong for asking.
  const bare = soloGame();
  bare.maxEnemies = 0;
  bare.ships = [bare.player];
  const ship = bare.player;
  const prey = shipAt(bare, ship.pos.x + 150, ship.pos.y, 'sloop');
  prey.sails.notch = 0;
  const none = def(ship, 'guns').mounts.map(() => null);
  restoreGuns(ship.guns, def(ship, 'guns'), none);
  const shots = () => [...each(bare, 'cannonball')].length;
  const couldFire = canFire(ship, prey.pos.x, prey.pos.y) || fireAt(g, ship, prey.pos.x, prey.pos.y);
  for (let i = 0; i < 2 / STEP; i++) tick(bare, { turn: 0 }, STEP);
  check('a ship with every mount empty fires nothing, reaches nowhere and shows no side loaded', !couldFire && shots() === 0 && gunReach(ship) === 0 && bankLoaded(ship, 'port') === 0 && bankLoaded(ship, 'starboard') === 0 && prey.health.hp === def(prey, 'health').max, `reach ${gunReach(ship)} m; ${shots()} shot in the air; sides ${bankLoaded(ship, 'port')} and ${bankLoaded(ship, 'starboard')}`);
}

// Guns are aimed: what can bear on a point fires at it, and shot comes down there.
{
  const afloat = () => {
    const g = soloGame(1, SPAWN);
    const ship = shipAt(g, SPAWN.x, SPAWN.y, 'brig', 0); // heading north: ahead is toward -y, starboard toward +x
    g.ships = [ship];
    g.player = ship;
    ship.sails.notch = 0;
    return { g, ship };
  };
  const downs = (g: Game) => g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[];
  const { g, ship } = afloat();
  const { x, y } = ship.pos;
  check('no broadside gun bears on a point dead ahead or dead astern', !canFire(ship, x, y - 100) && !canFire(ship, x, y + 100) && !fireAt(g, ship, x, y - 100), '');
  check('guns bear on a point off the beam, a little before it or abaft it, and not far before it', canFire(ship, x + 100, y) && canFire(ship, x + 100, y - 40) && canFire(ship, x - 100, y + 40) && !canFire(ship, x + 100, y - 150), '');
  const aim = { x: x + 120, y: y + 30 };
  fireAt(g, ship, aim.x, aim.y);
  for (let i = 0; i < 3 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const off = downs(g).map((e) => Math.hypot(e.x - aim.x, e.y - aim.y));
  check('shot comes down about where it was aimed', off.length === 4 && off.every((d) => d < 12), `${off.length} balls, ${off.map((d) => d.toFixed(1)).join(', ')} m from the aim`);
  check('only the side that bears has fired', def(ship, 'guns').mounts.every((m, i) => (m.face > 0) === ship.guns.mounts[i].reload > 0), '');

  const long = afloat();
  fireAt(long.g, long.ship, long.ship.pos.x - 1000, long.ship.pos.y);
  for (let i = 0; i < 4 / STEP; i++) tick(long.g, { turn: 0 }, STEP);
  const reach = downs(long.g).map((e) => Math.hypot(e.x - long.ship.pos.x, e.y - long.ship.pos.y));
  check('shot aimed beyond the reach of a gun comes down at its reach', reach.length === 4 && reach.every((d) => Math.abs(d - gunReach(long.ship)) < 20), `${reach.map((d) => d.toFixed(0)).join(', ')} m off, of ${gunReach(long.ship)} m`);

  // Lying off the home shore with her side to it, she aims 20 m inland: shot flies over the beach to it.
  const inland = afloat();
  const head = { x: HOME.anchorage.x, y: HOME.anchorage.y };
  const out = directionAwayFromNearestLand(head.x, head.y);
  const sea = { x: head.x + out.x * 50 - out.y * 70, y: head.y + out.y * 50 + out.x * 70 };
  const toShore = distanceToNearestShoreline(sea.x, sea.y);
  const away = directionAwayFromNearestLand(sea.x, sea.y);
  inland.ship.pos.x = sea.x;
  inland.ship.pos.y = sea.y;
  inland.ship.heading = Math.atan2(-away.y, -away.x) - Math.PI / 2;
  const target = { x: sea.x - away.x * (toShore + 20), y: sea.y - away.y * (toShore + 20) };
  const spot = distanceToNearestShoreline(target.x, target.y) < -10 && canFire(inland.ship, target.x, target.y) ? target : null;
  if (spot) fireAt(inland.g, inland.ship, spot.x, spot.y);
  for (let i = 0; i < 3 / STEP; i++) tick(inland.g, { turn: 0 }, STEP);
  const ashore = downs(inland.g).filter((e) => e.surface === 'land' && spot && Math.hypot(e.x - spot.x, e.y - spot.y) < 12);
  check('shot aimed inland flies over the beach and comes down on the land', !!spot && ashore.length > 0, spot ? `aimed ${Math.hypot(spot.x - inland.ship.pos.x, spot.y - inland.ship.pos.y).toFixed(0)} m off, ${(-distanceToNearestShoreline(spot.x, spot.y)).toFixed(0)} m inland; ${ashore.length} came down there, ${downs(inland.g).filter((e) => e.surface === 'structure').length} met something first` : `no land her guns bear on: ${toShore.toFixed(0)} m off the shore`);
}

// A mount takes one sort of gun. No ship has a mount for a torpedo tube yet, so a galleon's first mount is made one while this is checked, and put back after.
{
  const g = soloGame(1, 'home', 'galleon');
  const ship = g.player;
  const me = g.local;
  earn(me.ship, 1000);
  const mount = def(ship, 'guns').mounts[0] as Mount;
  const gunsOf = () => ship.guns.mounts.map((gun) => gun.gun).join(' ');
  mount.type = 'tube';
  try {
    const gold = me.ship.gold;
    const asBuilt = gunsOf();
    putIn(me.inventory, 'gun', 'light-cannon');
    const why = fitBlock(ship, 0, 'light-cannon', me);
    const next = fitBlock(ship, 1, 'light-cannon', me);
    applyCommand(g, me, { c: 'fit', ship: ship.id, mount: 0, gun: 'light-cannon' });
    check('a gun does not go on a mount of another sort, and nothing is paid for asking', why === 'Wrong sort of mount' && next === '' && gunsOf() === asBuilt && me.ship.gold === gold, `a light cannon on a tube mount with room for it: ${why}; on the mount beside it: ${next || 'fits'}; gold ${gold} → ${me.ship.gold}`);
    restoreGuns(ship.guns, def(ship, 'guns'), ['light-cannon', 'light-cannon']);
    const [first, second] = ship.guns.mounts;
    check('a save that names a gun of the wrong sort for a mount leaves the mount as it was', first.gun === 'heavy-cannon' && second.gun === 'light-cannon', `the tube mount: ${first.gun}; the mount beside it: ${second.gun}`);
    const wrong = checkKinds();
    check('a mount that carries as standard a gun of another sort is found when the kinds are checked', wrong.length === 1 && wrong[0] === 'galleon: a mount carries as standard a gun that is not the sort it takes: heavy-cannon', wrong.join('; ') || 'nothing wrong');
  } finally {
    mount.type = 'gun';
  }
  check('with the mount put back, every kind is well formed again', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');
}

// A gun with more than one barrel fires them together. No gun has more than one yet, so the heavy cannon is given three while this is checked, and put back after.
{
  const g = soloGame(1, SPAWN);
  const ship = shipAt(g, SPAWN.x, SPAWN.y, 'galleon', 0);
  g.ships = [ship];
  g.player = ship;
  ship.sails.notch = 0;
  // One gun only, on her first mount to starboard, aimed straight out from it so that it does not swing.
  const mounts = def(ship, 'guns').mounts;
  const i = mounts.findIndex((m) => m.face > 0);
  restoreGuns(ship.guns, def(ship, 'guns'), mounts.map((_, n) => (n === i ? 'heavy-cannon' : null)));
  const gun = ship.guns.mounts[i];
  const from = muzzle(ship, mounts[i], gun);
  const out = ship.heading + mounts[i].face;
  const balls = () => [...each(g, 'pos', 'cannonball')];
  const fires = () => g.events.filter((e) => e.type === 'fire').length;
  const row = GUNS['heavy-cannon'] as GunDef;
  row.barrels = 3;
  try {
    const sound = checkKinds().length === 0;
    row.barrels = 2.5;
    const half = checkKinds();
    row.barrels = 3;
    check('a gun may have any whole number of barrels, 1 or more', sound && half.length === 1 && half[0].startsWith('gun heavy-cannon: its barrels'), half.join('; ') || 'nothing wrong with two and a half');
    fireAt(g, ship, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150);
    tick(g, { turn: 0 }, STEP);
    // How far each ball is to the side of the muzzle, across the way the gun points, and how far out from it.
    const aside = balls().map((b) => -(b.pos.x - from.x) * Math.sin(out) + (b.pos.y - from.y) * Math.cos(out)).sort((a, b) => a - b);
    const along = balls().map((b) => (b.pos.x - from.x) * Math.cos(out) + (b.pos.y - from.y) * Math.sin(out));
    const abreast = aside.length === 3 && [-0.6, 0, 0.6].every((want, n) => Math.abs(aside[n] - want) < 0.15) && along.every((d) => d >= 0 && d < 3);
    const heard = fires();
    const loading = gun.reload;
    for (let n = 0; n < 2 / STEP; n++) tick(g, { turn: 0 }, STEP);
    check('a gun with three barrels fires three shots in one go, side by side, and is one gun to see and hear', abreast && heard === 1, `${aside.length} balls, ${aside.map((d) => d.toFixed(2)).join(', ')} m to the side of the muzzle; ${heard} gun reported`);
    check('and then it loads once, for all three', Math.abs(loading - 9) < 0.05 && fires() === 1 && Math.abs(gun.reload - 7) < 0.1 && !canFire(ship, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150), `${loading.toFixed(2)} s to load when it had fired, ${gun.reload.toFixed(2)} s two seconds on; ${fires()} gun reported in all`);
  } finally {
    delete row.barrels;
  }
  // The same gun with its one barrel again: one ball, from the muzzle itself.
  const single = soloGame(1, SPAWN);
  const plain = shipAt(single, SPAWN.x, SPAWN.y, 'galleon', 0);
  single.ships = [plain];
  single.player = plain;
  plain.sails.notch = 0;
  restoreGuns(plain.guns, def(plain, 'guns'), mounts.map((_, n) => (n === i ? 'heavy-cannon' : null)));
  fireAt(g, plain, from.x + Math.cos(out) * 150, from.y + Math.sin(out) * 150);
  tick(single, { turn: 0 }, STEP);
  const one = [...each(single, 'pos', 'cannonball')].map((b) => -(b.pos.x - from.x) * Math.sin(out) + (b.pos.y - from.y) * Math.cos(out));
  check('a gun with one barrel fires one shot from its muzzle, as before', one.length === 1 && Math.abs(one[0]) < 0.15, `${one.length} ball, ${one.map((d) => d.toFixed(2)).join(', ')} m to the side of the muzzle`);
}

// A gun stays pointing where it last fired. It is swung about its mount to the aim, as far as its arc lets it, and its muzzle goes with it.
{
  /** A ship of a kind with the player at her helm in open water, lying still, and no other ship about. With `only`, she has the gun named on that one mount and no other gun. */
  const lone = (kind: KindId, only?: { mount: number; gun: string }) => {
    const g = soloGame(1, SPAWN, kind);
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    const mounts = def(g.player, 'guns').mounts;
    if (only) restoreGuns(g.player.guns, def(g.player, 'guns'), mounts.map((_, n) => (n === only.mount ? only.gun : null)));
    return { g, ship: g.player, mounts };
  };
  /** The point this far from a mount of hers, this many radians round from the way the mount faces. */
  const from = (ship: Ship, m: Mount, round: number, far: number) => {
    const at = pivotOf(ship, m);
    const a = ship.heading + m.face + round;
    return { x: at.x + Math.cos(a) * far, y: at.y + Math.sin(a) * far };
  };
  /** How far a point is to the side of the path of a shot, in metres. */
  const wide = (shot: { pos: { x: number; y: number }; motion: { vx: number; vy: number } }, p: { x: number; y: number }) => Math.abs((p.x - shot.pos.x) * shot.motion.vy - (p.y - shot.pos.y) * shot.motion.vx) / Math.hypot(shot.motion.vx, shot.motion.vy);
  const shots = (g: Game) => [...each(g, 'pos', 'motion', 'cannonball')];
  const brigMounts = def(lone('brig').ship, 'guns').mounts;
  const i = brigMounts.findIndex((m) => m.face > 0);

  const fresh = lone('brig').ship;
  check('every gun of a new ship points the way its mount faces', fresh.guns.mounts.every((g) => g.train === 0) && fresh.guns.mounts.every((g, n) => Math.abs(muzzleOn(brigMounts[n], g).y - (brigMounts[n].y + Math.sin(brigMounts[n].face) * GUNS.cannon.length)) < 1e-9), fresh.guns.mounts.map((g) => g.train).join(' '));

  // One gun, fired at a point 0.4 of a radian forward of straight out from its mount, 120 m off: within its arc.
  const a = lone('brig', { mount: i, gun: 'cannon' });
  const m = a.mounts[i];
  const aim = from(a.ship, m, -0.4, 120);
  fireAt(a.g, a.ship, aim.x, aim.y);
  tick(a.g, { turn: 0 }, STEP);
  const gun = a.ship.guns.mounts[i];
  const [ball] = shots(a.g);
  const about = pivotOf(a.ship, m);
  const end = muzzle(a.ship, m, gun);
  const lies = wrapAngle(Math.atan2(end.y - about.y, end.x - about.x) - (a.ship.heading + m.face));
  const off = ball ? wide(ball, aim) : Infinity;
  const left = ball ? Math.hypot(ball.pos.x - end.x, ball.pos.y - end.y) : Infinity;
  check('a gun fired within its arc is left swung to the aim, by the angle from its mount', Math.abs(gun.train - -0.4) < 1e-9 && Math.abs(lies - -0.4) < 1e-9 && Math.abs(Math.hypot(end.x - about.x, end.y - about.y) - GUNS.cannon.length) < 1e-9, `aimed -0.400 round from its face: trained ${gun.train.toFixed(3)}, and its muzzle lies ${lies.toFixed(3)} round from its mount`);
  check('its shot leaves the swung muzzle and passes through the aim, within its scatter', shots(a.g).length === 1 && left < 3 && off < 120 * GUNS.cannon.spread + 0.1, `the ball is ${left.toFixed(2)} m from the muzzle after one tick, and its path passes ${off.toFixed(2)} m from the aim 120 m off (scatter allows ${(120 * GUNS.cannon.spread).toFixed(2)} m)`);
  check('the other mounts, which did not fire, are as they were', a.ship.guns.mounts.every((g, n) => n === i || g.train === 0), a.ship.guns.mounts.map((g) => g.train.toFixed(2)).join(' '));

  // Ordered at a point within the arc, and then she turns before the gun goes off: it swings as far as it can and no further.
  const b = lone('brig', { mount: i, gun: 'cannon' });
  const within = from(b.ship, m, 0.5, 120);
  const ordered = fireAt(b.g, b.ship, within.x, within.y);
  b.ship.heading -= 0.4;
  tick(b.g, { turn: 0 }, STEP);
  const [stray] = shots(b.g);
  const went = stray ? wrapAngle(Math.atan2(stray.motion.vy, stray.motion.vx) - (b.ship.heading + m.face)) : NaN;
  check('a gun whose aim is beyond its arc when it fires is left at the end of its arc', ordered && m.arc < 0.9 && b.ship.guns.mounts[i].train === m.arc && Math.abs(went - m.arc) <= GUNS.cannon.spread + 1e-9, `the aim is now about 0.9 round from its face and its arc is ${m.arc.toFixed(3)}: trained ${b.ship.guns.mounts[i].train.toFixed(3)}, and the ball went ${went.toFixed(3)} round`);

  // A destroyer's turrets, fired at a point 150 m off her starboard beam, and another's at one off her port beam.
  const beam = (side: 1 | -1) => {
    const d = lone('destroyer');
    const out = d.ship.heading + (side * Math.PI) / 2;
    const p = { x: d.ship.pos.x + Math.cos(out) * 150, y: d.ship.pos.y + Math.sin(out) * 150 };
    fireAt(d.g, d.ship, p.x, p.y);
    // Long enough for each turret to swing round and fire.
    for (let n = 0; n < 2 / STEP; n++) tick(d.g, { turn: 0 }, STEP);
    const turrets = d.mounts.flatMap((mount, n) => (mount.type === 'turret' ? [n] : []));
    return { ...d, turrets, trains: turrets.map((n) => d.ship.guns.mounts[n].train), ends: turrets.map((n) => muzzleOn(d.mounts[n], d.ship.guns.mounts[n])) };
  };
  const stbd = beam(1);
  const port = beam(-1);
  // The forward turret faces ahead and the after one astern, so to reach the same beam they swing opposite ways. Each is a little past a quarter turn, the point being abeam of midships and not of the turret.
  const quarter = (t: number, want: number) => Math.abs(t - want) < 0.15;
  const length = GUNS['deck-gun'].length;
  check('a destroyer\'s turrets fired on her beam are left swung a quarter turn, the forward one and the after one opposite ways', stbd.turrets.length === 2 && quarter(stbd.trains[0], Math.PI / 2) && quarter(stbd.trains[1], -Math.PI / 2) && quarter(port.trains[0], -Math.PI / 2) && quarter(port.trains[1], Math.PI / 2), `to starboard: forward ${stbd.trains[0].toFixed(2)}, after ${stbd.trains[1].toFixed(2)}; to port: forward ${port.trains[0].toFixed(2)}, after ${port.trains[1].toFixed(2)}`);
  check('and their muzzles are then out toward that beam, a gun\'s length from her middle line', stbd.ends.every((e) => Math.abs(e.y - length) < 0.05) && port.ends.every((e) => Math.abs(e.y + length) < 0.05) && Math.abs(stbd.ends[0].x - 17) < 0.5 && Math.abs(stbd.ends[1].x + 17) < 0.5, `muzzles, forward of midships and to starboard: fired to starboard ${stbd.ends.map((e) => `(${e.x.toFixed(2)}, ${e.y.toFixed(2)})`).join(' ')}; fired to port ${port.ends.map((e) => `(${e.x.toFixed(2)}, ${e.y.toFixed(2)})`).join(' ')}`);
  check('her tubes are fired apart and have not moved', stbd.ship.guns.mounts.every((g, n) => stbd.turrets.includes(n) || g.train === 0), stbd.ship.guns.mounts.map((g) => g.train.toFixed(2)).join(' '));

  // A twin gun on her forward turret, fired on her beam: the two shells leave either side of the muzzle as it is swung, across the way the gun now points.
  const twin = lone('destroyer', { mount: 0, gun: 'twin-deck-gun' });
  const abeam = from(twin.ship, twin.mounts[0], 1.2, 150);
  fireAt(twin.g, twin.ship, abeam.x, abeam.y);
  for (let n = 0; n < 2 / STEP && !shots(twin.g).length; n++) tick(twin.g, { turn: 0 }, STEP);
  const swung = twin.ship.guns.mounts[0];
  const mouth = muzzle(twin.ship, twin.mounts[0], swung);
  const points = twin.ship.heading + twin.mounts[0].face + swung.train;
  const aside = shots(twin.g).map((s) => -(s.pos.x - mouth.x) * Math.sin(points) + (s.pos.y - mouth.y) * Math.cos(points)).sort((p, q) => p - q);
  const along = shots(twin.g).map((s) => (s.pos.x - mouth.x) * Math.cos(points) + (s.pos.y - mouth.y) * Math.sin(points));
  check('a twin gun\'s two shells leave either side of its muzzle as it is swung', Math.abs(swung.train - 1.2) < 1e-9 && aside.length === 2 && Math.abs(aside[0] + 0.3) < 0.1 && Math.abs(aside[1] - 0.3) < 0.1 && along.every((d) => d >= 0 && d < GUNS['twin-deck-gun'].speed * STEP * 1.05), `trained ${swung.train.toFixed(2)}; shells ${aside.map((d) => d.toFixed(2)).join(' and ')} m to the side of the swung muzzle, ${along.map((d) => d.toFixed(2)).join(' and ')} m out from it`);

  // What a client is sent says how each gun is trained.
  const sent = seenOf(stbd.g, stbd.g.local);
  const seen = decode(sent).entities.find((e) => e.id === stbd.ship.id);
  const told = stbd.turrets.map((n) => seen?.guns?.mounts[n].train ?? NaN);
  check('how a gun is trained arrives over the wire, to the thousandth of a radian', told.every((t, n) => Math.abs(t - stbd.trains[n]) <= 0.0005 + 1e-12), `sent ${told.map((t) => t.toFixed(3)).join(' and ')}, of ${stbd.trains.map((t) => t.toFixed(5)).join(' and ')}`);
  // A turret is shown on its way round between two snapshots.
  const earlier = seenOf(lone('destroyer').g, stbd.g.local);
  const halfway = between({ ...earlier, entities: earlier.entities.map((e: Entity) => (e.kind === 'destroyer' ? { ...e, id: stbd.ship.id, pos: sent.entities.find((s: Entity) => s.id === stbd.ship.id).pos } : e)) }, sent, 0.5, 0).entities.find((e) => e.id === stbd.ship.id);
  check('between two snapshots a turret is shown part of the way round', told.every((t, n) => Math.abs((halfway?.guns?.mounts[stbd.turrets[n]].train ?? NaN) - t / 2) < 1e-9), `half-way: ${stbd.turrets.map((n) => halfway?.guns?.mounts[n].train).join(' and ')}`);

  // A turret takes time to swing to its aim, and fires only once it points there.
  {
    const rate = GUNS['deck-gun'].swing;
    const one = () => lone('destroyer', { mount: 0, gun: 'deck-gun' });
    const run = (d: ReturnType<typeof lone>, seconds: number) => { for (let n = 0; n < Math.round(seconds / STEP); n++) tick(d.g, { turn: 0 }, STEP); };
    /** Seconds until she has a shot in the air, or Infinity if that takes more than 5. */
    const wait = (d: ReturnType<typeof lone>) => { let t = 0; while (!shots(d.g).length && t < 5) { tick(d.g, { turn: 0 }, STEP); t += STEP; } return t < 5 ? t : Infinity; };

    const slow = one();
    const side = from(slow.ship, slow.mounts[0], 1.5, 150);
    fireAt(slow.g, slow.ship, side.x, side.y);
    run(slow, 0.5);
    const part = slow.ship.guns.mounts[0].train;
    const early = shots(slow.g).length;
    const took = 0.5 + wait(slow);
    check('a turret swings toward its aim at its own rate, and fires when it points there', Math.abs(part - rate * 0.5) < 0.03 && early === 0 && Math.abs(took - 1.5 / rate) < 0.05 && Math.abs(slow.ship.guns.mounts[0].train - 1.5) < 1e-6, `after half a second: trained ${part.toFixed(2)}, ${early} shots; fired after ${took.toFixed(2)} s, trained ${slow.ship.guns.mounts[0].train.toFixed(2)}`);

    // Told to fire at another point while it is still swinging, it turns to that one.
    const again = one();
    fireAt(again.g, again.ship, side.x, side.y);
    run(again, 0.5);
    const other = from(again.ship, again.mounts[0], -0.5, 150);
    const taken = fireAt(again.g, again.ship, other.x, other.y);
    wait(again);
    check('a turret still swinging takes a new order, and fires at the new aim', taken && shots(again.g).length === 1 && Math.abs(again.ship.guns.mounts[0].train - -0.5) < 1e-6, `order taken: ${taken}; ${shots(again.g).length} shot, trained ${again.ship.guns.mounts[0].train.toFixed(2)}`);

    // Her tubes have an aim of their own, so launching one does not turn a swinging turret.
    const both = lone('destroyer');
    const near = from(both.ship, both.mounts[2], 0.3, 100);
    const far = from(both.ship, both.mounts[0], 1.5, 150);
    fireAt(both.g, both.ship, far.x, far.y);
    run(both, 0.3);
    const launched = fireAt(both.g, both.ship, near.x, near.y, 'tube');
    run(both, 1.2);
    check('launching a torpedo does not turn a turret that is still swinging', launched && Math.abs(both.ship.guns.mounts[0].train - 1.5) < 1e-6 && Math.abs(both.ship.guns.mounts[2].train - 0.3) < 1e-6, `forward turret trained ${both.ship.guns.mounts[0].train.toFixed(2)}, starboard tube ${both.ship.guns.mounts[2].train.toFixed(2)}`);

    // At the helm, her turrets follow the point the player gives, without firing; one that cannot be reached is followed as far as the arc goes.
    const led = lone('destroyer');
    const spot = from(led.ship, led.mounts[0], 1, 150);
    const lead = (aimAt: { x: number; y: number }, seconds: number) => { for (let n = 0; n < seconds / STEP; n++) tick(led.g, { turn: 0, aimAt }, STEP); return led.ship.guns.mounts.map((g) => g.train); };
    const after = lead(spot, 0.2)[0];
    const on = lead(spot, 2);
    const silent = shots(led.g).length === 0;
    const left = (() => { run(led, 1); return led.ship.guns.mounts[0].train; })();
    const astern = lead(from(led.ship, led.mounts[0], 3, 150), 3)[0];
    const junk = lead({ x: NaN, y: 0 }, 0.5)[0];
    check('her turrets follow the point the player gives at their own rate, and her tubes do not', Math.abs(after - rate * 0.2) < 0.03 && Math.abs(on[0] - 1) < 1e-6 && on[3] !== 0 && on[1] === 0 && on[2] === 0 && silent && left === on[0], `forward turret after 0.2 s ${after.toFixed(2)}, then ${on[0].toFixed(2)}; after turret ${on[3].toFixed(2)}; tubes ${on[1]} and ${on[2]}; nothing fired: ${silent}; given no point it stays: ${left.toFixed(2)}`);
    check('a turret follows no further than its arc, and a point that is not a number is no point', astern === led.mounts[0].arc && junk === astern, `a point astern: ${astern}; then one that is not a number: ${junk}`);

    // She turns so that it no longer bears before it gets there: it does not waste the shell.
    const lost = one();
    const edge = from(lost.ship, lost.mounts[0], 2.2, 150);
    fireAt(lost.g, lost.ship, edge.x, edge.y);
    run(lost, 0.3);
    lost.ship.heading -= 0.5;
    run(lost, 2);
    const g0 = lost.ship.guns.mounts[0];
    check('a turret that no longer bears on its aim drops the order and stays loaded', shots(lost.g).length === 0 && g0.fireIn === -1 && g0.reload === 0, `${shots(lost.g).length} shots; fires in ${g0.fireIn}, loads in ${g0.reload}`);
  }

  // A gun newly stood on a mount, a ship made new again, and a ship changed for another kind all start with their guns as their mounts face.
  const c = lone('brig');
  const out = from(c.ship, brigMounts[i], 0.45, 120);
  fireAt(c.g, c.ship, out.x, out.y);
  for (let n = 0; n < 1 / STEP; n++) tick(c.g, { turn: 0 }, STEP);
  const fired = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  fit(c.ship, i, 'bronze-cannon');
  const afterFit = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  makeReady(c.ship.guns);
  const afterReady = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  fireAt(c.g, c.ship, out.x, out.y);
  for (let n = 0; n < 1 / STEP; n++) tick(c.g, { turn: 0 }, STEP);
  const firedAgain = c.ship.guns.mounts.filter((g) => g.train !== 0).length;
  rebuild(c.ship, 'galleon');
  check('fitting a gun points that one as its mount faces, and making a ship ready or changing her for another kind points them all so', fired === 4 && afterFit === 3 && c.ship.guns.mounts.length === 14 && afterReady === 0 && firedAgain === 4 && c.ship.guns.mounts.every((g) => g.train === 0), `guns swung after a broadside: ${fired}; after one is changed: ${afterFit}; after she is made ready: ${afterReady}; after another broadside: ${firedAgain}; after she becomes a galleon: ${c.ship.guns.mounts.filter((g) => g.train !== 0).length}`);
}

// A torpedo tube launches a torpedo. No ship has a mount for one yet, so a galleon's first mount to starboard is made one while this is checked, and put back after.
{
  const tube = GUNS['torpedo-tube'];
  const hit = kindDef('torpedo').torpedo!.damage;
  const torpedoes = (g: Game) => [...each(g, 'pos', 'motion', 'flight', 'torpedo')];
  const met = (g: Game) => (g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[]).filter((e) => e.shot === 'torpedo');
  const mounts = KINDS.galleon.guns.mounts as Mount[];
  const i = mounts.findIndex((m) => m.face > 0);
  /** A galleon of the player's in open water, with a torpedo tube on that mount and nothing on the others, and no other ship about. */
  const armed = () => {
    const g = soloGame(1, SPAWN, 'galleon');
    g.ships = [g.player];
    g.maxEnemies = 1;
    g.player.sails.notch = 0;
    restoreGuns(g.player.guns, def(g.player, 'guns'), mounts.map((_, n) => (n === i ? 'torpedo-tube' : null)));
    const from = muzzle(g.player, mounts[i], g.player.guns.mounts[i]);
    const out = g.player.heading + mounts[i].face;
    return { g, ship: g.player, from, out, at: (d: number) => ({ x: from.x + Math.cos(out) * d, y: from.y + Math.sin(out) * d }) };
  };
  mounts[i].type = 'tube';
  try {
    check('a torpedo tube and its torpedo are well formed kinds, and the tube goes on a mount for one', checkKinds().every((w) => !w.includes('torpedo')) && armed().ship.guns.mounts[i].gun === 'torpedo-tube', checkKinds().filter((w) => w.includes('torpedo')).join('; ') || `the mount holds ${armed().ship.guns.mounts[i].gun}`);

    // Fired at a point 30 m off with nothing in the way: it sets off at the speed of the tube, runs on past the aim, and is gone at the end of the tube's range.
    const open = armed();
    const fired = fireAt(open.g, open.ship, open.at(30).x, open.at(30).y, 'tube');
    tick(open.g, { turn: 0 }, STEP);
    const [t] = torpedoes(open.g);
    const count = torpedoes(open.g).length;
    const balls = [...each(open.g, 'cannonball')].length;
    const fires = open.g.events.filter((e) => e.type === 'fire').length;
    const pace = t ? Math.hypot(t.motion.vx, t.motion.vy) : 0;
    const start = t ? { ...t.pos } : open.from;
    for (let n = 0; n < 4 / STEP; n++) tick(open.g, { turn: 0 }, STEP);
    const run = t ? Math.hypot(t.pos.x - start.x, t.pos.y - start.y) : 0;
    const stillRunning = torpedoes(open.g).length === 1 && met(open.g).length === 0;
    check('a tube fires one torpedo, which runs at about 25 m a second', fired && count === 1 && balls === 0 && fires === 1 && Math.abs(pace - 25) < 0.01 && Math.abs(run - 100) < 1, `${count} torpedo and ${balls} cannonballs from ${fires} gun reported; set off at ${pace.toFixed(2)} m/s, and ran ${run.toFixed(1)} m in 4 s`);
    for (let n = 0; n < 13 / STEP; n++) tick(open.g, { turn: 0 }, STEP);
    const ends = met(open.g);
    const reached = ends[0] ? Math.hypot(ends[0].x - open.from.x, ends[0].y - open.from.y) : 0;
    check('it runs the whole range of its tube, past a nearer aim, and is then gone into the water', stillRunning && torpedoes(open.g).length === 0 && ends.length === 1 && ends[0].surface === 'water' && Math.abs(reached - tube.range) < 2, `aimed 30 m off; still running at 100 m: ${stillRunning}; gone ${reached.toFixed(1)} m from the muzzle, of ${tube.range} m, on the ${ends[0]?.surface}`);
    check('the tube is then loading, for as long as its row says', Math.abs(open.ship.guns.mounts[i].reload - (tube.reload - 17)) < 0.1, `${open.ship.guns.mounts[i].reload.toFixed(2)} s left of ${tube.reload} s, 17 s after firing`);

    // A hulk 60 m off the tube: the torpedo holes her for what its kind does.
    const fight = armed();
    const hulk = shipAt(fight.g, fight.at(60).x, fight.at(60).y, 'galleon', 99);
    hulk.sails.notch = 0;
    const whole = hulk.health.hp;
    fireAt(fight.g, fight.ship, hulk.pos.x, hulk.pos.y, 'tube');
    for (let n = 0; n < 4 / STEP; n++) tick(fight.g, { turn: 0 }, STEP);
    const onHulk = met(fight.g).filter((e) => e.surface === 'hull' && e.ship === hulk.id);
    check('a torpedo holes the first ship in its path for 120, and is gone', whole - hulk.health.hp === hit && hit === 120 && onHulk.length === 1 && torpedoes(fight.g).length === 0 && met(fight.g).length === 1, `the hulk lost ${whole - hulk.health.hp} of ${whole}; ${onHulk.length} torpedo struck her hull; ${torpedoes(fight.g).length} still running`);

    // One launched from the far side of the ship that fired it, straight through her: it passes through her and holes the hulk beyond. This one is made to sink her.
    const { kills } = fight.g.local;
    const { gold } = fight.ship;
    const mine = fight.ship.health.hp;
    const behind = { x: fight.ship.pos.x - Math.cos(fight.out) * 30, y: fight.ship.pos.y - Math.sin(fight.out) * 30 };
    const through = !!hullMetBetween(fight.ship, behind.x, behind.y, hulk.pos.x, hulk.pos.y);
    fireTorpedo(fight.g, fight.ship, behind.x, behind.y, Math.cos(fight.out) * tube.speed, Math.sin(fight.out) * tube.speed, tube.range / tube.speed, 'torpedo', 100);
    for (let n = 0; n < 6 / STEP; n++) tick(fight.g, { turn: 0 }, STEP);
    const onMe = met(fight.g).filter((e) => e.ship === fight.ship.id).length;
    check('a torpedo does not hit the ship that fired it, though it runs through her', through && onMe === 0 && fight.ship.health.hp === mine && hulk.health.hp === 0, `its path crosses her hull: ${through}; ${onMe} struck her, and she has ${fight.ship.health.hp} of ${mine}; the hulk beyond has ${hulk.health.hp}`);
    check('whoever owns the ship that fired a torpedo is credited with what it sinks', hulk.hull.sinking > 0 && fight.g.local.kills === kills + 1 && fight.g.local.ship.gold === gold + BOUNTY, `kills ${kills} → ${fight.g.local.kills}; gold ${gold} → ${fight.g.local.ship.gold}`);
    {
      const { g, hulk: other } = gunnery(60, 0);
      const before = other.health.hp;
      fireTorpedo(g, g.player, g.player.pos.x, g.player.pos.y, 25, 0, 16, 'torpedo', 0.5);
      for (let n = 0; n < 4 / STEP; n++) tick(g, { turn: 0 }, STEP);
      check('a hit by a torpedo takes off what it does, times the power of its tube', before - other.health.hp === 60, `a torpedo from a tube of power 0.5: ${before - other.health.hp}`);
    }

    // Off the home shore, one is sent straight at the land, and a cannonball after it the same way to come down 20 m inland.
    const coast = armed();
    const head = { x: HOME.anchorage.x, y: HOME.anchorage.y };
    const off = directionAwayFromNearestLand(head.x, head.y);
    const sea = { x: head.x + off.x * 50 - off.y * 70, y: head.y + off.y * 50 + off.x * 70 };
    const toShore = distanceToNearestShoreline(sea.x, sea.y);
    const away = directionAwayFromNearestLand(sea.x, sea.y);
    fireTorpedo(coast.g, coast.ship, sea.x, sea.y, -away.x * tube.speed, -away.y * tube.speed, tube.range / tube.speed);
    fireCannonball(coast.g, coast.ship, sea.x, sea.y, -away.x * 120, -away.y * 120, (toShore + 20) / 120);
    for (let n = 0; n < (toShore / tube.speed + 3) / STEP; n++) tick(coast.g, { turn: 0 }, STEP);
    const beached = met(coast.g);
    const ball = (coast.g.events.filter((e) => e.type === 'impact') as Extract<Game['events'][number], { type: 'impact' }>[]).find((e) => e.shot === 'cannonball');
    const stoppedAt = beached[0] ? distanceToNearestShoreline(beached[0].x, beached[0].y) : NaN;
    const ballAt = ball ? distanceToNearestShoreline(ball.x, ball.y) : NaN;
    check('a torpedo stops at the shore, where a cannonball sent the same way flies on over the land', toShore > 20 && beached.length === 1 && beached[0].surface === 'land' && Math.abs(stoppedAt) < 0.5 && torpedoes(coast.g).length === 0 && ball?.surface === 'land' && ballAt < -10, `sent from ${toShore.toFixed(0)} m off the shore; the torpedo was gone on the ${beached[0]?.surface}, ${stoppedAt.toFixed(2)} m from the shoreline; the cannonball came down on the ${ball?.surface}, ${(-ballAt).toFixed(1)} m inland`);

    // What a client is told of one, and what it makes of it.
    const net = armed();
    fireAt(net.g, net.ship, net.at(100).x, net.at(100).y, 'tube');
    for (let n = 0; n < 3; n++) tick(net.g, { turn: 0 }, STEP);
    const snap = seenOf(net.g, net.g.local);
    const seen = [...eachOf(decode(snap), 'torpedo', 'pos', 'motion', 'flight')];
    check('a torpedo reaches the client as an entity with its component, and is one for the torpedo painter', seen.length === 1 && seen[0].kind === 'torpedo' && seen[0].torpedo?.damage === 120 && seen[0].torpedo?.from === net.ship.id && Math.abs(Math.hypot(seen[0].motion.vx, seen[0].motion.vy) - 25) < 0.01 && Math.abs(seen[0].flight.life - 16) < 1e-9, `the client sees ${seen.length} ${seen[0]?.kind}: damage ${seen[0]?.torpedo?.damage}, from ship ${seen[0]?.torpedo?.from}, a run of ${seen[0]?.flight.life} s`);

    // What a gun fires must be something that can be launched.
    (tube as GunDef).shot = 'tree';
    const wrong = checkKinds();
    (tube as GunDef).shot = 'torpedo';
    check('a gun that fires a kind that is neither a cannonball nor a torpedo is found when the kinds are checked', wrong.filter((w) => w.startsWith('gun ')).join() === 'gun torpedo-tube: it fires a kind that is neither a cannonball nor a torpedo: tree', wrong.filter((w) => w.startsWith('gun ')).join('; ') || 'nothing wrong');
  } finally {
    mounts[i].type = 'gun';
  }
  check('with the mount put back again, every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');
}

// Her guns and her torpedo tubes are fired apart, and asked about apart. No ship has a tube or a gun on her middle line yet, so a galleon is
// given them while this is checked, and put back after: the first mount of each side is made a tube, and the last of each side is turned to face dead ahead and dead astern.
{
  const mounts = KINDS.galleon.guns.mounts as Mount[];
  const starboard = mounts.flatMap((m, n) => (m.face > 0 ? [n] : []));
  const port = mounts.flatMap((m, n) => (m.face < 0 ? [n] : []));
  const tubes = [port[0], starboard[0]];
  const ahead = port[port.length - 1];
  const astern = starboard[starboard.length - 1];
  const asBuilt = mounts.map((m) => ({ type: m.type, face: m.face }));
  const plain = shipAt(soloGame(1, SPAWN), SPAWN.x, SPAWN.y, 'galleon');
  const plainBanks = `${hasBank(plain, 'port')} ${hasBank(plain, 'starboard')} ${hasBank(plain, 'centre')} ${hasBank(plain, 'tubes')}`;
  /** Stand a torpedo tube on each of the two tube mounts of a galleon, and leave her other guns as they are. With `only`, take every other gun off her. */
  const giveTubes = (ship: Ship, only = false) => restoreGuns(ship.guns, def(ship, 'guns'), mounts.map((_, n) => (tubes.includes(n) ? 'torpedo-tube' : only ? null : undefined)));
  /** A galleon with the player at her helm in open water, with her tubes fitted, and a point 80 m off her starboard beam. */
  const armed = () => {
    const g = soloGame(1, SPAWN, 'galleon');
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    giveTubes(g.player);
    const out = g.player.heading + Math.PI / 2;
    return { g, ship: g.player, x: g.player.pos.x + Math.cos(out) * 80, y: g.player.pos.y + Math.sin(out) * 80 };
  };
  /** Which of her mounts have been ordered to fire and have not yet: 'g' for a gun, 't' for a tube, in the order of her kind's mounts. */
  const ordered = (ship: Ship) => ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [mounts[n].type === 'tube' ? 't' : 'g'] : [])).join('');
  for (const n of tubes) mounts[n].type = 'tube';
  mounts[ahead].face = 0;
  mounts[astern].face = Math.PI;
  try {
    // Seven mounts a side: one of each side is a tube and one faces fore or aft, which leaves five guns of the starboard side to bear on a point off that beam.
    const a = armed();
    const guns = fireAt(a.g, a.ship, a.x, a.y);
    const gunsOrdered = ordered(a.ship);
    const b = armed();
    const tube = fireAt(b.g, b.ship, b.x, b.y, 'tube');
    const tubeOrdered = ordered(b.ship);
    check('an order to fire fires her guns and not her tubes, and an order to her tubes fires them and not her guns', guns && /^g+$/.test(gunsOrdered) && tube && tubeOrdered === 't', `with no sort named: ${gunsOrdered || 'none'}; to her tubes: ${tubeOrdered || 'none'}`);
    check('she can fire at a point with a sort of gun only while one of that sort is loaded and bears', !canFire(a.ship, a.x, a.y) && canFire(a.ship, a.x, a.y, 'tube') && canFire(b.ship, b.x, b.y) && !canFire(b.ship, b.x, b.y, 'tube'), `guns ordered: guns ${canFire(a.ship, a.x, a.y)}, tubes ${canFire(a.ship, a.x, a.y, 'tube')}; tube ordered: guns ${canFire(b.ship, b.x, b.y)}, tubes ${canFire(b.ship, b.x, b.y, 'tube')}`);

    const heavy = GUNS['heavy-cannon'];
    const row = GUNS['torpedo-tube'];
    const tubesOnly = armed();
    giveTubes(tubesOnly.ship, true);
    check('the reach and the speed of her guns leave her tubes out, and those of her tubes are the tube\'s', gunReach(a.ship) === heavy.range && shotSpeed(a.ship) === heavy.speed && gunReach(a.ship, 'tube') === row.range && shotSpeed(a.ship, 'tube') === row.speed && gunReach(tubesOnly.ship) === 0 && shotSpeed(tubesOnly.ship) === 0 && gunReach(tubesOnly.ship, 'tube') === row.range, `guns ${gunReach(a.ship)} m at ${shotSpeed(a.ship)} m/s; tubes ${gunReach(a.ship, 'tube')} m at ${shotSpeed(a.ship, 'tube')} m/s; with tubes alone, guns ${gunReach(tubesOnly.ship)} m and tubes ${gunReach(tubesOnly.ship, 'tube')} m`);

    // The fire command: 'tube' is her tubes, and no sort or anything else is her guns.
    const told = (type: unknown) => {
      const c = armed();
      applyCommand(c.g, c.g.local, { c: 'fire', x: c.x, y: c.y, ...(type === undefined ? {} : { type }) } as Command);
      return ordered(c.ship);
    };
    const [bare, asTube, asGun, rubbish, number] = [told(undefined), told('tube'), told('gun'), told('torpedo'), told(7)];
    check('the fire command fires her tubes when it says so, and her guns when it says nothing or anything else', asTube === 't' && /^g+$/.test(bare) && asGun === bare && rubbish === bare && number === bare, `no sort: ${bare}; 'tube': ${asTube}; 'gun': ${asGun}; 'torpedo': ${rubbish}; 7: ${number}`);

    // How loaded each bank is. Starboard has five guns, which go off one after another, so that 2 s on they have been loading for a little less than that on average. The mounts turned fore and aft are the two of the centre, and the two tubes are the tubes.
    const loadedOf = (ship: Ship) => (['port', 'starboard', 'centre', 'tubes'] as const).map((id) => bankLoaded(ship, id).toFixed(2)).join(' ');
    const fresh = loadedOf(armed().ship);
    for (let n = 0; n < 2 / STEP; n++) tick(a.g, { turn: 0 }, STEP);
    for (let n = 0; n < 2 / STEP; n++) tick(b.g, { turn: 0 }, STEP);
    const afterGuns = loadedOf(a.ship);
    const afterTube = loadedOf(b.ship);
    // The gun turned to face astern fires at a point astern, and then the centre is half loaded.
    const c = armed();
    const aft = { x: c.ship.pos.x - Math.cos(c.ship.heading) * 120, y: c.ship.pos.y - Math.sin(c.ship.heading) * 120 };
    const aftFired = fireAt(c.g, c.ship, aft.x, aft.y);
    const aftOrdered = c.ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [n] : []));
    const afterAft = loadedOf(c.ship);
    check('every mount is in one bank: a gun that faces dead ahead or dead astern is of the centre, a tube is of the tubes, and a plain galleon has neither', bankOf(mounts[ahead]) === 'centre' && bankOf(mounts[astern]) === 'centre' && sideOf(mounts[astern]) === null && tubes.every((n) => bankOf(mounts[n]) === 'tubes') && sideOf({ ...mounts[ahead], face: 0.3 }) === 1 && sideOf({ ...mounts[ahead], face: -2.5 }) === 0 && sideOf({ ...mounts[ahead], face: (3 * Math.PI) / 2 }) === 0 && plainBanks === 'true true false false' && hasBank(a.ship, 'centre') && hasBank(a.ship, 'tubes'), `facing 0: ${bankOf(mounts[ahead])}; facing π: ${bankOf(mounts[astern])}; a plain galleon has port, starboard, centre, tubes: ${plainBanks}`);
    check('each bank is as loaded as its own guns are, whatever the others have done', fresh === '1.00 1.00 1.00 1.00' && afterGuns === `1.00 ${((2 - 2 * RIPPLE) / heavy.reload).toFixed(2)} 1.00 1.00` && afterTube === `1.00 1.00 1.00 ${(0.5 + 1 / row.reload).toFixed(2)}` && aftFired && aftOrdered.join() === String(astern) && afterAft === '1.00 1.00 0.50 1.00', `port, starboard, centre, tubes. Fresh: ${fresh}; 2 s after a broadside to starboard: ${afterGuns}; 2 s after the starboard tube: ${afterTube}; the stern gun ordered to fire: ${afterAft}`);
  } finally {
    mounts.forEach((m, n) => Object.assign(m, asBuilt[n]));
  }
  check('with the galleon put back again, every kind is well formed and she has no centre and no tubes', checkKinds().length === 0 && !hasBank(plain, 'centre') && !hasBank(plain, 'tubes'), checkKinds().join('; ') || 'nothing wrong');
}

// The destroyer: the first ship with no masts, with a gun turret on her middle line forward and aft and a torpedo tube on each side.
{
  const row = KINDS.destroyer;
  const mounts: Mount[] = row.guns.mounts;
  const turrets = mounts.flatMap((m, n) => (m.type === 'turret' ? [n] : []));
  const tubes = mounts.flatMap((m, n) => (m.type === 'tube' ? [n] : []));
  const [fore, aft] = turrets;
  /** A destroyer with the player at her helm in open water, heading east and stopped, with nothing else afloat. */
  const steel = () => {
    const g = soloGame(1, SPAWN, 'destroyer');
    g.ships = [g.player];
    g.maxEnemies = 0;
    g.player.sails.notch = 0;
    g.player.heading = 0;
    return { g, ship: g.player };
  };
  /** A point `far` metres from her middle, `round` radians clockwise from her bow. */
  const off = (ship: Ship, round: number, far = 150) => ({ x: ship.pos.x + Math.cos(ship.heading + round) * far, y: ship.pos.y + Math.sin(ship.heading + round) * far });
  /** Which of her mounts have been ordered to fire and have not yet, by the sort of each, in the order of her kind's mounts. */
  const ordered = (ship: Ship) => ship.guns.mounts.flatMap((gun, n) => (gun.fireIn >= 0 ? [mounts[n].type] : [])).join(' ');

  const a = steel();
  const carried = a.ship.guns.mounts.map((gun) => gun.gun).join(' ');
  check('the kinds are well formed with a destroyer among them, and she has no masts', checkKinds().length === 0 && row.sails.masts.length === 0, checkKinds().join('; ') || 'nothing wrong');
  check('a destroyer starts with a deck gun forward and aft and a torpedo tube on each side', turrets.length === 2 && tubes.length === 2 && turrets.every((n) => a.ship.guns.mounts[n].gun === 'deck-gun') && tubes.every((n) => a.ship.guns.mounts[n].gun === 'torpedo-tube') && mounts[fore].x > mounts[aft].x, `her mounts carry: ${carried}`);

  // Fired with the guns: an order that names no sort fires her turrets, and one to her tubes fires only those. A point on her starboard beam is in reach of both turrets and of the starboard tube.
  const beam = off(a.ship, Math.PI / 2, 80);
  const guns = fireAt(a.g, a.ship, beam.x, beam.y);
  const gunsOrdered = ordered(a.ship);
  const b = steel();
  const tube = fireAt(b.g, b.ship, beam.x, beam.y, 'tube');
  const tubeOrdered = ordered(b.ship);
  const c = steel();
  applyCommand(c.g, c.g.local, { c: 'fire', x: beam.x, y: beam.y });
  check('an order to fire that names no sort fires her turrets and not her tubes, an order to her tubes the reverse, and the fire command fires her turrets', guns && gunsOrdered === 'turret turret' && tube && tubeOrdered === 'tube' && ordered(c.ship) === 'turret turret', `no sort: ${gunsOrdered || 'none'}; to her tubes: ${tubeOrdered || 'none'}; the fire command: ${ordered(c.ship) || 'none'}`);
  check('her reach and the speed of her shot are those of her deck guns, and she can fire where a turret bears', gunReach(c.ship) === GUNS['deck-gun'].range && shotSpeed(c.ship) === GUNS['deck-gun'].speed && gunReach(c.ship, 'tube') === GUNS['torpedo-tube'].range && canFire(steel().ship, beam.x, beam.y), `guns reach ${gunReach(c.ship)} m at ${shotSpeed(c.ship)} m/s; tubes reach ${gunReach(c.ship, 'tube')} m`);

  // Where each turret bears: the forward one ahead and well round on either bow, the after one astern and well round on either quarter, and both on either beam.
  const d = steel().ship;
  const bearsAt = (n: number, round: number) => { const at = off(d, round); return bears(d, mounts[n], at.x, at.y); };
  // A bow and a quarter are taken as 0.6 of a radian, about 34 degrees, off her bow and off her stern.
  const rounds = { ahead: 0, 'starboard bow': 0.6, 'starboard beam': Math.PI / 2, 'starboard quarter': Math.PI - 0.6, astern: Math.PI, 'port quarter': -(Math.PI - 0.6), 'port beam': -Math.PI / 2, 'port bow': -0.6 };
  const where = (n: number) => Object.entries(rounds).flatMap(([name, round]) => (bearsAt(n, round) ? [name] : [])).join(', ');
  check('the forward turret bears ahead, on either bow and on either beam, and not astern or on a quarter', where(fore) === 'ahead, starboard bow, starboard beam, port beam, port bow', where(fore));
  check('the after turret bears astern, on either quarter and on either beam, and not ahead or on a bow', where(aft) === 'starboard beam, starboard quarter, astern, port quarter, port beam', where(aft));

  // Her banks: her turrets are of the centre and her tubes are the tubes, and she has no mount of either broadside.
  const has = (['port', 'starboard', 'centre', 'tubes'] as const).filter((id) => hasBank(d, id)).join(' ');
  check('a destroyer has guns on her middle line and tubes, and no broadside', has === 'centre tubes' && turrets.every((n) => bankOf(mounts[n]) === 'centre' && sideOf(mounts[n]) === null) && tubes.map((n) => sideOf(mounts[n])).join() === '0,1', `her banks: ${has}; her tubes are on sides ${tubes.map((n) => sideOf(mounts[n])).join()}`);

  // A twin gun on the forward turret fires two shells at a point ahead, where the after turret does not bear.
  const e = steel();
  e.g.local.ship.gold = 5000;
  const wrongOnTurret = fitBlock(e.ship, fore, 'cannon', e.g.local);
  const tubeOnTurret = fitBlock(e.ship, fore, 'torpedo-tube', e.g.local);
  const gunOnTube = fitBlock(e.ship, tubes[0], 'deck-gun', e.g.local);
  buy(e.g, e.g.local, 'gun', 'twin-deck-gun');
  applyCommand(e.g, e.g.local, { c: 'fit', ship: e.ship.id, mount: fore, gun: 'twin-deck-gun' });
  const paid = 5000 - e.g.local.ship.gold;
  for (let n = 0; n < (GUNS['twin-deck-gun'].reload + 0.1) / STEP; n++) tick(e.g, { turn: 0 }, STEP);
  const ahead = off(e.ship, 0, 200);
  fireAt(e.g, e.ship, ahead.x, ahead.y);
  tick(e.g, { turn: 0 }, STEP);
  const shells = [...each(e.g, 'cannonball')].filter((s) => s.kind === 'shell').length;
  const fires = e.g.events.filter((ev) => ev.type === 'fire').length;
  check('a twin gun bought for a turret mount fires two shells at once, as one gun', e.ship.guns.mounts[fore].gun === 'twin-deck-gun' && paid === GUNS['twin-deck-gun'].price && shells === 2 && fires === 1, `fitted: ${e.ship.guns.mounts[fore].gun}, for ${paid} gold; shells in the air after one tick: ${shells}; guns heard to fire: ${fires}`);

  // Each sort of gun goes only on its own sort of mount.
  const g = soloGame(1, SPAWN, 'galleon');
  g.local.ship.gold = 5000;
  const turretOnGalleon = fitBlock(g.player, 0, 'deck-gun', g.local);
  applyCommand(g, g.local, { c: 'fit', ship: g.player.id, mount: 0, gun: 'deck-gun' });
  check('a cannon is refused on a turret mount, and a deck gun on a galleon\'s mount or a tube\'s, as the wrong sort', wrongOnTurret === 'Wrong sort of mount' && tubeOnTurret === 'Wrong sort of mount' && gunOnTube === 'Wrong sort of mount' && turretOnGalleon === 'Wrong sort of mount' && g.player.guns.mounts[0].gun === 'heavy-cannon' && g.local.ship.gold === 5000, `a cannon on her turret: ${wrongOnTurret}; a tube on her turret: ${tubeOnTurret}; a deck gun on her tube mount: ${gunOnTube}; a deck gun on a galleon: ${turretOnGalleon}`);

  // A galleon and a reaver are each changed for a destroyer for 3000 gold, and she then steams, turns and fires both sorts of gun without anything going wrong.
  for (const from of ['galleon', 'reaver'] as const) {
    const w = soloGame(1, SPAWN, from);
    w.ships = [w.player];
    w.maxEnemies = 0;
    w.local.ship.gold = 3500;
    const ship = w.player;
    const short = (() => { w.local.ship.gold = 2999; const why = buyBlock('destroyer', w.local); w.local.ship.gold = 3500; return why; })();
    applyCommand(w, w.local, { c: 'buy-ship', kind: 'destroyer' });
    setSail(ship.sails, 4);
    let wrong = '';
    let fired = 0;
    let launched = 0;
    let fastest = 0;
    let turned = 0;
    const before = w.events.length;
    try {
      for (let n = 0; n < 30 / STEP; n++) {
        const at = off(ship, Math.PI / 2, 120);
        if (n % 120 === 0) applyCommand(w, w.local, { c: 'fire', x: at.x, y: at.y });
        if (n % 600 === 60) applyCommand(w, w.local, { c: 'fire', x: at.x, y: at.y, type: 'tube' });
        const heading = ship.heading;
        tick(w, { turn: n * STEP > 15 ? 1 : 0 }, STEP);
        turned += Math.abs(wrapAngle(ship.heading - heading));
        launched = Math.max(launched, [...each(w, 'torpedo')].length);
        fastest = Math.max(fastest, speed(ship.motion));
      }
    } catch (err) {
      wrong = String(err);
    }
    fired = w.events.slice(before).filter((ev) => ev.type === 'fire').length;
    check(`a ${from} is changed for a destroyer for 3000 gold, and she then steams, turns and fires her turrets and her tubes`, short === 'Not enough gold' && ship.kind === 'destroyer' && w.local.ship.gold === 500 && wrong === '' && fastest > topSpeed(ship, 1) * 0.9 && turned > 0.5 && fired >= 10 && launched > 0, `with 2999 gold: ${short}; now a ${ship.kind} with ${w.local.ship.gold} gold left; ${wrong || 'nothing thrown'}; fastest ${fastest.toFixed(1)} of ${topSpeed(ship, 1).toFixed(1)} m/s; turned ${turned.toFixed(2)} rad; guns fired ${fired} times; torpedoes in the water at once: ${launched}`);
  }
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
    check(`${kindDef(e.kind).name} patrol keeps sailing and stays near`, slow[k] / n < 0.1 && aground[k] / n < 0.05 && d < 2000, `slow ${((100 * slow[k]) / n).toFixed(0)}%, aground ${((100 * aground[k]) / n).toFixed(0)}%, ${d.toFixed(0)} m away`);
  });
}

// --- Starting at home ----------------------------------------------------------------
{
  const g = soloGame();
  g.maxEnemies = 0;
  g.ships = [g.player];
  const ship = g.player;
  const lay = { x: ship.pos.x, y: ship.pos.y };
  for (let i = 0; i < 20 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const drift = Math.hypot(ship.pos.x - lay.x, ship.pos.y - lay.y);
  applyCommand(g, g.local, { c: 'sail', d: 1 });
  for (let i = 0; i < 10 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('a new player\'s ship lies at anchor at home until they make sail', drift < 0.5 && !ship.hull.aground && speed(ship.motion) > 2, `drifted ${drift.toFixed(2)} m in 20 s; then under way at ${speed(ship.motion).toFixed(1)} m/s`);

  // Ships brought home lie in rows, each clear of the others and of the shore.
  const h = soloGame();
  h.maxEnemies = 0;
  h.ships = [h.player];
  for (let i = 0; i < 14; i++) addPlayer(h, `P${i}`, 'galleon');
  const all = ships(h);
  let nearest = Infinity;
  for (const a of all) for (const b of all) if (a !== b) nearest = Math.min(nearest, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y));
  const shore = Math.min(...all.map((s) => distanceToNearestShoreline(s.pos.x, s.pos.y)));
  check('every ship at home lies in a place of her own, afloat', all.length === 15 && nearest > 45 && shore > 40, `${all.length} ships, the closest two ${nearest.toFixed(0)} m apart, the nearest to land ${shore.toFixed(0)} m off`);
}

// --- Going down ------------------------------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  const ship = g.player;
  earn(g.local.ship, 250);
  damageShip(g, ship, 1000, null);
  tick(g, { turn: 1 }, STEP);
  const helpless = ship.sails.notch === 0 && g.local.ship.gold === 250;
  applyCommand(g, g.local, { c: 'sail', d: 1 });
  const ignored = ship.sails.notch === 0;
  for (let i = 0; i < (SINK_TIME + 1) / STEP; i++) tick(g, { turn: 0 }, STEP);
  const home = Math.hypot(ship.pos.x - HOME.anchorage.x, ship.pos.y - HOME.anchorage.y);
  applyCommand(g, g.local, { c: 'sail', d: 1 });
  check('a player whose ship goes down is back at anchor at home in the same ship, whole, without their gold, and can sail her', helpless && ignored && g.player === ship && ship.hull.sinking === 0 && ship.health.hp === def(ship, 'health').max && home < 400 && g.local.ship.gold === 0 && ship.sails.notch === 1, `${home.toFixed(0)} m from the anchorage with ${ship.health.hp} health and ${g.local.ship.gold} gold`);
}

// --- Several ships of one player's ------------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  const mine = addShip(g, g.local, 'brig');
  g.ships = [g.player, mine];
  place(mine.pos, SPAWN.x + 60, SPAWN.y);
  const foe = shipAt(g, SPAWN.x + 130, SPAWN.y);
  for (const s of [g.player, mine, foe]) s.sails.notch = 0;
  fireAt(g, g.player, foe.pos.x, foe.pos.y);
  for (let i = 0; i < 4 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const hitFoe = foe.health.hp < def(foe, 'health').max;
  // A torpedo is sent along the same line.
  const before = foe.health.hp;
  fireTorpedo(g, g.player, g.player.pos.x, g.player.pos.y, 25, 0, 16, 'torpedo', 0.1);
  for (let i = 0; i < 7 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('shot and torpedoes pass through the other ships of whoever fired them, and hit what is beyond', mine.health.hp === def(mine, 'health').max && hitFoe && foe.health.hp < before, `hers has ${mine.health.hp} left; the other ${foe.health.hp}, and ${before} before the torpedo`);

  // One they are not sailing earns gold of her own, and goes down with it. The one they are sailing keeps hers.
  const third = shipAt(g, mine.pos.x, mine.pos.y + 60, 'cutter');
  earn(g.player, 250);
  const kills = g.local.kills;
  damageShip(g, third, 1000, mine);
  const earned = `${mine.gold} and ${g.player.gold}`;
  check('a ship is paid for what she sinks though nobody is at her helm, and her owner is credited with it', earned === `${BOUNTY} and 250` && g.local.kills === kills + 1, `she and the one they are sailing carry ${earned}`);
  damageShip(g, mine, 1000, null);
  for (let i = 0; i < (SINK_TIME + 1) / STEP; i++) tick(g, { turn: 0 }, STEP);
  const home = Math.hypot(mine.pos.x - HOME.anchorage.x, mine.pos.y - HOME.anchorage.y);
  const stayed = Math.hypot(g.player.pos.x - SPAWN.x, g.player.pos.y - SPAWN.y);
  check('a ship of theirs that they are not sailing comes back at home when she sinks, without the gold she carried', home < 400 && mine.health.hp === def(mine, 'health').max && mine.gold === 0 && g.player.gold === 250 && stayed < 50, `${home.toFixed(0)} m from the anchorage with ${mine.gold} gold; the one they are sailing carries ${g.player.gold} and moved ${stayed.toFixed(0)} m`);

  // And when they leave, every ship of theirs does.
  const had = fleet(g, g.local).length;
  removePlayer(g, g.local);
  check('all the ships of a player who leaves go with them', had === 2 && fleet(g, g.local).length === 0, `${had} ships, then ${fleet(g, g.local).length}`);
}

// --- Orders ----------------------------------------------------------------------------
{
  const g = soloGame(1, SPAWN);
  const me = g.local;
  const mine = [0, 1, 2].map((i) => {
    const s = addShip(g, me, i ? 'brig' : 'sloop');
    place(s.pos, SPAWN.x + (i - 1) * 60, SPAWN.y + 150);
    return s;
  });
  const [lead] = mine;
  g.ships = [g.player, ...mine];
  const other = addPlayer(g, 'Other');
  const a = { x: SPAWN.x + 30, y: SPAWN.y - 120 };
  const b = { x: SPAWN.x + 200, y: SPAWN.y - 120 };
  const order = (units: unknown, what: unknown, queue = false, who: Player = me) => applyCommand(g, who, { c: 'order', units, order: what, queue });
  const count = () => mine.reduce((n, s) => n + s.orders!.length, 0) + g.player.orders!.length + other.ship.orders!.length;

  order([lead.id], { do: 'move', ...a }, false, other);
  order([other.ship.id, g.player.id, 999999], { do: 'move', ...a });
  const notTheirs = count();
  order([lead.id], { do: 'move', ...HOME.middle });
  for (const bad of [null, 7, 'move', {}, { do: 'dance' }, { do: 'toString' }, { do: 'move' }, { do: 'move', x: NaN, y: 0 }]) order([lead.id], bad);
  for (const bad of [null, 'all', lead.id, [String(lead.id)], Array(5000).fill(lead.id)]) order(bad, { do: 'move', ...a });
  check('only her owner can order a ship, not while at her helm, and only to open water', notTheirs === 0 && count() === 0, `orders taken of somebody else's, of the one being sailed, or of none: ${notTheirs}; to the middle of the island, or not well formed: ${count() - notTheirs}`);

  order([lead.id, lead.id], { do: 'move', ...a });
  order([lead.id], { do: 'move', ...b }, true);
  const given = lead.orders!.length;
  const off = (s: Ship, p: { x: number; y: number }) => Math.hypot(s.pos.x - p.x, s.pos.y - p.y);
  let passed = Infinity;
  for (let i = 0; i < 120 / STEP && lead.orders!.length; i++) { tick(g, { turn: 0 }, STEP); passed = Math.min(passed, off(lead, a)); }
  for (let i = 0; i < 10 / STEP; i++) tick(g, { turn: 0 }, STEP);
  check('a ship under orders goes to each point in turn and stops at the last', given === 2 && passed < 26 && off(lead, b) < 40 && speed(lead.motion) < 0.1, `given ${given}; passed ${passed.toFixed(0)} m from the first, stopped ${off(lead, b).toFixed(0)} m from the second`);

  // Three sent to one point line up across the way they go, and none is shoved aside by another.
  const far = { x: SPAWN.x, y: SPAWN.y - 300 };
  order(mine.map((s) => s.id), { do: 'move', ...far });
  const places = mine.map((s) => s.orders![0]);
  for (let i = 0; i < 180 / STEP && mine.some((s) => s.orders!.length); i++) tick(g, { turn: 0 }, STEP);
  const there = mine.every((s, i) => off(s, places[i]) < 40);
  const apart = Math.min(off(mine[0], mine[1].pos), off(mine[1], mine[2].pos), off(mine[0], mine[2].pos));
  check('several ships sent to one point come to lie side by side there', there && mine.every((s) => !s.orders!.length) && apart > 25, `all at their places: ${there}; the nearest two ${apart.toFixed(0)} m apart`);

  // A new order takes the place of the old, and going down ends them all.
  order([lead.id], { do: 'move', ...a });
  order([lead.id], { do: 'move', ...b });
  const replaced = lead.orders!.length === 1 && lead.orders![0].x === b.x;
  damageShip(g, lead, 1000, null);
  tick(g, { turn: 0 }, STEP);
  check('a new order takes the place of the old one, and a ship going down has none', replaced && lead.orders!.length === 0, `replaced: ${replaced}; sinking: ${lead.orders!.length}`);
}

// Ships told to attack another.
{
  const g = soloGame(1, SPAWN);
  const me = g.local;
  const mine = [g.player, addShip(g, me, 'brig'), addShip(g, me, 'sloop')];
  mine.forEach((s, i) => place(s.pos, SPAWN.x, SPAWN.y + i * 50));
  takeHelm(me, null);
  const foes = [spawnEnemy(g, 'brig', { x: SPAWN.x + 320, y: SPAWN.y }), spawnEnemy(g, 'brig', { x: SPAWN.x + 380, y: SPAWN.y + 200 })];
  g.maxEnemies = 0;
  g.ships = [...mine, ...foes];
  const order = (ids: number[], what: unknown, queue = false) => applyCommand(g, me, { c: 'order', units: ids, order: what, queue });
  const ids = mine.map((s) => s.id);
  const count = () => mine.reduce((n, s) => n + s.orders!.length, 0);

  order([ids[0]], { do: 'attack', target: ids[1] });
  order([ids[0]], { do: 'attack', target: ids[0] });
  for (const target of [99999, 'x', null, undefined, 1.5]) order(ids, { do: 'attack', target });
  const wrong = count();
  const unarmed = mine[2].guns.mounts.map((gun) => gun.gun);
  mine[2].guns.mounts.forEach((gun) => { gun.gun = null; });
  order(ids, { do: 'attack', target: foes[0].id });
  const armed = mine.map((s) => s.orders!.length).join(' ');
  mine[2].guns.mounts.forEach((gun, i) => { gun.gun = unarmed[i]; });
  check('a ship is not told to attack itself, one of its own side, or nothing, and one with no guns is not told to attack at all', wrong === 0 && armed === '1 1 0', `${wrong} orders taken that should not be; of three, the last with no guns: ${armed}`);

  order(ids, { do: 'attack', target: foes[0].id });
  order(ids, { do: 'attack', target: foes[1].id }, true);
  const sunkAt = [0, 0];
  let t = 0;
  for (; t < 400 && count(); t += STEP) {
    tick(g, { turn: 0 }, STEP);
    foes.forEach((foe, i) => { if (!sunkAt[i] && foe.hull.sinking > 0) sunkAt[i] = t; });
  }
  const whole = mine.every((s) => s.health.hp === def(s, 'health').max);
  const gold = mine.reduce((n, s) => n + s.gold, 0);
  check('ships told to attack two others, one after the other, sink both and stop, and do each other no harm', sunkAt[0] > 0 && sunkAt[1] > sunkAt[0] && whole && mine.every((s) => s.sails.notch === 0), `sunk after ${sunkAt.map((at) => at.toFixed(0)).join(' and ')} s; theirs unhurt: ${whole}`);
  check('what ships sink under orders pays them, and is credited to their owner', me.kills === 2 && gold === 2 * BOUNTY, `${me.kills} kills; they carry ${mine.map((s) => s.gold).join(', ')} gold`);
}

// A chase that is being lost is given up, and one that is being won is not.
{
  /** Have ships of one kind chase one of another that sails straight away from them, and say when each gave up and what it did next. */
  const chase = (hunter: KindId, prey: KindId, ahead: number) => {
    const g = soloGame(1, SPAWN, hunter);
    const second = addShip(g, g.local, hunter);
    place(second.pos, SPAWN.x + 50, SPAWN.y);
    // Every ship is made heading north, where there is open water for as long as this lasts.
    const foe = shipAt(g, SPAWN.x, SPAWN.y - ahead, prey);
    g.maxEnemies = 0;
    g.ships = [g.player, second, foe];
    const mine = [g.player, second];
    takeHelm(g.local, null);
    const told: { at: number; to?: number }[] = [];
    applyCommand(g, g.local, { c: 'order', units: mine.map((s) => s.id), order: { do: 'attack', target: foe.id } });
    const after = { x: SPAWN.x, y: SPAWN.y - 200 };
    applyCommand(g, g.local, { c: 'order', units: [second.id], order: { do: 'move', ...after }, queue: true });
    let next = '';
    for (let t = 0; t < 60; t += STEP) {
      setSail(foe.sails, 3);
      g.events = [];
      tick(g, { turn: 0 }, STEP);
      for (const e of g.events) if (e.type === 'gave-up') { told.push({ at: t, to: e.to }); next = second.orders!.map((o) => o.do).join(); }
    }
    return { g, told, next, foe, stopped: mine[0].sails.notch === 0 && !mine[0].orders!.length };
  };
  const lost = chase('brig', 'sloop', 250);
  const level = chase('sloop', 'sloop', 250);
  const won = chase('sloop', 'brig', 140);
  const ok = (c: typeof lost) => c.told.length === 2 && c.told.every((e) => e.at > 25 && e.at < 50 && e.to === c.g.local.id) && c.next === 'move' && c.stopped;
  check('a ship that cannot catch another gives up the chase after half a minute, says so to her owner, and goes on to what she is to do next or stops', ok(lost) && ok(level), `brigs after a sloop: ${lost.told.map((e) => e.at.toFixed(0)).join(', ')} s, then ${lost.next}; sloops after a sloop: ${level.told.map((e) => e.at.toFixed(0)).join(', ')} s`);
  check('and one that is gaining does not', won.told.length === 0 && won.foe.health.hp < def(won.foe, 'health').max, `sloops after a brig gave up ${won.told.length} times, and she has ${won.foe.health.hp} health`);
}

// What a ship was carrying when she sank floats where she went down.
{
  const g = soloGame(1, SPAWN);
  const foe = shipAt(g, SPAWN.x + 300, SPAWN.y);
  const poor = shipAt(g, SPAWN.x + 300, SPAWN.y - 200);
  g.maxEnemies = 0;
  g.ships = [g.player, foe, poor];
  earn(foe, 70);
  earn(g.player, 30);
  const chests = () => [...each(g, 'gold', 'pos')].filter((e) => e.kind === 'chest');
  const run = (seconds: number) => { for (let i = 0; i < seconds / STEP; i++) tick(g, { turn: 0 }, STEP); };
  const where = { ...foe.pos };
  for (const s of [foe, poor]) damageShip(g, s, 1000, null);
  run(SINK_TIME - 1);
  const early = chests().length;
  run(2);
  const [chest] = chests();
  const placed = chests().length === 1 && chest.gold === 70 && Math.hypot(chest.pos.x - where.x, chest.pos.y - where.y) < 5;
  check('the gold of a ship that has sunk is left floating there once she is gone, and a ship with none leaves nothing', early === 0 && placed, `${early} while she was sinking, then ${chests().map((e) => e.gold).join(', ')} gold`);
  const seen = seenOf(g, g.local).entities.find((e) => e.id === chest.id);
  check('everyone near is shown it', seen?.gold === 70 && seen.pos !== undefined, JSON.stringify(seen));
  run(3);
  const left = chests().length === 1;
  place(g.player.pos, where.x - 80, where.y);
  run(0.1);
  const far = chests().length === 1;
  place(g.player.pos, where.x - 20, where.y);
  run(0.1);
  check('the first ship to come alongside takes it, and only once', left && far && !chests().length && g.player.gold === 100, `${chests().length} left; she carries ${g.player.gold}`);

  // One of a player's own can be fetched back, by however many ships are sent to it.
  const fetched = [1, 2, 3, 4].map((n) => {
    const g = soloGame(1, SPAWN);
    const mine = [g.player, ...Array.from({ length: n - 1 }, () => addShip(g, g.local, 'brig'))];
    mine.forEach((s, i) => place(s.pos, SPAWN.x + i * 50, SPAWN.y));
    const lost = addShip(g, g.local, 'brig');
    place(lost.pos, SPAWN.x + 30, SPAWN.y - 250);
    g.maxEnemies = 0;
    g.ships = [...mine, lost];
    takeHelm(g.local, null);
    earn(lost, 40);
    const at = { ...lost.pos };
    damageShip(g, lost, 1000, null);
    for (let i = 0; i < (SINK_TIME + 1) / STEP; i++) tick(g, { turn: 0 }, STEP);
    const dropped = lost.gold === 0;
    applyCommand(g, g.local, { c: 'order', units: mine.map((s) => s.id), order: { do: 'move', ...at } });
    for (let i = 0; i < 60 / STEP; i++) tick(g, { turn: 0 }, STEP);
    return dropped ? mine.reduce((sum, s) => sum + s.gold, 0) : -1;
  });
  check('ships sent to where it floats come near enough to take it, however many are sent', fetched.every((gold) => gold === 40), `one to four ships came back with ${fetched.join(', ')} of 40`);
}

// Taking the helm of a ship, and leaving it.
{
  const g = soloGame(1, SPAWN);
  const me = g.local;
  const first = g.player;
  const second = addShip(g, me, 'brig');
  place(second.pos, SPAWN.x + 80, SPAWN.y);
  const other = addPlayer(g, 'Other');
  const helm = (ship: unknown) => applyCommand(g, me, { c: 'helm', ship });
  const run = (seconds: number, turn = 0) => { for (let i = 0; i < seconds / STEP; i++) tick(g, { turn }, STEP); };

  applyCommand(g, me, { c: 'order', units: [second.id], order: { do: 'move', x: SPAWN.x + 80, y: SPAWN.y - 400 } });
  run(8);
  const was = speed(second.motion);
  setSail(first.sails, 3);
  helm(second.id);
  run(1);
  check('a player who takes the helm of another ship steers her as she was going, and the one they left stops', me.ship === second && was > 5 && speed(second.motion) > 5 && !second.orders!.length && first.sails.notch === 0, `she makes ${speed(second.motion).toFixed(1)} m/s with ${second.orders!.length} orders; the other has sail ${first.sails.notch} ordered`);

  for (const bad of [other.ship.id, 999999, 'x', undefined, NaN]) helm(bad);
  const kept = me.ship === second;
  const heading = second.heading;
  helm(null);
  run(4, 1);
  applyCommand(g, me, { c: 'sail', d: 1 });
  applyCommand(g, me, { c: 'fire', x: SPAWN.x, y: SPAWN.y });
  applyCommand(g, me, { c: 'buy-ship', kind: 'sloop' });
  me.admin = true;
  applyCommand(g, me, { c: 'teleport', x: SPAWN.x, y: SPAWN.y + 200 });
  const still = Math.abs(second.heading - heading) < 0.01 && second.sails.notch === 0 && first.sails.notch === 0;
  check('only a ship of theirs can be taken, and at no helm their controls move nothing', kept && me.ship === null && still && fleet(g, me).length === 2, `still at hers after asking for others: ${kept}; then at none: ${me.ship === null}; nothing moved: ${still}`);

  const seen = decode(seenOf(g, me));
  const at = lookingAt(g, me);
  check('a player at no helm is still shown their ships and what is round them', seen.players[0].ship === null && fleet(seen, seen.players[0]).length === 2 && at.x === first.pos.x, `${fleet(seen, seen.players[0]).length} ships of theirs in the picture`);

  // Her orders are for whoever gave them to know, and nobody else.
  applyCommand(g, me, { c: 'order', units: [second.id], order: { do: 'move', x: SPAWN.x + 300, y: SPAWN.y } });
  const [hers, theirs] = [me, other].map((who) => seenOf(g, who).entities.find((e) => e.id === second.id));
  check('a player is told what their own ships are to do, and nobody else is', hers?.orders?.[0]?.x === SPAWN.x + 300 && theirs !== undefined && theirs.orders === undefined, `they see ${JSON.stringify(hers?.orders)}; another sees ${JSON.stringify(theirs?.orders)}`);

  helm(first.id);
  earn(first, 100);
  earn(second, 30);
  damageShip(g, first, 1000, null);
  helm(second.id);
  const away = me.ship === second;
  helm(first.id);
  const refused = me.ship === second;
  run(SINK_TIME + 1);
  check('a ship that is going down can be left and not taken, and her gold goes with her all the same', away && refused && first.gold === 0 && second.gold === 30, `left: ${away}; could not be taken again: ${refused}; she carries ${first.gold}, the other ${second.gold}`);
}

// --- Kinds -------------------------------------------------------------------------
check('every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');

// --- Entities on the wire -----------------------------------------------------------
// A client that has only ever been sent changes ends up with the same world as one that joins now and is sent everything.
{
  const g = soloGame(1, SPAWN);
  const other = addPlayer(g, 'Other', 'galleon');
  const foe = spawnEnemy(g, 'brig');
  // Some far enough off to be told of less often.
  for (const [n, d] of [950, 1500, 2100, 3000].entries()) { const s = spawnEnemy(g, 'sloop'); s.pos.x = g.player.pos.x + d; s.pos.y = g.player.pos.y - 200 * n; }
  const ledger = new Ledger();
  const clients = [g.local, other].map((who) => ({ who, told: toldNothing(), picture: new Picture(), last: null as Snapshot | null, bytes: 0 }));
  const wrong: string[] = [];
  let compared = 0;
  let far = 0;
  for (let i = 0; i < 40 / STEP; i++) {
    const secs = i * STEP;
    // Something of everything: sailing, broadsides, someone leaving, a ship lost.
    g.player.sails.notch = 2;
    if (i % 90 === 0) fireAt(g, other.ship, foe.pos.x, foe.pos.y);
    if (Math.abs(secs - 10) < STEP / 2) damageShip(g, foe, 500, other.ship);
    if (Math.abs(secs - 25) < STEP / 2) removePlayer(g, other);
    tick(g, { turn: i % 400 < 200 ? 0.5 : -0.5 }, STEP);
    if (i % 3) continue;
    ledger.look(g);
    for (const c of clients) {
      if (!g.players.includes(c.who)) continue;
      const text = ledger.tell(g, c.who, c.told, i, 0, []);
      c.bytes += text.length;
      c.last = c.picture.add(JSON.parse(text));
      if (i % 60) continue;
      const fresh = seenOf(g, c.who);
      compared++;
      const flat = (snap: Snapshot) => new Map([...snap.standing.map((e) => ({ ...e, health: e.health?.hp })), ...snap.entities].map((e) => [e.id, JSON.stringify(Object.entries(e).sort(([a], [b]) => (a < b ? -1 : 1)))]));
      const [had, has] = [flat(c.last), flat(fresh)];
      const where = (id: number) => { const e = byId(g, id)!; return Math.hypot(e.pos!.x - c.who.ship.pos.x, e.pos!.y - c.who.ship.pos.y); };
      const told = new Map([...c.last.entities, ...c.last.standing].map((e) => [e.id, e.pos!]));
      for (const [id, text] of has) {
        // Far off, a client may be a little behind, but only a little.
        if (where(id) >= 900) {
          far++;
          const [a, b] = [told.get(id), byId(g, id)!.pos!];
          if (!a || Math.hypot(a.x - b.x, a.y - b.y) > 6) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s: ${id} is ${a ? Math.hypot(a.x - b.x, a.y - b.y).toFixed(1) : '?'} m out`);
        } else if (had.get(id) !== text) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s: ${had.get(id) ?? 'nothing'} for ${text}`);
      }
      // One that has sailed just out of what is told is kept a little longer, where one who joins now is not told of it.
      for (const id of had.keys()) if (!has.has(id) && !(byId(g, id) && where(id) >= 2500 && where(id) < 2750)) wrong.push(`${c.who.name} at ${secs.toFixed(0)} s still has ${id}`);
    }
  }
  check('a client sent only what changes has the same world as one that has just joined', wrong.length === 0 && compared > 40, wrong.length ? `${wrong.length} differences, the first: ${wrong[0].slice(0, 700)}` : `compared ${compared} times over 40 s; ${far} times something was over 900 m off, and never more than 6 m from where it should be`);
}

// What is far enough off is not told to a client at all, and one that comes back is told of whole.
{
  const g = soloGame(1, SPAWN);
  const foe = spawnEnemy(g, 'brig');
  const ledger = new Ledger();
  const told = toldNothing();
  const picture = new Picture();
  const at = (d: number) => {
    foe.pos.x = g.player.pos.x + d;
    foe.pos.y = g.player.pos.y;
    ledger.look(g);
    return picture.add(JSON.parse(ledger.tell(g, g.local, told, 0, 0, []))).entities.find((e) => e.id === foe.id);
  };
  const steps = [100, 2400, 2600, 2800, 2600, 2400];
  const seen = steps.map(at);
  const back = seen[5];
  const whole = back?.guns?.mounts.length === foe.guns.mounts.length && back?.health?.hp === foe.health.hp && back?.pos?.x === Math.round(foe.pos.x * 100) / 100;
  check('a ship over 2,500 m off is not told of, one already told of is kept to 2,750 m, and one that comes back is told of whole', seen.map((e) => (e ? 'y' : 'n')).join('') === 'yyynny' && whole, steps.map((d, i) => `${d} m: ${seen[i] ? 'told' : 'not'}`).join('; '));
}

// What is told of goes by where the player is looking, and their own ships are told of wherever they are.
{
  const g = soloGame(1, SPAWN);
  const foe = spawnEnemy(g, 'brig', { x: SPAWN.x + 6000, y: SPAWN.y });
  const near = spawnEnemy(g, 'brig', { x: SPAWN.x + 300, y: SPAWN.y });
  const told = () => seenOf(g, g.local).entities.map((e) => e.id);
  const sees = (ids: number[]) => [g.player, near, foe].map((s) => (ids.includes(s.id) ? 'y' : 'n')).join('');
  const atHer = sees(told());
  g.local.input = { turn: 0, lookAt: { x: SPAWN.x + 5800, y: SPAWN.y } };
  const away = sees(told());
  g.local.input = { turn: 0, lookAt: { x: NaN, y: 0 } };
  const nonsense = sees(told());
  check('a player is told of what is near where they look, and of their own ships wherever those are', atHer === 'yyn' && away === 'yny' && nonsense === 'yyn', `hers, one near her, one 6 km off: looking at her ${atHer}; looking there ${away}; looking nowhere ${nonsense}`);
}

// A crowded sea on the wire: a hundred ships under way cost each client little, and lying still they cost next to nothing.
{
  // Her guns are sent a mount at a time, so a ship changed for one with fewer mounts must lose the rest on the client too.
  const g = soloGame(1, SPAWN);
  const ship = g.local.ship;
  const ledger = new Ledger();
  const told = toldNothing();
  const picture = new Picture();
  const wrong: string[] = [];
  const kinds: KindId[] = ['galleon', 'destroyer', 'reaver', 'sloop', 'brig', 'cutter', 'destroyer', 'galleon'];
  kinds.forEach((to, n) => {
    rebuild(ship, to);
    ledger.look(g);
    const seen = picture.add(JSON.parse(ledger.tell(g, g.local, told, n, 0, []))).entities.find((e) => e.id === ship.id)!;
    const guns = (list: { gun: string | null }[]) => list.map((m) => m?.gun).join();
    if (guns(seen.guns!.mounts) !== guns(ship.guns.mounts)) wrong.push(`${to}: ${seen.guns!.mounts.length} mounts for ${ship.guns.mounts.length}`);
  });
  check('a client sees the guns of the new ship, and no others, when a ship is changed for another kind', !wrong.length, wrong.join('; ') || kinds.join(', '));
}

{
  const g = soloGame(1, SPAWN);
  g.maxEnemies = 0;
  const added = Array.from({ length: 100 }, (_, i) => {
    const s = spawnEnemy(g, 'galleon');
    s.pos.x = 3000 + (i % 10) * 120;
    s.pos.y = 3000 + Math.floor(i / 10) * 120;
    return s;
  });
  // Seen from the middle of them, and then from five kilometres off.
  const { x, y } = g.player.pos;
  const from = (px: number, py: number) => { g.player.pos.x = px; g.player.pos.y = py; };
  from(3600, 3600);
  const ledger = new Ledger();
  const told = toldNothing();
  const average = (n: number) => { let sum = 0; for (let i = 0; i < n * 3; i++) { tick(g, { turn: 0 }, STEP); if (i % 3 === 2) { ledger.look(g); sum += ledger.tell(g, g.local, told, i, 0, []).length; } } return sum / n / 1024; };
  average(5);
  const sailing = average(20);
  from(x - 5000, y);
  average(5);
  const distant = average(20);
  from(3600, 3600);
  for (const s of added) { s.patrol = undefined; s.sails.notch = 0; s.sails.set = 0; s.sails.rudder = 0; s.sails.turning = 0; s.motion.vx = 0; s.motion.vy = 0; }
  average(60);
  const still = average(20);
  check('a hundred ships under way are sent in little, and far off or lying still in next to nothing', sailing < 12 && distant < sailing / 5 && still < 2, `${sailing.toFixed(1)} KB a snapshot under way, ${distant.toFixed(1)} KB from far off, ${still.toFixed(1)} KB lying still`);
}

// A ship crosses the wire as an entity. How she patrols is told to nobody.
{
  const g = soloGame(1, SPAWN);
  const snap = seenOf(g, g.local);
  const sent = snap.entities.filter((e) => e.hull);
  const mine = sent.filter((e) => e.owner === g.local.id);
  const others = sent.filter((e) => e.owner === undefined);
  const seen = seenBy(decode(snap), g.local);
  check('a ship is sent as an entity, and nobody is told how she patrols', sent.length === g.ships.length && mine.length === 1 && others.length === ENEMY_KINDS.length && others.every((e) => !e.patrol && !!e.sails && !!e.guns) && seen.ships.length === sent.length, `${sent.length} ships sent; ${others.filter((e) => e.patrol).length} patrols told`);
  check('every ship that sails herself has a faction, a player\'s has none, and everyone is told which', others.every((e) => e.faction !== undefined && e.faction === kindDef(e.kind).patrol?.faction) && mine.every((e) => e.faction === undefined), others.map((e) => `${e.kind}: ${e.faction}`).join(', '));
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

// Shapes say how far a point is from their edge, and which way leads away from them.
{
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const dist = (s: Shape, x: number, y: number) => distanceToShape(s, x, y);
  const circle: Shape = { shape: 'circle', x: 10, y: 0, r: 5 };
  const capsule: Shape = { shape: 'capsule', x0: 0, y0: 0, x1: 20, y1: 0, r: 3 };
  const box: Shape = { shape: 'box', x: 0, y: 0, length: 20, width: 10, rot: Math.PI / 2, round: 0 };
  const rounded: Shape = { ...box, rot: 0, round: 2 };
  const square: Shape = { shape: 'polygon', points: [[0, 0], [10, 0], [10, 10], [0, 10]] };
  const notch: Shape = { shape: 'polygon', points: [[0, 0], [10, 0], [10, 10], [5, 2], [0, 10]] };
  check('a circle measures from its edge', near(dist(circle, 20, 0), 5) && near(dist(circle, 10, 2), -3), `${dist(circle, 20, 0)} outside, ${dist(circle, 10, 2)} inside`);
  check('a capsule measures from its line and round its ends', near(dist(capsule, 10, 7), 4) && near(dist(capsule, 24, 3), 2) && near(dist(capsule, 5, 0), -3), `${dist(capsule, 10, 7)} beside, ${dist(capsule, 24, 3)} off the end, ${dist(capsule, 5, 0)} on the line`);
  check('a box measures from its sides however it is turned', near(dist(box, 0, 14), 4) && near(dist(box, 9, 0), 4) && near(dist(box, 8, 14), 5) && near(dist(box, 0, 0), -5), `${dist(box, 0, 14)} off its end, ${dist(box, 9, 0)} off its side, ${dist(box, 8, 14)} off a corner, ${dist(box, 0, 0)} in the middle`);
  check('a rounded box is cut back at its corners only', near(dist(rounded, 14, 0), 4) && near(dist(rounded, 10, 5), 2 * Math.SQRT2 - 2), `${dist(rounded, 14, 0)} off its end, ${dist(rounded, 10, 5).toFixed(3)} at a corner`);
  check('a polygon measures from its nearest edge, inside and out', near(dist(square, 5, 5), -5) && near(dist(square, 13, 14), 5) && dist(notch, 5, 6) > 0 && dist(notch, 5, 1) < 0, `${dist(square, 5, 5)} in the middle, ${dist(square, 13, 14)} off a corner; in the notch ${dist(notch, 5, 6).toFixed(2)}, under it ${dist(notch, 5, 1).toFixed(2)}`);
  // Away from a shape is the way its distance grows: a step that way adds a step to the distance.
  const isl: Shape & { shape: 'blob' } = { shape: 'blob', x: 100, y: 200, r: 130, ripples: [{ k: 2, amp: 0.1, phase: 1 }, { k: 3, amp: 0.05, phase: 4 }] };
  const all: [string, Shape, number, number][] = [['circle', circle, 18, 3], ['capsule', capsule, 25, 4], ['box', box, 7, 3], ['rounded box', rounded, 12, 7], ['polygon', square, 14, 12], ['polygon, inside', square, 2, 5]];
  const wrong = all.filter(([, s, x, y]) => {
    const away = directionAwayFromShape(s, x, y);
    return !near(Math.hypot(away.x, away.y), 1) || Math.abs(dist(s, x + away.x * 0.5, y + away.y * 0.5) - dist(s, x, y) - 0.5) > 1e-3;
  });
  const out = directionAwayFromShape(isl, isl.x + 300, isl.y);
  check('away from a shape is the way that gets further from it', wrong.length === 0 && near(out.x, 1) && near(out.y, 0), `wrong for: ${wrong.map(([name]) => name).join(', ') || 'none'}; from east of a blob (${out.x}, ${out.y})`);
  const east = { x: isl.x + blobRadius(isl, 0) + 7, y: isl.y };
  check('a blob measures along the line to its middle', near(dist(isl, east.x, east.y), 7) && near(dist(isl, isl.x - 10, isl.y), 10 - blobRadius(isl, Math.PI)), `${dist(isl, east.x, east.y).toFixed(3)} m off its east edge, ${dist(isl, isl.x - 10, isl.y).toFixed(1)} near its middle`);
  // Shapes are added and cut to make one: a round island with a bay let into its south side.
  const bayed: Shape = { shape: 'compound', blend: 0, add: [{ shape: 'circle', x: 0, y: 0, r: 100 }], cut: [{ shape: 'capsule', x0: 0, y0: 60, x1: 0, y1: 300, r: 30 }] };
  const soft: Shape = { ...bayed, blend: 20 };
  check('a shape cut from another leaves water where it was, and the land round it as it was', near(dist(bayed, 0, 60), 30) && near(dist(bayed, 0, 20), -10) && near(dist(bayed, 0, -90), -10) && near(dist(bayed, 60, 60), -Math.min(30, 100 - Math.hypot(60, 60))) && near(dist(bayed, 0, 150), 50), `${dist(bayed, 0, 60)} in the bay, ${dist(bayed, 0, 20)} at its head, ${dist(bayed, 0, -90)} on the far shore, ${dist(bayed, 0, 150)} out past its mouth`);
  check('a blend rounds the corner where shapes meet and leaves the rest alone', dist(soft, 30, 95.4) > 1 && Math.abs(dist(bayed, 30, 95.4)) < 0.1 && near(dist(soft, 0, -90), -10) && near(dist(soft, 0, 60), 30), `at the corner of the mouth ${dist(bayed, 30, 95.4).toFixed(2)} sharp, ${dist(soft, 30, 95.4).toFixed(2)} blended`);
  // The home island is made this way, and big enough for a fleet.
  const { bay, middle, anchorage } = HOME;
  const mouth = firstPointWithin(bay.x, bay.y, Math.PI / 2, -1, 1500);
  const width = [0, Math.PI].map((a) => firstPointWithin(bay.x, bay.y, a, 0)).reduce((w, p) => w + Math.abs(p.x - bay.x), 0);
  check('the home island has a bay, with ships at anchor at its head and open sea beyond its mouth', distanceToNearestShoreline(middle.x, middle.y) < -150 && distanceToNearestShoreline(bay.x, bay.y) > 200 && width > 450 && distanceToNearestShoreline(anchorage.x, anchorage.y) > 60 && Math.hypot(mouth.x - bay.x, mouth.y - bay.y) >= 1499, `the middle is ${(-distanceToNearestShoreline(middle.x, middle.y)).toFixed(0)} m inland; the bay is ${width.toFixed(0)} m wide; the anchorage has ${distanceToNearestShoreline(anchorage.x, anchorage.y).toFixed(0)} m of water round it; due south of the bay there is no land for ${Math.hypot(mouth.x - bay.x, mouth.y - bay.y).toFixed(0)} m`);

}

// What stands on the land stops shot.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  // A rock on the shore north of the anchorage. Its footprint is round.
  const at = { x: Math.round(HOME.anchorage.x), y: Math.round(HOME.anchorage.y) - 120 };
  const r = kindDef('rock').footprint!.across / 2;
  const rock = create(g, 'rock', { pos: { ...at } });
  tick(g, { turn: 0 }, STEP);
  const south = { x: at.x, y: at.y + 10 };
  const north = { x: at.x, y: at.y - 10 };
  const met = firstObstacleBetween(g, south.x, south.y, north.x, north.y);
  const past = firstObstacleBetween(g, south.x + 5, south.y, north.x + 5, north.y);
  const short = firstObstacleBetween(g, south.x, south.y, south.x, at.y + 4);
  check('a line across a rock meets its nearer side, and one beside it or short of it meets nothing', met?.id === rock.id && Math.abs(met.y - (at.y + r)) < 0.02 && past === null && short === null, `met ${met ? (met.y - at.y).toFixed(3) : 'nothing'} m south of its middle; beside it: ${past}; short of it: ${short}`);
  g.events.length = 0;
  fireCannonball(g, g.player, south.x, south.y, 0, -120, 1);
  for (let i = 0; i < 1 / STEP; i++) tick(g, { turn: 0 }, STEP);
  const hits = g.events.flatMap((e) => (e.type === 'impact' ? [e] : []));
  check('a cannonball is stopped by a rock in its way', hits.length === 1 && hits[0].surface === 'structure' && hits[0].on === 'rock' && Math.abs(hits[0].y - (at.y + r)) < 0.05, `${hits.length} impact, on ${hits[0]?.surface} (${hits[0]?.on}), ${(hits[0]?.y - at.y).toFixed(2)} m south of its middle`);
}

// Trees and rocks are put into the world, a chunk at a time, when a player first comes near.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const of = (kind: string) => g.entities.filter((e) => e.kind === kind && !e.removed) as (Entity & { pos: { x: number; y: number } })[];
  const before = of('tree').length + of('rock').length;
  tick(g, { turn: 0 }, STEP);
  const trees = of('tree');
  const rocks = of('rock');
  const again = soloGame();
  tick(again, { turn: 0 }, STEP);
  const same = again.entities.filter((e) => e.kind === 'tree').length === trees.length && again.entities.find((e) => e.kind === 'tree')!.pos!.x === trees[0].pos.x;
  for (let i = 0; i < 20; i++) tick(g, { turn: 0 }, STEP);
  const wet = [...trees, ...rocks].filter((e) => distanceToNearestShoreline(e.pos.x, e.pos.y) > 0).length;
  const reach = Math.max(...trees.map((e) => Math.hypot(e.pos.x - g.player.pos.x, e.pos.y - g.player.pos.y)));
  check('trees and rocks grow on the land near a player, once, and the same each time', before === 0 && trees.length > 50 && rocks.length > 5 && of('tree').length === trees.length && same && wet === 0 && reach < 3 * CHUNK, `${before} before the first step; then ${trees.length} trees and ${rocks.length} rocks, none more after 20 steps; ${wet} in the sea; the furthest ${reach.toFixed(0)} m off`);

  // The nearest of each, since what is far off is told of less often.
  const nearest = (all: typeof trees) => all.reduce((a, b) => (Math.hypot(a.pos.x - g.player.pos.x, a.pos.y - g.player.pos.y) < Math.hypot(b.pos.x - g.player.pos.x, b.pos.y - g.player.pos.y) ? a : b));
  const [tree, rock] = [nearest(trees), nearest(rocks)];
  // A client is told of them once, and hears no more of them until one changes.
  const ledger = new Ledger();
  const told = toldNothing();
  const picture = new Picture();
  const hear = () => { ledger.look(g); const text = ledger.tell(g, g.local, told, 1, 0, []); return { text, snap: picture.add(JSON.parse(text)) }; };
  const first = hear().snap;
  const later = hear();
  const moving = first.entities.filter((e) => e.kind === 'tree' || e.kind === 'rock').length;
  const standing = first.standing.filter((e) => e.kind === 'tree' || e.kind === 'rock').length;
  const seen = decode(first);
  const quiet = later.snap.standing === first.standing && !later.text.includes(`"id":${tree.id},`);
  tree.pos.x += 0.5;
  const moved = hear();
  const retold = moved.text.includes(`"id":${tree.id},`) && !moved.text.includes(`"id":${rock.id},`) && Math.abs(moved.snap.standing.find((e) => e.id === tree.id)!.pos!.x - tree.pos.x) < 0.006; // places are sent to the centimetre
  tree.pos.x -= 0.5;
  check('what stands is kept apart from what moves, and is sent again only when it has changed', moving === 0 && standing === of('tree').length + of('rock').length && standing >= trees.length + rocks.length && quiet && retold && seen.entities.filter((e) => e.kind === 'tree').length === of('tree').length && firstObstacleBetween(seen, tree.pos.x, tree.pos.y, tree.pos.x + 1, tree.pos.y)?.id === tree.id, `${moving} among what moves, ${standing} standing; nothing new, not sent: ${quiet}; one tree moved, only it sent: ${retold}`);
}

// An admin can put their ship anywhere at sea.
{
  const g = soloGame();
  g.maxEnemies = 0; g.ships = [g.player];
  const { pos } = g.player;
  const start = { ...pos };
  const sea = { x: HOME.bay.x + 20, y: HOME.bay.y + 900 };
  const isAt = (p: { x: number; y: number }) => Math.hypot(pos.x - p.x, pos.y - p.y) < 1;
  applyCommand(g, g.local, { c: 'teleport', ...sea });
  const refused = isAt(start);
  g.local.admin = true;
  applyCommand(g, g.local, { c: 'teleport', ...sea });
  tick(g, { turn: 0 }, STEP);
  const went = isAt(sea);
  applyCommand(g, g.local, { c: 'teleport', x: HOME.middle.x + 30, y: HOME.middle.y - 200 });
  tick(g, { turn: 0 }, STEP);
  check('an admin has their ship put where they ask, but not on land, and nobody else does', refused && went && isAt(sea), `not an admin, stayed: ${refused}; at sea: ${went}; not put on land: ${isAt(sea)}`);
}

// Breakage: what a hit does to a ship besides taking from her health.
{
  /** A brig lying east of a player's brig and broadside on to them, and balls fired by hand at a place on her, given in her own frame, at a height. */
  const range = (kind: KindId = 'brig') => {
    const g = soloGame(1, SPAWN);
    g.maxEnemies = 0; g.ships = [g.player];
    const hulk = shipAt(g, g.player.pos.x + 60, g.player.pos.y, kind, 1000);
    const spots = spotsOf(kind);
    const at = (x: number, y: number) => [hulk.pos.x + Math.cos(hulk.heading) * x - Math.sin(hulk.heading) * y, hulk.pos.y + Math.sin(hulk.heading) * x + Math.cos(hulk.heading) * y] as const;
    const hit = (x: number, y: number, z: number, damage = 8, hole = 0.7) => breakAt(g, hulk, ...at(x, y), z, damage, hole);
    return { g, hulk, spots, hit };
  };

  const a = range();
  const before = topSpeed(a.hulk);
  const mast = a.spots.find((s) => s.sort === 'mast')!;
  let hits = 0;
  while (!isBroken(a.hulk, 'mast', 0) && hits < 50) { a.hit(mast.x, -4, 2); hits++; }
  check('hits by the foot of a mast bring it down, and she is slower by its share of her sail', hits === Math.ceil(mast.health / 8) && topSpeed(a.hulk) < before * 0.8 && topSpeed(a.hulk) > before * 0.5 && !isBroken(a.hulk, 'mast', 1), `down after ${hits} hits; top speed ${before.toFixed(1)} → ${topSpeed(a.hulk).toFixed(1)} m/s`);

  const b = range();
  const gun = b.spots.find((s) => s.sort === 'gun')!;
  b.hit(gun.x, gun.y, 3, 100);
  const mount = b.hulk.guns.mounts[gun.n];
  const fought = canFire(b.hulk, b.hulk.pos.x + Math.cos(b.hulk.heading + def(b.hulk, 'guns').mounts[gun.n].face) * 50, b.hulk.pos.y + Math.sin(b.hulk.heading + def(b.hulk, 'guns').mounts[gun.n].face) * 50);
  const others = b.hulk.guns.mounts.filter((m) => m.wrecked).length;
  check('a broken gun is not ready and takes no order, and the guns of her other side are untouched', !!mount.wrecked && !gunReady(mount) && !takesAim(mount) && fought && others <= 2 && b.hulk.guns.mounts.every((m, i) => !m.wrecked || Math.sign(def(b.hulk, 'guns').mounts[i].y) === Math.sign(gun.y)), `${others} of ${b.hulk.guns.mounts.length} guns broken`);

  const c = range();
  const turn = handling(c.hulk).turn;
  c.hit(-def(c.hulk, 'hull').length / 2, 0, 0.5, 100);
  check('with her rudder broken she turns slowly, but turns', isBroken(c.hulk, 'rudder') && handling(c.hulk).turn < turn * 0.5 && handling(c.hulk).turn > 0, `turn ${turn} → ${handling(c.hulk).turn.toFixed(2)}`);

  // One of each shot into the middle of a brig's side, fired from the player's ship.
  const struckBy = (kind: 'cannonball' | 'rocket' | 'torpedo') => {
    const { g, hulk } = range();
    const { x, y } = g.player.pos;
    const whole = hulk.health.hp;
    if (kind === 'torpedo') fireTorpedo(g, g.player, x, y, 25, 0, 16);
    else fireCannonball(g, g.player, x, y, 90, 0, 60 / 90, kind);
    for (let i = 0; i < 4 / STEP && !hulk.breakage.holes.length; i++) stepGame(g, STEP);
    return { lost: whole - hulk.health.hp, broken: hulk.breakage.broken.length, hole: hulk.breakage.holes[0]?.[3] ?? 0 };
  };
  const [ball, rocket, torpedo] = [struckBy('cannonball'), struckBy('rocket'), struckBy('torpedo')];
  const told = (s: typeof ball) => `${s.lost} off her hull, ${s.broken} things broken, a hole of ${s.hole} m`;
  check('a rocket makes the biggest hole and breaks at least as much as a torpedo, for less off her hull', ball.lost > 0 && rocket.lost > ball.lost && rocket.lost < torpedo.lost && rocket.hole > torpedo.hole && torpedo.hole > ball.hole && rocket.broken >= 4 && rocket.broken >= torpedo.broken && ball.broken === 0, `cannonball: ${told(ball)}; rocket: ${told(rocket)}; torpedo: ${told(torpedo)}`);

  // An RPG among her cannons is fired by an order of its own, at an aim of its own.
  const mixed = soloGame(1, SPAWN);
  mixed.maxEnemies = 0; mixed.ships = [mixed.player];
  const ship = mixed.player;
  const rpgAt = def(ship, 'guns').mounts.findIndex((m) => m.face > 0);
  ship.guns.mounts[rpgAt].gun = 'rpg';
  const off = (far: number) => [ship.pos.x - Math.sin(ship.heading) * far, ship.pos.y + Math.cos(ship.heading) * far] as const;
  const waiting = () => ship.guns.mounts.flatMap((m) => (m.fireIn >= 0 ? [m.gun] : [])).join(' ');
  fireAt(mixed, ship, ...off(200));
  const byGuns = waiting();
  applyCommand(mixed, mixed.local, { c: 'fire', x: off(100)[0], y: off(100)[1], type: 'rpg' });
  const byBoth = waiting();
  for (let i = 0; i < 0.5 / STEP; i++) stepGame(mixed, STEP);
  const flying = [...each(mixed, 'cannonball', 'flight', 'motion')].map((e) => ({ kind: e.kind, far: Math.hypot(e.motion.vx, e.motion.vy) * e.flight.life }));
  const [rocketFar] = flying.filter((e) => e.kind === 'rocket').map((e) => e.far);
  const ballsFar = flying.filter((e) => e.kind === 'cannonball').map((e) => e.far);
  check('an RPG keeps its fire when her cannons are ordered to, and fires at its own aim when it is', byGuns === 'cannon cannon cannon' && byBoth.split(' ').sort().join(' ') === 'cannon cannon cannon rpg' && ballsFar.length === 3 && ballsFar.every((far) => far > 180) && rocketFar > 85 && rocketFar < 110 && gunReach(ship) === GUNS.cannon.range && gunReach(ship, 'rpg') === GUNS.rpg.range, `ordered: ${byGuns}, then ${byBoth}; the balls go ${ballsFar.map((far) => far.toFixed(0)).join(', ')} m and the rocket ${rocketFar?.toFixed(0)} m`);

  // Her crew put things right one at a time once she is let alone, but the holes stay until she is made new.
  a.hit(gun.x, gun.y, 3, 100);
  const wrong = a.hulk.breakage.broken.length;
  a.hulk.health.sinceHurt = 0;
  const mended: number[] = [];
  for (let i = 0; i < (REST + MENDS_IN * (wrong + 1)) / STEP; i++) { stepGame(a.g, STEP); if (wrong - a.hulk.breakage.broken.length > mended.length) mended.push(a.g.time); }
  check('left alone, her crew put right what is broken one thing at a time, and the holes stay', wrong >= 2 && mended.length === wrong && Math.abs(mended[1] - mended[0] - MENDS_IN) < 0.1 && a.hulk.breakage.holes.length > 0 && !a.hulk.guns.mounts.some((m) => m.wrecked) && Math.abs(topSpeed(a.hulk) - before) < 1e-9, `${wrong} things broken, put right at ${mended.map((t) => t.toFixed(0)).join(', ')} s; ${a.hulk.breakage.holes.length} holes`);

  // A ball too high for her side goes over her, unless a mast is in the way.
  const aloftAt = (x: number) => {
    const { g, hulk, spots } = range('galleon');
    const z = def(hulk, 'hull').height + 3;
    const met = rigMet(hulk, hulk.pos.x - 10, hulk.pos.y - x, hulk.pos.x + 10, hulk.pos.y - x, z);
    return { met, spots, g };
  };
  const inLine = aloftAt(12).met;
  const between = aloftAt(6).met;
  check('above her side a ball meets a mast, and goes between two', inLine !== null && between === null, `in line with one: ${inLine ? 'met' : 'missed'}; between: ${between ? 'met' : 'missed'}`);

  // Every client is told the same holes, and no more than so many are kept.
  const d = range();
  for (let i = 0; i < 40; i++) d.hit(-10 + i / 2, 4, 1.5, 0.01);
  const seen = seenOf(d.g, d.g.local).entities.find((e) => e.id === d.hulk.id)!;
  const size = JSON.stringify(d.hulk.breakage).length;
  check('every client sees her holes where they are, and only the latest are kept', JSON.stringify(seen.breakage) === JSON.stringify(d.hulk.breakage) && d.hulk.breakage.holes.length < 20 && size < 420, `${d.hulk.breakage.holes.length} holes after 40 hits, ${size} bytes`);
}

{
  // A start at sea: afloat in open water, commanding, with NPC ships close around.
  const g = createWorld(7);
  const before = ships(g).length;
  const p = addPlayer(g, 'Afloat', 'sloop');
  const first = p.ship;
  startAtSea(g, p);
  check('a player who starts at sea is at no helm', p.ship === null, '');
  const npcs = ships(g).filter((s) => s.owner === undefined);
  const close = npcs.filter((s) => Math.hypot(s.pos.x - first.pos.x, s.pos.y - first.pos.y) < 200);
  const nearest = Math.min(...close.map((s) => Math.hypot(s.pos.x - first.pos.x, s.pos.y - first.pos.y)));
  const wet = !onLand(first.pos.x, first.pos.y) && close.every((s) => !onLand(s.pos.x, s.pos.y));
  const mine = fleet(g, p);
  const clear = mine.every((a) => mine.every((b) => a === b || Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) > 40));
  check('they have two brigs of their own with them, on either side', mine.length === 3 && mine[0] === first && mine.filter((s) => s.kind === 'brig').length === 2 && clear && mine.every((s) => !onLand(s.pos.x, s.pos.y)), mine.map((s) => `${s.kind} ${Math.hypot(s.pos.x - first.pos.x, s.pos.y - first.pos.y).toFixed(0)} m off`).join(', '));
  check('a player who starts at sea is in open water, with NPC ships close around', wet && close.length >= 4 && nearest > 60 && ships(g).length === before + 8, `all afloat: ${wet}; ${close.length} NPC ships within 200 m, the nearest ${nearest.toFixed(0)} m off; ${ships(g).length - before} ships added`);
}

/** Run a world for some seconds, and give each gun seen to fire in it, with when: seconds after the first tick. */
function firings(g: ReturnType<typeof soloGame>, seconds: number) {
  const out: (Extract<GameEvent, { type: 'fire' }> & { at: number })[] = [];
  for (let n = 0; n < Math.round(seconds / STEP); n++) {
    const before = g.events.length;
    tick(g, { turn: 0 }, STEP);
    for (const e of g.events.slice(before)) if (e.type === 'fire') out.push({ ...e, at: n * STEP });
  }
  return out;
}

/** Does each of these come this long after the one before, but for the tick or so that a moment is rounded to? */
const even = (times: number[], gap: number) => times.length > 1 && times.every((at, n) => Math.abs(at - n * gap) < STEP * 1.5);

// A battery is four cannons, two over two, that are one gun. A galleon's first to starboard is made one while this is checked, and put back after.
{
  const mounts = KINDS.galleon.guns.mounts as Mount[];
  const i = mounts.findIndex((m) => m.face > 0);
  const mount = mounts[i];
  const asBuilt = { ...mount };
  Object.assign(mount, { type: 'battery', takes: 2, standard: 'battery' });
  const row: GunDef = GUNS.battery;
  try {
    const sound = checkKinds();
    row.decks = 3;
    const uneven = checkKinds();
    row.decks = 2;
    check('a battery is a well formed gun, and one whose cannons do not share out evenly over its decks is found', !sound.length && uneven.length === 1 && uneven[0].startsWith('gun battery: its barrels must share out'), sound.join('; ') || uneven.join('; '));

    const g = soloGame(1, SPAWN, 'galleon');
    const { player: ship, local: me } = g;
    g.ships = [ship];
    me.ship.gold = 5000;
    for (const id of ['cannon', 'rpg', 'battery'] as const) putIn(me.inventory, 'gun', id);
    const refused = [fitBlock(ship, i, 'cannon', me), fitBlock(ship, i, 'rpg', me), fitBlock(ship, i + 2, 'battery', me)];
    check('only a battery goes on a mount for one, and it goes on no other', ship.guns.mounts[i].gun === 'battery' && refused.every((why) => why === 'Wrong sort of mount'), refused.join('; '));

    // Only the battery is left on her, aimed straight out from its mount.
    ship.guns.mounts.forEach((gun, n) => { if (n !== i) gun.gun = null; });
    const out = ship.heading + mount.face;
    const from = muzzle(ship, mount, ship.guns.mounts[i]);
    const aim = { x: from.x + Math.cos(out) * 150, y: from.y + Math.sin(out) * 150 };
    const fired = fireAt(g, ship, aim.x, aim.y);
    const seen = firings(g, RIPPLE + 0.1);
    const balls = [...each(g, 'pos', 'flight', 'cannonball')];
    const loud = seen.filter((e) => !e.quiet).length;
    const times = seen.map((e) => e.at);
    const high = def(ship, 'hull').height;
    // Which port each came from: how far forward of the middle of the battery, and how far down from her upper deck.
    const ports = seen.map((e, n) => `${((e.x - from.x) * Math.cos(ship.heading) + (e.y - from.y) * Math.sin(ship.heading)).toFixed(1)}/${(high - balls[n].flight.arc!.from).toFixed(1)}`);
    const placed = balls.length === 4 && [...ports].sort().join() === ['1.1/0.0', '1.1/1.6', '-1.1/0.0', '-1.1/1.6'].sort().join();
    check('a battery fires its four cannons one after another, each from a port of its own and each seen, and one heard for each two', fired && placed && loud === 2 && even(times, RIPPLE / 4), `at ${times.map((s) => s.toFixed(2)).join(', ')} s; metres forward of the middle, and down: ${ports.join(', ')}; ${loud} heard`);
    check('and then it is one gun to load', row.reload - ship.guns.mounts[i].reload < 0.2 && ship.guns.mounts[i].toGo === undefined && !canFire(ship, aim.x, aim.y), `${ship.guns.mounts[i].reload.toFixed(2)} s to load`);

    wreckGun(ship.guns, i);
    ship.guns.mounts[i].reload = 0;
    check('a battery that is broken fires none of its cannons', !fireAt(g, ship, aim.x, aim.y), '');
    mendGun(ship.guns, i);
    fireAt(g, ship, aim.x, aim.y);
    const some = firings(g, RIPPLE / 2).length;
    wreckGun(ship.guns, i);
    const more = firings(g, 1).length;
    check('and one broken while it is going off fires no more of them', some > 0 && some < 4 && more === 0 && ship.guns.mounts[i].toGo === undefined, `${some} before, ${more} after`);
  } finally {
    row.decks = 2;
    Object.assign(mount, asBuilt);
  }
  check('with the galleon given her cannon back, every kind is well formed', checkKinds().length === 0, checkKinds().join('; ') || 'nothing wrong');
}

// A broadside goes off one gun after another, evenly spaced and in no set order, by the same rule on every ship.
{
  const told: string[] = [];
  let spaced = true;
  let whole = true;
  let mixed = true;
  for (const [kind, shots] of [['sloop', 2], ['brig', 4], ['galleon', 7], ['galleass', 40]] as const) {
    // The order they go in, over many broadsides: how far forward each shot comes from, in the order they are fired.
    const orders = new Set<string>();
    let firstForward = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = soloGame(seed, SPAWN, kind);
      const ship = g.player;
      g.ships = [ship];
      const guns = def(ship, 'guns').mounts.filter((m) => sideOf(m) === 1).length;
      fireAt(g, ship, ship.pos.x - Math.sin(ship.heading) * 100, ship.pos.y + Math.cos(ship.heading) * 100);
      const seen = firings(g, 2.2);
      const along = seen.map((e) => (e.x - ship.pos.x) * Math.cos(ship.heading) + (e.y - ship.pos.y) * Math.sin(ship.heading));
      if (!even(seen.map((e) => e.at), (guns * RIPPLE) / shots)) spaced = false;
      if (seen.length !== shots) whole = false;
      orders.add(along.map((x) => x.toFixed(0)).join());
      if (along[0] > along[along.length - 1]) firstForward++;
    }
    // Neither end is favoured: the first shot is forward of the last about half the time.
    if (orders.size < 2 || firstForward < 8 || firstForward > 32) mixed = false;
    told.push(`${kind}: ${orders.size} orders in 40, the first shot forward of the last in ${firstForward}`);
  }
  check('the guns of a broadside go off one after another, evenly, every one of them once, on every ship', spaced && whole, '');
  check('and in an order drawn afresh each time, that favours neither end of her', mixed, told.join('; '));

  // Ordered to fire to starboard, and then to port before the starboard guns are done.
  const g = soloGame(1, SPAWN, 'galleon');
  const ship = g.player;
  g.ships = [ship];
  const abeam = (side: number) => fireAt(g, ship, ship.pos.x - Math.sin(ship.heading) * 100 * side, ship.pos.y + Math.cos(ship.heading) * 100 * side);
  abeam(1);
  const first = firings(g, 0.5).length;
  abeam(-1);
  const seen = firings(g, 3);
  // How squarely each shot goes out to starboard: 1 straight out, -1 straight out to port.
  const out = seen.map((e) => Math.sin(e.dir - ship.heading));
  const each7 = out.filter((d) => d > 0.9).length + first === 7 && out.filter((d) => d < -0.9).length === 7;
  check('a side still going off finishes at its own aim when the other is ordered to fire', first > 0 && first < 7 && each7, `${first} to starboard before the second order, then ${out.filter((d) => d > 0.9).length} to starboard and ${out.filter((d) => d < -0.9).length} to port`);
}

// The galleass: the longest ship there is, with ten batteries a side.
{
  const { hull, guns } = KINDS.galleass;
  const g = soloGame(1, SPAWN, 'galleass');
  const { player: ship } = g;
  g.ships = [ship];
  const muzzles = guns.mounts.map((m, i) => muzzleOn(m as Mount, ship.guns.mounts[i]));
  const longest = Object.values(KINDS).every((k) => !('hull' in k) || k.hull.length <= hull.length);
  const sides = muzzles.slice(0, 20);
  check('the galleass is the longest ship, with ten batteries a side whose muzzles are at her side, and one at her bow', longest && guns.mounts.length === 21 && guns.mounts[20].type === 'bow' && sides.every((m) => Math.abs(m.y) > 6 && Math.abs(m.y) <= hull.beam / 2), `${hull.length} m; ${guns.mounts.length} mounts; muzzles ${Math.min(...sides.map((m) => Math.abs(m.y))).toFixed(1)} to ${Math.max(...sides.map((m) => Math.abs(m.y))).toFixed(1)} m out`);
  const gaps = hull.circles.slice(1).filter(([x, , r], i) => hull.circles[i][0] - x > hull.circles[i][2] + r - 1);
  check('nothing passes between the circles of her hull', !gaps.length, `${gaps.length} gaps`);
  const hulk = shipAt(g, ship.pos.x + Math.cos(ship.heading + Math.PI / 2) * 100, ship.pos.y + Math.sin(ship.heading + Math.PI / 2) * 100, 'galleon', 99);
  hulk.heading = ship.heading;
  fireAt(g, ship, hulk.pos.x, hulk.pos.y);
  const fires = firings(g, 3);
  check('her forty shot go off evenly over two seconds', even(fires.map((e) => e.at), RIPPLE / 4), `the last ${fires[fires.length - 1].at.toFixed(2)} s after the first`);
  check('her broadside is forty shot, hits what is abeam of her and never herself', fires.length === 40 && hulk.health.hp < KINDS.galleon.health.max && ship.health.hp === KINDS.galleass.health.max, `${fires.length} shot; the galleon has ${hulk.health.hp} of ${KINDS.galleon.health.max} left`);

  // Her bow battery, on a fresh ship with nothing ahead of her: five shot in a curve, from high up.
  const b = soloGame(1, SPAWN, 'galleass');
  b.ships = [b.player];
  const bow = b.player;
  const [fx, fy] = [Math.cos(bow.heading), Math.sin(bow.heading)];
  fireAt(b, bow, bow.pos.x + fx * 180, bow.pos.y + fy * 180);
  const seen = firings(b, RIPPLE + 0.1);
  const from = [...each(b, 'pos', 'flight', 'cannonball')].map((e) => e.flight.arc!.from);
  const balls = seen.map((e, n) => ({ along: (e.x - bow.pos.x) * fx + (e.y - bow.pos.y) * fy, aside: -(e.x - bow.pos.x) * fy + (e.y - bow.pos.y) * fx, from: from[n] }));
  balls.sort((one, other) => one.aside - other.aside);
  const curved = balls.length === 5 && [-5.2, -2.6, 0, 2.6, 5.2].every((want, n) => Math.abs(balls[n].aside - want) < 0.2) && balls[2].along - balls[0].along > 2 && balls[2].along - balls[4].along > 2;
  check('ordered to fire ahead, only her bow battery does: five shot from round her bow, higher than her side', curved && balls.every((s) => Math.abs(s.from - 6.8) < 1e-9) && seen.length === 5 && seen.every((e) => e.z === 6.8) && bow.guns.mounts.every((m, n) => (n === 20) === m.reload > 0), balls.map((s) => `${s.along.toFixed(1)} m ahead, ${s.aside.toFixed(1)} aside`).join('; '));
  const me = b.local;
  for (const id of ['battery', 'bow-battery'] as const) putIn(me.inventory, 'gun', id);
  const swaps = [fitBlock(bow, 20, 'battery', me), fitBlock(bow, 0, 'bow-battery', me)];
  check('a side battery does not go at her bow, nor a bow battery in her side', swaps.every((why) => why === 'Wrong sort of mount'), swaps.join('; '));
}

process.exit(failures ? 1 : 0);
