import { countOf } from '../inventory.ts';
import type { Game, Player } from '../game.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { clamp, wrapAngle } from '../math.ts';
import { GUNS } from '../kinds/guns.ts';
import type { GunDef, GunId, GunSize } from '../kinds/guns.ts';
import { replaced } from './breakage.ts';
import { fireCannonball } from './cannonball.ts';
import { fireTorpedo } from './torpedo.ts';
import { ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Guns: a ship's guns. Each stands on a mount, a place on her that it turns about, faces a way
// and can swing a little either side of it, and loads on its own. Its muzzle is its own length
// out from the mount, the way the gun points now: it stays swung the way it last fired. A cannon
// or a tube is pointed as it fires, at once. A turret takes time to swing round: it follows
// the point its ship's intent gives, and an order to fire waits until it points at the aim. A mount may be empty: there is room for a gun there and none stands on
// it, and it is passed over by everything that loads, fires or measures her guns. What a gun is (how long it takes to load, how far it
// throws, what it fires) is its row in `kinds/guns.ts`. A ship is ordered to fire at a point:
// every gun that can bear on it and is loaded goes off, one after another in no set order.

/** The sorts of mount there are, and so the sorts of gun: a `gun` is a cannon on its carriage, a `turret` is a gun in a gunhouse that turns on the deck of a steel ship, a `tube` launches a torpedo, and a `battery` is several cannons below deck, each at a port of its own in her side, that are one gun to load, aim and fire. A `bow` is a battery that looks ahead, its ports in a curve round her bow. A gun goes only on a mount of its own sort. */
export type MountType = 'gun' | 'turret' | 'tube' | 'battery' | 'bow';

/** Is this a sort of battery, whose cannons are at ports in her side? */
export const isBattery = (type: MountType) => type === 'battery' || type === 'bow';

/** The lots her guns are fired in, each by its own order: `gun` is her cannons, her turrets and her batteries, `tube` her torpedo tubes, and `rpg` her RPGs. */
export type Lot = 'gun' | 'tube' | 'rpg';

/** A place on a ship where a gun may stand, and which she carries there as standard. */
export interface Mount {
  /** The place the gun turns about, in metres forward of midships and to starboard of her middle line. The muzzle is out from here by the length of the gun: see `muzzleOn`. */
  x: number;
  y: number;
  /** The way it fires when it is not swung, in radians clockwise from her bow: negative to port, positive to starboard. */
  face: number;
  /** How far it can swing either side of that, in radians. */
  arc: number;
  /** Which sort of gun goes here. One of another sort does not, whatever its size. */
  type: MountType;
  /** The biggest gun there is room for here. A smaller one goes here too. */
  takes: GunSize;
  /** How high above the water its gun is, in metres, where that is not about the height of her side. */
  high?: number;
  /** The gun she carries here as standard, or left out for a mount that is empty when she is new. Which gun stands here now is the ship's own: see `Gun`. */
  standard?: GunId;
}

export interface GunsDef {
  /** Every place she can carry a gun. */
  mounts: Mount[];
}

/** The state of one mount: the gun on it, if there is one, and how ready that is. */
export interface Gun {
  /** Which gun stands on this mount now, or null for an empty mount. It starts as the one her kind names for the mount, and may be changed for another. */
  gun: GunId | null;
  /** Seconds until it is loaded again (0 = ready). */
  reload: number;
  /** Seconds until it fires, if it has been ordered to; -1 if it has not. */
  fireIn: number;
  /** Where in the world it is to fire, or last did. Each gun has its own, so that an order to one side leaves the guns of the other, still going off, to finish what they were at. Left out for one that has never been ordered to. */
  aim?: { x: number; y: number };
  /** The cannons of a battery that have still to go off, the next one first: which it is, counting from 0, and how many seconds after the one before it. Left out when none has. Only the server knows of it. */
  toGo?: { cannon: number; after: number }[];
  /** How far it is swung from the way its mount faces, in radians: negative toward her port hand of that, positive toward her starboard, and never more than the mount's arc. A cannon or a tube is swung as it fires; a turret swings at its own rate, after the point it follows or to the aim it is ordered to fire at. Either stays where it was last pointed. 0 for a gun that has not fired since it was put there. */
  train: number;
  /** Broken by a hit: it neither fires nor turns until her crew have put it right or another stands in its place. */
  wrecked?: true;
}

/** A ship's guns. */
export interface Guns {
  /** One for each of the mounts in her kind, in the same order. */
  mounts: Gun[];
}

export type Side = 0 | 1; // 0 = port, 1 = starboard

/** Seconds from one gun to the next, as a side goes off: the same on every ship. A battery adds this much to the whole and not this much for each cannon, so that a ship of batteries is not firing for ever. */
export const RIPPLE = 0.2;

// Her lots are fired apart, so every question below is asked of one lot at a time: her guns, unless it is told another. A torpedo is far slower than shot and runs far further, and an RPG throws far less far, so reckoning them together would spoil the aim of all.

/** Which lot the gun on a mount is fired with: the one its row names, or else her tubes for a tube and her guns for anything else. Null for an empty mount. Everything that fires or measures one lot goes by this. */
export function lotOf(g: Gun): Lot | null {
  if (g.gun === null) return null;
  const gun: GunDef = GUNS[g.gun];
  return gun.lot ?? (gun.type === 'tube' ? 'tube' : 'gun');
}

/** The rows of the guns of one lot that stand now on her mounts and are not broken, bow to stern as her kind lists them. An empty mount adds nothing. */
function fitted(ship: Ship, lot: Lot): GunDef[] {
  return ship.guns.mounts.flatMap((g) => (g.gun === null || g.wrecked || lotOf(g) !== lot ? [] : [GUNS[g.gun]]));
}

/** Does she have a gun of this lot that is not broken? */
export function hasFitted(ship: Ship, lot: Lot): boolean {
  return fitted(ship, lot).length > 0;
}

/** How far off she can hit with every gun she has of one sort: the reach of the one that throws least far. Nearer than this, none of her shot falls short. 0 for a ship with no gun on any mount of that sort. */
export function gunReach(ship: Ship, lot: Lot = 'gun'): number {
  const guns = fitted(ship, lot);
  return guns.length ? Math.min(...guns.map((gun) => gun.range)) : 0;
}

/** The speed to reckon her shot at when aiming ahead of a ship that is moving: that of her slowest gun of one sort, whose shot is longest on the way. 0 for a ship with no gun on any mount of that sort. */
export function shotSpeed(ship: Ship, lot: Lot = 'gun'): number {
  const guns = fitted(ship, lot);
  return guns.length ? Math.min(...guns.map((gun) => gun.speed)) : 0;
}

/** Guns for a ship new to the world: the gun her kind names on each mount, loaded and pointing the way its mount faces, and no gun where it names none. */
export function loaded(d: GunsDef): Guns {
  return { mounts: d.mounts.map((m) => ({ gun: m.standard ?? null, reload: 0, fireIn: -1, train: 0 })) };
}

/**
 * Put back the guns a ship had when she was saved: `saved` is the id of the gun on each mount, in
 * the order of her kind's mounts, with null for a mount that was empty. A mount is left as her
 * kind has it where the save says nothing of it, names a gun that no longer exists, or names
 * one that is not the sort the mount takes or that there is no longer room for.
 */
export function restoreGuns(guns: Guns, d: GunsDef, saved: unknown): void {
  if (!Array.isArray(saved)) return;
  d.mounts.forEach((m, i) => {
    const id: unknown = saved[i];
    if (id === null) guns.mounts[i].gun = null;
    if (typeof id !== 'string' || !Object.hasOwn(GUNS, id)) return;
    const gun: GunDef = GUNS[id as GunId];
    if (gun.type === m.type && gun.size <= m.takes) guns.mounts[i].gun = id as GunId;
  });
}

/** Everything loaded, nothing about to fire, and every gun pointing the way its mount faces, at once: for a ship made new again. */
export function makeReady(guns: Guns): void {
  for (const g of guns.mounts) {
    g.reload = 0;
    g.fireIn = -1;
    g.train = 0;
    delete g.toGo;
  }
}

/** Why a player cannot have a gun stood on one of her mounts, or '' if they can. `by` is the player. Her guns may be changed wherever she is, and the gun comes out of the player's inventory. */
export function fitBlock(ship: Ship, i: number, gun: GunId, by: Player): string {
  if (ship.owner !== by.id) return 'Not your ship';
  if (ship.hull.sinking > 0) return 'She is sinking';
  const m = def(ship, 'guns').mounts[i];
  if (!m) return 'She has no such mount';
  if (ship.guns.mounts[i].gun === gun && !ship.guns.mounts[i].wrecked) return 'That gun is there already';
  // Asked of the row as a `GunDef`, so that its sort is compared as any sort of mount there is.
  const row: GunDef = GUNS[gun];
  if (row.type !== m.type) return 'Wrong sort of mount';
  if (row.size > m.takes) return 'Too big for this mount';
  if (!countOf(by.inventory, 'gun', gun)) return 'You have none to fit';
  return '';
}

/**
 * Stand a gun on one of her mounts, in place of the one there if there is one. It starts unloaded and pointing
 * the way the mount faces, and any order the old gun had to fire is dropped. Besides `loaded` and `restoreGuns`, this is the only place that says
 * which gun a mount holds. The `fit` command calls it, once `fitBlock` has nothing against it.
 */
export function fit(ship: Ship, i: number, gun: GunId): void {
  const g = ship.guns.mounts[i];
  g.gun = gun;
  g.fireIn = -1;
  g.reload = GUNS[gun].reload;
  g.train = 0;
  delete g.toGo;
  replaced(ship, i);
}

/** The gun on a mount is broken: it will not fire, and any order it had to is dropped, with whatever of a battery had still to go off. */
export function wreckGun(guns: Guns, i: number): void {
  guns.mounts[i].wrecked = true;
  guns.mounts[i].fireIn = -1;
  delete guns.mounts[i].toGo;
}

/** The gun on a mount is put right. */
export function mendGun(guns: Guns, i: number): void {
  delete guns.mounts[i].wrecked;
}

/** A mount that faces within this of dead ahead or dead astern is on her middle line and on neither side. It is the sine of the angle, so about half a degree. */
const FORE_AND_AFT = 0.01;

/** Which side a mount is on: port if it faces to port of her middle line, however little, and starboard if to starboard. Nothing for one that faces fore or aft. */
export function sideOf(m: Mount): Side | null {
  // How far to starboard it faces: 1 straight out to starboard, -1 straight out to port, and 0 both dead ahead and dead astern.
  const across = Math.sin(m.face);
  return Math.abs(across) < FORE_AND_AFT ? null : across < 0 ? 0 : 1;
}

/**
 * A group of her mounts that load and are shown together: the guns on her port side, those on
 * her starboard side, those on her middle line that face fore or aft, and her torpedo tubes
 * wherever they stand. A turret is with the guns: it is of the side it faces, or of the centre.
 * Every mount is in exactly one.
 */
export type Bank = 'port' | 'starboard' | 'centre' | 'tubes';

/** Which bank a mount is in. */
export function bankOf(m: Mount): Bank {
  if (m.type === 'tube') return 'tubes';
  const side = sideOf(m);
  return side === null ? 'centre' : side === 0 ? 'port' : 'starboard';
}

/** The indexes of a ship's mounts that are in a bank, bow first. */
function inBank(ship: Ship, bank: Bank): number[] {
  const { mounts } = def(ship, 'guns');
  return mounts.flatMap((m, i) => (bankOf(m) === bank ? [i] : [])).sort((a, b) => mounts[b].x - mounts[a].x);
}

/** Does she have any mount in this bank, with a gun on it or without? */
export function hasBank(ship: Ship, bank: Bank): boolean {
  return inBank(ship, bank).length > 0;
}

/** How far a gun is loaded, 0 to 1. One that is about to go off counts as fired, but a turret still swinging to its aim is loaded all the while. 0 for a broken gun, or for none. */
function gunLoaded(g: Gun): number {
  if (g.gun === null || g.wrecked || (g.fireIn >= 0 && !swings(g))) return 0;
  return 1 - g.reload / GUNS[g.gun].reload;
}

/**
 * Her guns on the side a point in the world is on, and those on her middle line, bow first: whether
 * each could hit the point, loaded or not, and how far it is loaded, 0 to 1. To hit it a gun must
 * bear on it and throw that far, and not be broken. For showing the player what a shot there would be worth.
 */
export function gunsToward(ship: Ship, x: number, y: number, lot: Lot = 'gun'): { reaches: boolean; loaded: number }[] {
  const { mounts } = def(ship, 'guns');
  const side: Side = Math.sin(Math.atan2(y - ship.pos.y, x - ship.pos.x) - ship.heading) < 0 ? 0 : 1;
  return mounts
    .map((m, i) => ({ m, g: ship.guns.mounts[i] }))
    .filter(({ m, g }) => lotOf(g) === lot && (sideOf(m) ?? side) === side)
    .sort((a, b) => b.m.x - a.m.x)
    .map(({ m, g }) => {
      const from = muzzle(ship, m, g);
      const near = g.gun !== null && Math.hypot(x - from.x, y - from.y) <= GUNS[g.gun].range;
      return { reaches: near && !g.wrecked && bears(ship, m, x, y), loaded: gunLoaded(g) };
    });
}

/** How ready a bank is to fire, 0 to 1: the average of its guns, each as far loaded as it is. 0 for a bank with no gun in it. */
export function bankLoaded(ship: Ship, bank: Bank): number {
  let total = 0;
  let guns = 0;
  for (const i of inBank(ship, bank)) {
    const g = ship.guns.mounts[i];
    if (g.gun === null) continue;
    total += gunLoaded(g);
    guns++;
  }
  return guns ? total / guns : 0;
}

/** Where in the world a point on a ship is, given in her own frame: metres forward of midships and to starboard. */
function inWorld(ship: Ship, x: number, y: number): { x: number; y: number } {
  const fx = Math.cos(ship.heading);
  const fy = Math.sin(ship.heading);
  return { x: ship.pos.x + fx * x - fy * y, y: ship.pos.y + fy * x + fx * y };
}

/** Where in the world a mount is: the place its gun turns about. */
export function pivot(ship: Ship, m: Mount): { x: number; y: number } {
  return inWorld(ship, m.x, m.y);
}

/** Where on the ship the muzzle of the gun on a mount is, in her own frame: out from the mount, the way the gun points now, by the length of the gun. That is the way the mount faces, swung by as much as the gun is trained. For drawing on her. An empty mount has no muzzle, and gives the mount's own place. */
export function muzzleOn(m: Mount, g: Gun): { x: number; y: number } {
  const length = g.gun === null ? 0 : GUNS[g.gun].length;
  const points = m.face + g.train;
  return { x: m.x + Math.cos(points) * length, y: m.y + Math.sin(points) * length };
}

/** Where in the world the muzzle of the gun on a mount is, as the gun is trained now. Shot leaves from here. */
export function muzzle(ship: Ship, m: Mount, g: Gun): { x: number; y: number } {
  const at = muzzleOn(m, g);
  return inWorld(ship, at.x, at.y);
}

/** Could a gun on this mount be swung to bear on a point in the world? The angle is taken from the mount, which is what it swings about. It does not ask whether a gun stands there: see `gunReady`. */
export function bears(ship: Ship, m: Mount, x: number, y: number): boolean {
  const at = pivot(ship, m);
  return Math.abs(wrapAngle(Math.atan2(y - at.y, x - at.x) - (ship.heading + m.face))) <= m.arc;
}

/** Is there a gun on this mount, loaded and not already ordered to fire? */
export function gunReady(g: Gun): boolean {
  return g.gun !== null && !g.wrecked && g.reload <= 0 && g.fireIn < 0;
}

/** Is there a gun on this mount that takes time to swing to its aim? */
function swings(g: Gun): boolean {
  return g.gun !== null && (GUNS[g.gun] as GunDef).swing !== undefined;
}

/** Has she any gun that takes time to swing, and so is worth pointing before it fires? */
export function hasTurret(ship: Ship): boolean {
  return ship.guns.mounts.some(swings);
}

/** Would the gun on this mount take an order to fire now? One that is ready would, and so would one still swinging to an aim, which turns to the new one instead. */
export function takesOrder(g: Gun): boolean {
  return gunReady(g) || (g.fireIn >= 0 && swings(g));
}

/** Can any gun of hers that is loaded bear on this point? Asked of her guns, or of another lot if `lot` says so. For showing the player whether a shot would go. */
export function canFire(ship: Ship, x: number, y: number, lot: Lot = 'gun'): boolean {
  const { mounts } = def(ship, 'guns');
  return ship.hull.sinking === 0 && mounts.some((m, i) => lotOf(ship.guns.mounts[i]) === lot && takesOrder(ship.guns.mounts[i]) && bears(ship, m, x, y));
}

/**
 * Order her to fire at a point: every gun that is loaded and can bear on it goes off in turn, evenly
 * spaced and in an order drawn afresh each time. Each cannon of a battery has a turn of its own among all the rest.
 * Only one lot is fired: her guns, or another if `lot` says so, and the rest are left as they are. Returns false if there was none to fire.
 *
 * A new order moves the aim of what is still to go off as well, where it can bear on the new
 * point: a turret still swinging turns to it, and keeps its place in the firing. What cannot
 * bear on it, as the guns of her other side cannot, goes on firing where it was told to.
 */
export function orderFire(game: Game, ship: Ship, x: number, y: number, lot: Lot = 'gun'): boolean {
  if (ship.hull.sinking > 0) return false;
  const { mounts } = def(ship, 'guns');
  const ready = mounts.flatMap((m, i) => (lotOf(ship.guns.mounts[i]) === lot && takesOrder(ship.guns.mounts[i]) && bears(ship, m, x, y) ? [i] : []));
  if (!ready.length) return false;
  // One turn for each gun, and for each cannon of a battery. A turret still swinging has had its turn given it.
  const fresh = ready.map((i) => ship.guns.mounts[i]).filter((g) => g.fireIn < 0);
  const turns = fresh.flatMap((g) => {
    const gun: GunDef = GUNS[g.gun!];
    return Array.from({ length: isBattery(gun.type) ? (gun.barrels ?? 1) : 1 }, (_, cannon) => ({ g, cannon, battery: isBattery(gun.type) }));
  });
  shuffle(turns, game.rng);
  const gap = (fresh.length * RIPPLE) / turns.length;
  const last = new Map<Gun, number>();
  turns.forEach(({ g, cannon, battery }, n) => {
    if (!last.has(g)) g.fireIn = n * gap;
    if (battery) (g.toGo ??= []).push({ cannon, after: (n - (last.get(g) ?? n)) * gap });
    last.set(g, n);
  });
  mounts.forEach((m, i) => {
    const g = ship.guns.mounts[i];
    if (lotOf(g) === lot && g.fireIn >= 0 && bears(ship, m, x, y)) g.aim = { x, y };
  });
  return true;
}

/** Put a list in an order drawn at random, every order as likely as any other. */
function shuffle<T>(list: T[], rng: () => number): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

/** How far round from the way its mount faces a gun must be swung to point at a place in the world, as far as its arc lets it. The angle is taken from the mount, as `bears` takes it. */
function swingTo(ship: Ship, m: Mount, at: { x: number; y: number }): number {
  const about = pivot(ship, m);
  return clamp(wrapAngle(Math.atan2(at.y - about.y, at.x - about.x) - (ship.heading + m.face)), -m.arc, m.arc);
}

/** Swing a gun toward being trained at `want`, by no more than `most`. */
function train(g: Gun, want: number, most: number): void {
  g.train += clamp(want - g.train, -most, most);
}

/**
 * Every ship's guns: one that is loading loads, and one that has been ordered to fire fires when
 * its time comes, a battery one cannon after another. It starts to load when the last has gone. A turret swings toward the aim meanwhile, and does not fire until it points
 * there; if the ship turns so that it no longer bears, its order is dropped and it stays loaded.
 * With no order, loaded or not, it follows the point its ship's intent gives, as far round as its arc lets it.
 * An empty mount is passed over.
 */
export function stepGuns(game: Game, dt: number): void {
  for (const s of ships(game)) {
    const { mounts } = def(s, 'guns');
    for (let i = 0; i < mounts.length; i++) {
      const g = s.guns.mounts[i];
      if (g.gun === null || g.wrecked) continue;
      if (g.reload > 0) g.reload = Math.max(0, g.reload - dt);
      const gun: GunDef = GUNS[g.gun];
      if (g.fireIn < 0) {
        if (gun.swing !== undefined && s.intent?.aimAt && s.hull.sinking === 0) train(g, swingTo(s, mounts[i], s.intent.aimAt), gun.swing * dt);
        continue;
      }
      const aim = g.aim!;
      // Held at 0 when its time has come, since a turret may have further to swing.
      const due = g.fireIn - dt;
      g.fireIn = Math.max(0, due);
      if (gun.swing !== undefined) {
        if (!bears(s, mounts[i], aim.x, aim.y)) {
          g.fireIn = -1;
          continue;
        }
        const want = swingTo(s, mounts[i], aim);
        train(g, want, gun.swing * dt);
        if (Math.abs(want - g.train) > ON_AIM) continue;
      }
      if (g.fireIn > 0) continue;
      if (g.toGo) {
        const [now, ...rest] = g.toGo;
        fireGun(game, s, mounts[i], g, gun, aim, now.cannon, 1);
        if (rest.length) {
          g.toGo = rest;
          // Counted from when this one was due and not from this tick, or each would be a little later than the last.
          g.fireIn = due + rest[0].after;
          continue;
        }
        delete g.toGo;
      } else fireGun(game, s, mounts[i], g, gun, aim, 0, gun.barrels ?? 1);
      g.fireIn = -1;
      g.reload = gun.reload;
    }
  }
}

/** A turret this near to pointing at its aim is on it, in radians. */
const ON_AIM = 1e-6;

/** How far apart the barrels of a gun with more than one are where its row does not say, in metres from the middle of one to the middle of the next. */
const BARREL_GAP = 0.6;
/** How far below one deck of a battery the next is, in metres. */
export const DECK_GAP = 1.6;
/** How far back from the foremost a barrel is that is so far to the side: nothing in a straight row. */
export const barrelBack = (gun: GunDef, aside: number) => (gun.round ? gun.round - Math.sqrt(gun.round ** 2 - aside ** 2) : 0);

/**
 * A gun goes off toward an aim: `gun` is the row of the one on the mount. First it
 * is swung about its mount to point at the aim, as far as its arc lets it, and it stays swung
 * that way afterwards. The angle is taken from the mount, as `bears` takes it, so the barrel
 * lies on the line from the mount to the aim and a shot along it goes through the aim. Shot
 * leaves from the muzzle as swung, at the speed of the gun whatever way the ship is going, and
 * flies as far as the aim is, or as far as the gun throws if that is less.
 *
 * A gun with more than one barrel fires them all at once: the shots leave side by side, across
 * the way the gun points and evenly either side of the muzzle, and each strays, flies as fast
 * and flies as far on its own. The one event says the gun has fired, however many barrels it
 * has, so that it is seen and heard as one gun: it is at the muzzle, the way the first shot went.
 *
 * A battery is several cannons, and they go off one after another: `first` is the one to begin
 * with and `count` how many go now. They are counted from the end nearer her bow, the upper deck before the one below.
 * Each is seen and heard: there is an event for every barrel, at its own port. Those on a lower deck fire from lower down,
 * and are `quiet`: they are seen, and the one above is heard for both, or a broadside would be more sounds than can be played.
 *
 * A gun whose shot is a torpedo launches it the same way, from the same place. A torpedo is not
 * aimed to come down anywhere: it runs the whole range of its tube, at a steady speed.
 */
function fireGun(game: Game, ship: Ship, m: Mount, g: Gun, gun: GunDef, aim: { x: number; y: number }, first: number, count: number): void {
  // The ship may have turned since the order was given: the gun swings only as far as it can.
  g.train = swingTo(ship, m, aim);
  const points = ship.heading + m.face + g.train;
  // The muzzle is where the swing has just put it, and the shot has from there to the aim to fly.
  const at = muzzle(ship, m, g);
  const dx = aim.x - at.x;
  const dy = aim.y - at.y;
  const barrels = gun.barrels ?? 1;
  // How many of them are abreast, on each deck.
  const decks = gun.decks ?? 1;
  const abreast = barrels / decks;
  // What it fires says how it is launched: a torpedo into the water, anything else through the air as a cannonball.
  const shot = gun.shot as KindId;
  const torpedo = kindDef(shot).torpedo !== undefined;
  // Which way along the row is toward her stern: the right hand of a gun that faces to starboard, and the left of one that faces to port.
  const aft = sideOf(m) === 0 ? -1 : 1;
  for (let b = first; b < first + count; b++) {
    // How far to the side of the muzzle this barrel is: nothing for a gun with one.
    const aside = aft * (Math.floor(b / decks) - (abreast - 1) / 2) * (gun.gap ?? BARREL_GAP);
    const deck = b % decks;
    const down = deck * DECK_GAP - (m.high === undefined ? 0 : m.high - def(ship, 'hull').height);
    // And how far behind it, for one of a row that curves.
    const back = barrelBack(gun, aside);
    const x = at.x - Math.sin(points) * aside - Math.cos(points) * back;
    const y = at.y + Math.cos(points) * aside - Math.sin(points) * back;
    const dir = points + (game.rng() * 2 - 1) * gun.spread;
    if (torpedo) {
      // A torpedo strays only in the way it sets off. It runs at the speed of its tube, and as far as the tube sends it, wherever the aim is.
      fireTorpedo(game, ship, x, y, Math.cos(dir) * gun.speed, Math.sin(dir) * gun.speed, gun.range / gun.speed, shot, gun.power);
    } else {
      const speed = gun.speed * (1 + (game.rng() - 0.5) * 0.04);
      const flight = (Math.min(Math.max(Math.hypot(dx, dy), 1), gun.range) / speed) * (1 + (game.rng() - 0.5) * 0.04);
      fireCannonball(game, ship, x, y, Math.cos(dir) * speed, Math.sin(dir) * speed, flight, shot, gun.power, down);
    }
    const high = m.high === undefined ? {} : { z: m.high };
    if (isBattery(gun.type)) game.events.push({ type: 'fire', x, y, dir, shot, ...high, ...(deck ? { quiet: true } : {}) });
    else if (b === 0) game.events.push({ type: 'fire', x: at.x, y: at.y, dir, shot });
  }
}
