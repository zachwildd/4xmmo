import * as THREE from 'three';
import { isBattery } from '../sim/components/guns.ts';
import type { Ship } from '../sim/components/hull.ts';
import { SINK_TIME } from '../sim/components/hull.ts';
import { def } from '../sim/kinds.ts';
import type { GunId } from '../sim/kinds/guns.ts';
import type { ShipStyle } from '../flags.ts';
import { colour } from './batches.ts';
import { matrix, near } from './brush.ts';
import type { Brush } from './brush.ts';
import { dress } from './dress.ts';
import { sideColour } from './nameplates.ts';
import { Faces, join, meshesIn } from './parts.ts';
import { shipMaterialsReady } from './shipMaterial.ts';
import { spotsOf } from '../sim/components/breakage.ts';
import type { Breakage } from '../sim/components/breakage.ts';
import { buildGun, buildShip, gunHeight } from './ships.ts';
import type { Sail, ShipId } from './ships.ts';

// A ship as she is drawn: her hull and all that stands on it as one shape, and over that the
// things that move: her guns, her sails and her flag. Each of those is one shape for every ship
// that has one, so a fleet is drawn in a few goes.

interface Model {
  body: THREE.BufferGeometry;
  /** Her sails, each on its mast: where the foot of the mast is, and which mast of hers it is. */
  sails: (Sail & { mast: [x: number, high: number]; on: string; lateen?: Lateen })[];
}

/** A sail that is not square, and so has a shape of its own. It hangs in that shape as CLOTH does, but full size, and `pose` puts it on its slanting yard. */
interface Lateen {
  shape: THREE.BufferGeometry;
  pose: THREE.Matrix4;
}

const models = new Map<string, Model>();
const guns = new Map<string, THREE.BufferGeometry>();

/** The style ships can be drawn in now: the realistic one has to wait for its pictures, and until they come ships are drawn in the other. */
export const styleNow = (wanted: ShipStyle): ShipStyle => (wanted === 'realistic' && shipMaterialsReady() ? 'realistic' : 'low-poly');
/** Pieces put together into one shape, in a style. */
const shaped = (style: ShipStyle, pieces: THREE.Mesh[], within: THREE.Object3D) => (style === 'realistic' ? dress : join)(pieces, within);

/** The shapes of a kind of ship, made when the first of her is seen. */
function model(id: ShipId, style: ShipStyle): Model {
  let m = models.get(`${style} ${id}`);
  if (m) return m;
  const g = buildShip(id);
  m = {
    body: shaped(style, solidParts(g), g),
    sails: meshesIn(g).filter(isSail).map((c) => ({ ...hung(c, style), mast: [c.parent!.position.x, c.parent!.position.y], on: c.parent!.userData.spot as string })),
  };
  models.set(`${style} ${id}`, m);
  return m;
}

const isSail = (o: THREE.Object3D) => !!(o.userData.sail || o.userData.lateen);
/** What there is to know of a sail as she is built. A lateen has the height of its mast as its own, which is where a flag goes. */
function hung(c: THREE.Mesh, style: ShipStyle): Sail & { lateen?: Lateen } {
  if (c.userData.sail) return c.userData.sail as Sail;
  c.updateMatrix();
  return { x: 0, foot: 0, high: (c.userData.lateen as { top: number }).top, wide: 0, colour: '#ffffff', lateen: { shape: shaped(style, [c], c), pose: c.matrix.clone() } };
}

/** What of her is drawn as one: all but her sails and guns, and whatever of her has gone. */
const solidParts = (g: THREE.Object3D, gone: ReadonlySet<string> = new Set()) => meshesIn(g, (o) => isSail(o) || o.userData.mount || gone.has(o.userData.spot as string));

/** The names of her broken spots, as the parts of her model are named. */
const brokenSpots = (id: ShipId, b: Breakage) => new Set(b.broken.map((i) => spotsOf(id)[i]).map((s) => s.sort + s.n));

const SCORCH = new THREE.Color('#1c1512');
/** The body of a ship as she is now: without what has been broken off her, and with holes knocked through her side to the dark inside. */
function damaged(id: ShipId, b: Breakage, style: ShipStyle): THREE.BufferGeometry {
  const g = buildShip(id);
  const skins = meshesIn(g).filter((m) => m.userData.hull);
  // The rules know her side only roughly: each hole is moved to the panel of her side nearest to it.
  const centres = skins.map((m) => {
    const at = m.geometry.attributes.position;
    return Array.from({ length: at.count / 3 }, (_, i) => new THREE.Vector3().fromBufferAttribute(at, i * 3).add(new THREE.Vector3().fromBufferAttribute(at, i * 3 + 1)).add(new THREE.Vector3().fromBufferAttribute(at, i * 3 + 2)).divideScalar(3));
  });
  const holes = b.holes.map(([x, y, z, r]) => {
    const want = new THREE.Vector3(x, z, y);
    let best = want;
    let least = Infinity;
    for (const list of centres) for (const c of list) if (c.distanceToSquared(want) < least) { least = c.distanceToSquared(want); best = c; }
    return { at: best, r: r + 0.35 };
  });
  skins.forEach((m, k) => {
    const from = m.geometry.attributes;
    // `was` is the colour before it was scorched, which is how the realistic style knows what it is made of.
    const [at, tint, was]: number[][] = [[], [], []];
    centres[k].forEach((c, i) => {
      let near = Infinity;
      for (const h of holes) near = Math.min(near, h.at.distanceTo(c) / h.r);
      if (near < 1) return;
      const burnt = Math.max(0, 1 - (near - 1) / 0.9) * 0.75;
      for (let v = i * 3; v < i * 3 + 3; v++) {
        at.push(from.position.getX(v), from.position.getY(v), from.position.getZ(v));
        const t = new THREE.Color().fromBufferAttribute(from.color as THREE.BufferAttribute, v);
        was.push(t.r, t.g, t.b);
        t.lerp(SCORCH, burnt);
        tint.push(t.r, t.g, t.b);
      }
    });
    m.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)).setAttribute('was', new THREE.Float32BufferAttribute(was, 3));
  });
  return shaped(style, solidParts(g, brokenSpots(id, b)), g);
}

/** A mast on its way over the side, with its sails. */
interface Fall {
  shape: THREE.BufferGeometry;
  sails: Model['sails'];
  foot: [x: number, high: number];
  side: number;
  age: number;
  /** Where the ship was when it was down: it is left behind there. */
  left: THREE.Matrix4 | null;
}
/** Seconds a mast takes to come down, and then to go under. */
const FALLS = 1.8;
const SINKS = 5;

/** What is kept for each ship that has been damaged: her own body, made again when she is hit or mended, and what is falling from her. */
interface Hurt {
  kind: ShipId;
  key: string;
  body: THREE.BufferGeometry;
  broken: Set<string>;
  falls: Fall[];
}
const hurts = new Map<number, Hurt>();
/** The ships last seen with nothing the matter with them, by id. */
const whole = new Set<number>();
/** How many more damaged bodies may be made this frame. Each takes a millisecond or two. */
let remakes = 0;
const A_FRAME = 3;

function hurtOf(ship: Ship, id: ShipId, style: ShipStyle): Hurt | null {
  const b = ship.breakage;
  let h = hurts.get(ship.id);
  if (!b.holes.length && !b.broken.length) {
    if (h) { h.body.dispose(); hurts.delete(ship.id); }
    whole.add(ship.id);
    return null;
  }
  const key = `${style} ${id} ${b.broken.join()} ${JSON.stringify(b.holes)}`;
  if (h?.key === key) return h;
  // In a big battle the rest wait a frame or two, looking as they did.
  if (remakes <= 0) return h ?? null;
  remakes--;
  const broken = brokenSpots(id, b);
  const falls = h?.kind === id ? h.falls : [];
  // A mast she was seen to have a moment ago comes down, on the side away from the last hit. One lost before she was first seen does not.
  const had = (name: string) => (h ? h.kind === id && !h.broken.has(name) : whole.has(ship.id));
  for (const name of broken) if (name.startsWith('mast') && had(name)) {
    const g = buildShip(id);
    const mast = g.children.find((c) => c.userData.spot === name);
    if (mast) falls.push({ shape: shaped(style, solidParts(mast), mast), sails: model(id, style).sails.filter((s) => s.on === name), foot: [mast.position.x, mast.position.y], side: (b.holes.at(-1)?.[1] ?? 1) > 0 ? -1 : 1, age: 0, left: null });
  }
  whole.delete(ship.id);
  h?.body.dispose();
  h = { kind: id, key, body: damaged(id, b, style), broken, falls };
  hurts.set(ship.id, h);
  return h;
}

/** Before a frame's ships are painted: forget what was kept for those that are no longer in the world. */
export function beginShips(here: ReadonlySet<number>): void {
  remakes = A_FRAME;
  for (const id of whole) if (!here.has(id)) whole.delete(id);
  for (const [id, h] of hurts) if (!here.has(id)) {
    h.body.dispose();
    hurts.delete(id);
  }
}

/** A gun as one shape, in a style. */
export function gunShape(id: GunId, style: ShipStyle): THREE.BufferGeometry {
  let s = guns.get(`${style} ${id}`);
  if (!s) {
    const g = buildGun(id);
    guns.set(`${style} ${id}`, (s = shaped(style, meshesIn(g), g)));
  }
  return s;
}

/** A sail one metre wide and one deep, hanging down from its yard and bellying forward: sewn from pieces in two shades. */
const CLOTHS = (() => {
  const f = new Faces();
  const at = (u: number, v: number): [number, number, number] => [Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.88)) * 0.2 * (1 - (2 * u - 1) ** 2 * 0.6), v - 1, (u - 0.5) * (1 - v * 0.14)];
  const [light, dim] = [new THREE.Color('#ffffff'), new THREE.Color('#dedede')];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) f.quad(at(i / 6, j / 4), at((i + 1) / 6, j / 4), at((i + 1) / 6, (j + 1) / 4), at(i / 6, (j + 1) / 4), ((i >> 1) + (j >> 1)) % 2 ? light : dim);
  const m = f.mesh();
  m.userData.cloth = 'sail';
  return { 'low-poly': join([m], m), realistic: dress([m], m) };
})();
export const CLOTH = CLOTHS['low-poly'];
const PENNANTS = (() => {
  const f = new Faces();
  const white = new THREE.Color('#ffffff');
  f.tri([0, 0, 0], [0, -0.5, 0], [-1.6, -0.2, 0.25], white);
  const m = f.mesh();
  m.userData.cloth = 'flag';
  return { 'low-poly': join([m], m), realistic: dress([m], m) };
})();

/** Beyond this, in metres, her guns are too small to be worth drawing. */
const GUNS_SEEN = 700;

/** Where a ship is and how she lies: she lifts and rolls a little, a small ship more than a big one, and goes down as she sinks. It is only for show. */
export function shipMatrix(ship: Ship, t: number): THREE.Matrix4 {
  const { length } = def(ship, 'hull');
  const lively = 14 / length;
  const p = ship.id * 1.7;
  const down = Math.min(1, ship.hull.sinking / SINK_TIME);
  const lean = Math.sin(t * 0.75 + p) * 0.03 * lively + down * 0.5 * (ship.id % 2 ? 1 : -1);
  return matrix(ship.pos.x, ship.pos.y, Math.sin(t * 0.9 + p) * 0.18 - down * down * length * 0.32, ship.heading, 1, Math.sin(t * 0.6 + p * 2) * 0.018 * lively - down * 0.3, lean).clone();
}

const at = new THREE.Matrix4();

function paintSail(b: Brush, base: THREE.Matrix4, s: Model['sails'][number], set: number, [x, high]: [number, number]): void {
  if (s.lateen) {
    b.batches.put(s.lateen.shape, at.multiplyMatrices(base, matrix(x, 0, high)).multiply(s.lateen.pose).scale(new THREE.Vector3(0.4 + 0.6 * set, set, 1)));
    return;
  }
  b.batches.put(CLOTHS[styleNow(b.ships)], at.multiplyMatrices(base, matrix(x + s.x, 0, high + s.foot + s.high, 0, [s.high * (0.4 + 0.6 * set), s.high * set, s.wide])), colour(s.colour));
}

/** Masts coming down: slowly at first and then fast, over her side, and then left behind to sink. */
function paintFalls(b: Brush, hurt: Hurt, base: THREE.Matrix4, dt: number): void {
  hurt.falls = hurt.falls.filter((f) => (f.age += dt) < FALLS + SINKS);
  for (const f of hurt.falls) {
    const over = Math.min(1, f.age / FALLS) ** 2.4 * 1.75;
    if (f.age >= FALLS) f.left ??= base.clone();
    const under = Math.max(0, f.age - FALLS) * 0.9;
    const pose = (f.left ?? base).clone().multiply(matrix(f.foot[0], f.side * (over * 2), f.foot[1] - under, 0, 1, 0, f.side * over));
    b.batches.put(f.shape, pose);
    for (const s of f.sails) paintSail(b, pose, s, 0.8, [0, 0]);
  }
}

/** Where a ship flies her flag: from the tallest of these masts, or from a staff astern if she has none. How far forward it is, and how high. */
function flagAt(ship: Ship, masts: Model['sails'], engine: boolean): [x: number, high: number] {
  const tall = masts.reduce<Model['sails'][number] | null>((a, s) => (a && a.mast[1] + a.foot + a.high > s.mast[1] + s.foot + s.high ? a : s), null);
  return tall ? [tall.mast[0], tall.mast[1] + tall.foot + tall.high + 2] : engine ? [6.6, 14] : [-def(ship, 'hull').length * 0.48, 7];
}

/** How high a ship stands with all her masts, in metres. It stays the same when one is shot away. */
export function mastTop(ship: Ship, wanted: ShipStyle): number {
  const { sails } = model(ship.kind as ShipId, styleNow(wanted));
  return flagAt(ship, sails, !sails.length)[1];
}

/** `dt` is the time since the last frame, for what is falling from her. */
export function paintShip(b: Brush, ship: Ship, dt: number): void {
  const id = ship.kind as ShipId;
  const style = styleNow(b.ships);
  const m = model(id, style);
  const base = shipMatrix(ship, b.t);
  const hurt = hurtOf(ship, id, style);
  b.batches.put(hurt?.body ?? m.body, base);
  if (hurt) paintFalls(b, hurt, base, dt);
  const sails = hurt ? m.sails.filter((s) => !hurt.broken.has(s.on)) : m.sails;
  // Furled, a sail is a roll along its yard.
  const set = Math.max(0.09, ship.sails.set);
  for (const s of sails) paintSail(b, base, s, set, s.mast);
  // Her flag flies from her tallest mast still standing, or from a staff astern.
  const [fx, top] = flagAt(ship, sails, !m.sails.length);
  b.batches.put(PENNANTS[style], at.multiplyMatrices(base, matrix(fx, 0, top, 0, 2.2)), colour(sideColour(ship)));
  if (!near(b, ship.pos, GUNS_SEEN)) return;
  def(ship, 'guns').mounts.forEach((mount, i) => {
    const g = ship.guns.mounts[i];
    if (g.gun === null || g.wrecked) return;
    // The ports of a battery are part of her side, and stay where they are however its cannons are pointed.
    const swung = isBattery(mount.type) ? 0 : g.train;
    b.batches.put(gunShape(g.gun, style), at.multiplyMatrices(base, matrix(mount.x, mount.y, gunHeight(id, mount), mount.face + swung)));
  });
}
