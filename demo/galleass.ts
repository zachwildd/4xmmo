import * as THREE from 'three';
import { eyeOf, FIELD, NORTH, TILT_MAX, TILT_MIN } from '../src/camera.ts';
import type { Camera } from '../src/camera.ts';
import { add, box, Faces, GLOW, meshesIn, paint, post, seeded } from '../src/render3d/parts.ts';
import { Sea } from '../src/render3d/sea.ts';
import { buildShip } from '../src/render3d/ships.ts';
import type { ShipId } from '../src/render3d/ships.ts';
import { lightAt, Sky } from '../src/render3d/sky.ts';
import type { Mount } from '../src/sim/components/guns.ts';
import { GUNS } from '../src/sim/kinds/guns.ts';
import type { GunDef } from '../src/sim/kinds/guns.ts';
import { dress } from '../src/render3d/dress.ts';
import { shipMaterials } from '../src/render3d/shipMaterial.ts';
import type { Sort } from '../src/render3d/shipMaterial.ts';

// A rough model of the galleass, to see her from where a player would. She is not in the game. Her
// measurements began as those of her drawing in docs/research/ship-art/test-page.html, and she has
// since lost her oars and the frame they rested on: metres, bow
// toward +x, starboard toward +z, and the water at y = 0. The sea, the sky and the camera are the game's.
// The address can set the view, for taking pictures: ?turn=-1.5&tilt=0.5&zoom=7&better&slots&fleet&flat&plain&plaindeck&look=realistic

const RED = '#a92f27';
const OCHRE = '#cfa548';
const WOOD = '#7b4a2b';
const SLATE = '#6d8792';
const DECK = '#b98f5c';
const IRON = '#24282c';

/** Each mast: where it stands, its height, both ends of its yard and the free corner of its sail, as [x, height]. */
const MASTS: { x: number; top: number; low: [number, number]; high: [number, number]; clew: [number, number] }[] = [
  { x: 25.2, top: 25.5, low: [35.1, 9.6], high: [9.3, 40.1], clew: [8.3, 5.9] },
  { x: 3.1, top: 29.5, low: [15.6, 8.3], high: [-15.8, 42.7], clew: [-13, 6.7] },
  { x: -16.1, top: 21, low: [-7.7, 8], high: [-26.7, 28.3], clew: [-25.7, 10.6] },
];
type Point = [number, number, number];
const shade = (name: string) => new THREE.Color(name);

/** A skin stretched over a row of ribs with as many points each, closed at both ends. `colours` has one for each strip between two points of a rib, and `end` is for the ends. */
function skin(to: THREE.Object3D, ribs: Point[][], colours: string[], end = colours[0]): THREE.Mesh {
  const f = new Faces();
  const c = colours.map(shade);
  for (let i = 0; i + 1 < ribs.length; i++) for (let k = 0; k + 1 < ribs[i].length; k++) f.quad(ribs[i][k], ribs[i + 1][k], ribs[i + 1][k + 1], ribs[i][k + 1], c[k % c.length]);
  for (const rib of [ribs[0], ribs[ribs.length - 1]]) for (let k = 1; k + 1 < rib.length; k++) f.tri(rib[0], rib[k], rib[k + 1], shade(end));
  const m = f.mesh();
  to.add(m);
  return m;
}

/** Add something made of cloth, and mark it as that for the realistic style. */
function cloth(to: THREE.Object3D, m: THREE.Mesh, sort: 'sail' | 'flag'): void {
  m.userData.cloth = sort;
  m.userData.canvas = '#e9dfc6';
  to.add(m);
}

/** A round bar from one place to another. */
function bar(to: THREE.Object3D, colour: string, a: Point, b: Point, r0: number, r1 = r0, sides = 6): void {
  const [from, along] = [new THREE.Vector3(...a), new THREE.Vector3(...b).sub(new THREE.Vector3(...a))];
  const m = add(to, new THREE.CylinderGeometry(r1, r0, along.length(), sides), paint(colour), 0, 0, 0);
  m.position.copy(from).addScaledVector(along, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
}

/** Down her length from the bow: how far forward, half her breadth, and how high her rail stands. */
const STATIONS: Point[] = [[33.9, 0.25, 7.9], [32.6, 1.8, 6.8], [30.6, 3.8, 5.6], [27.5, 5.6, 5.1], [23, 6.7, 4.8], [18, 7.2, 4.5], [8, 7.5, 4.4], [0, 7.5, 4.53], [-8, 7.4, 4.9], [-14, 7, 5.4], [-20.5, 6.3, 6.1], [-26, 5.2, 6.8], [-30.4, 4, 7.8]];
/** Down her stern from where it begins: how far forward, half its breadth, and its foot, deck and rail there. */
const STERN = [[-13.6, 6.7, 4.6, 6, 6.8], [-20.4, 6.3, 5.7, 7.4, 8.2], [-30.2, 4.7, 7, 9.4, 10.2], [-34, 3, 9.6, 10.3, 11.1]] as const;
/** How high a rail stands over the deck inside it, as on the other ships. */
const RAIL = 0.8;
/** Where her forecastle begins, and where its sides begin to round in to the front. */
const FORE = 17.6;
const ROUND = 25.4;
const foreDeck = (x: number) => 6.2 + (x - FORE) * 0.085;

/** What the `n`th number of a row is at x, taken from the rows on each side of it. */
function along(rows: readonly (readonly number[])[], x: number, n: number): number {
  const i = Math.max(0, Math.min(rows.length - 2, rows.findIndex((r) => r[0] < x) - 1));
  const [a, b] = [rows[i], rows[i + 1]];
  return a[n] + ((b[n] - a[n]) * (x - a[0])) / (b[0] - a[0]);
}
const onStern = (x: number) => x < STERN[0][0];
/** How high the deck is that is open to the sky at x. */
const deckAt = (x: number) => (x > FORE ? foreDeck(x) : onStern(x) ? along(STERN, x, 3) : along(STATIONS, x, 2) - RAIL);
/** Half her breadth at the rail round that deck. */
const railAt = (x: number) => (x > FORE ? 7.3 - (x - FORE) * 0.07 : along(onStern(x) ? STERN : STATIONS, x, 1));

/** Four cannon below deck that are one gun to the game: one mount, one slot, loaded and fired together. A gun may have any number of barrels already. These rows are only here; in the game they would go in src/sim/kinds/guns.ts. */
const four = (gun: GunDef, name: string): GunDef => ({ ...gun, name, barrels: 4, price: gun.price * 4 });
const BATTERY = four(GUNS.cannon, 'Iron battery');
const BRONZE_BATTERY = four(GUNS['bronze-cannon'], 'Bronze battery');
/** The five that look ahead from under her forecastle. */
const BOW_BATTERY: GunDef = { ...BATTERY, name: 'Iron bow battery', barrels: 5, price: GUNS.cannon.price * 5 };
const BRONZE_BOW_BATTERY: GunDef = { ...BRONZE_BATTERY, name: 'Bronze bow battery', barrels: 5, price: GUNS['bronze-cannon'].price * 5 };

/** A gunport in her side: where the middle of it is, and the way it looks, 0 ahead and a quarter turn to starboard. */
interface Port { at: Point; way: number }
/** A mount as the game has it, less what only a gun of the game can fill, with the battery it carries, the better one, and her ports for it. */
interface BatteryMount extends Pick<Mount, 'x' | 'y' | 'face' | 'arc'> { standard: GunDef; better: GunDef; ports: Port[] }

/** Ten batteries a side, from under her forecastle to her stern gallery. Each has two ports over two. */
const PITCH = 4.4;
const sidePort = (x: number, down: number, s: number): Port => {
  const slope = (along(STATIONS, x - 0.5, 1) - along(STATIONS, x + 0.5, 1)) * -1;
  return { at: [x, along(STATIONS, x, 2) - down, s * along(STATIONS, x, 1) * (down > 2 ? 0.985 : 1)], way: Math.atan2(s, -slope) };
};
const MOUNTS: BatteryMount[] = [
  ...Array.from({ length: 10 }, (_, i) => 21 - i * PITCH).flatMap((x) => [-1, 1].map((s): BatteryMount => ({
    x, y: s * (along(STATIONS, x, 1) - BATTERY.length), face: (s * Math.PI) / 2, arc: 0.6, standard: BATTERY, better: BRONZE_BATTERY,
    ports: [0.85, 2.45].flatMap((down) => [PITCH / 4, -PITCH / 4].map((off) => sidePort(x + off, down, s))),
  }))),
  {
    x: ROUND + 4.4, y: 0, face: 0, arc: 0.6, standard: BOW_BATTERY, better: BRONZE_BOW_BATTERY,
    ports: [-0.9, -0.45, 0, 0.45, 0.9].map((a): Port => ({ at: [ROUND + Math.cos(a) * 6.35, foreDeck(ROUND + 5) - 0.45, Math.sin(a) * railAt(ROUND) * 0.99], way: a })),
  },
];

/** Every battery: for each barrel a dark port with its red lid up, and the muzzle run out of it. `slots` draws a frame round what is one slot. */
function batteries(g: THREE.Object3D, better: boolean, slots: boolean): void {
  for (const m of MOUNTS) {
    const gun = better ? m.better : m.standard;
    const metal = gun.name.startsWith('Bronze') ? '#c8873a' : IRON;
    for (const { at, way } of m.ports) {
      const port = new THREE.Group();
      port.position.set(...at);
      port.rotation.y = -way;
      box(port, '#120c0a', 0.12, 0.84, 0.84, 0, -0.42, 0);
      const lid = box(port, RED, 0.1, 0.8, 0.9, 0.36, 0.28, 0);
      lid.rotation.z = -1.15;
      const barrel = add(port, new THREE.CylinderGeometry(0.21, 0.27, 1.5, 8), paint(metal), 0.35, -0.04, 0);
      barrel.rotation.z = -Math.PI / 2;
      g.add(port);
    }
    if (!slots) continue;
    const around = new THREE.Box3().setFromPoints(m.ports.map((p) => new THREE.Vector3(...p.at))).expandByVector(new THREE.Vector3(0.85, 0.75, 0.85));
    g.add(new THREE.Box3Helper(around, new THREE.Color('#fff2a8')));
  }
}

function hull(g: THREE.Object3D): void {
  // Her stem curves back to the water, and her stern is cut away under the gallery.
  const part = (y: number) => Math.min(1, Math.max(0, y / 7.9));
  const stem = (y: number) => 28.4 + 5.6 * Math.sqrt(part(y));
  const inside = (x: number, y: number) => Math.min(stem(y), Math.max(-25.4 - 5 * Math.min(1, part(y) * 2.2) ** 0.6, x));
  // One skin, from her starboard rail round under her keel to her port rail, so that both ends are closed.
  const rib = ([x, half, high]: Point): Point[] => {
    const down = ([[high, 1], [high - 0.25, 1], [high - 1.45, 1], [high - 1.7, 1], [0.95, 0.97], [0.65, 0.96], [0, 0.93], [-1.2, 0.6]] as const).map(([y, w]): Point => [inside(x, y), y, half * w]);
    return [...down, [inside(x, -2), -2, 0], ...down.reverse().map(([px, y, z]): Point => [px, y, -z])];
  };
  const strips = [SLATE, OCHRE, RED, '#96603a', RED, WOOD, '#4c2b19', '#4c2b19'];
  planked(skin(g, STATIONS.map(rib), [...strips, ...[...strips].reverse()], WOOD), (x) => along(STATIONS, x, 2));
  for (const [high, low] of [[8, 6], [6, 4], [4, 2.4], [2.4, 1.2], [1.2, 0.4]]) bar(g, OCHRE, [stem(high), high, 0], [stem(low), low, 0], 0.32);
  add(g, new THREE.IcosahedronGeometry(0.75, 1), paint(RED), 33.8, 8.5, 0);
  box(g, SLATE, 1.1, 8, 0.45, -30.9, 0, 0);
}

/** Her main deck: a paler walk down the middle, as galleys had, and darker planks along each side. */
function waist(g: THREE.Object3D): void {
  const f = new Faces();
  const xs = [FORE + 0.4, 8, 0, -8, -14];
  /** Where each strip ends, as a part of her half breadth, and its colour. */
  const strips = [[-0.99, '#94693f'], [-0.86, DECK], [-0.2, '#d0ab78'], [0.2, DECK], [0.86, '#94693f'], [0.99, '']] as const;
  const at = (x: number, part: number): Point => [x, along(STATIONS, x, 2) - RAIL, part * along(STATIONS, x, 1)];
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < strips.length; k++) f.quad(at(xs[i], strips[k + 1][0]), at(xs[i + 1], strips[k + 1][0]), at(xs[i + 1], strips[k][0]), at(xs[i], strips[k][0]), shade(strips[k][1]));
  const deck = f.mesh();
  planked(deck, deckAt);
  g.add(deck);
}

const DARK = '#3a2a1c';
const FRAME = '#8a5a34';
const ROPE = '#d3bd8c';

/** A hatch: a dark opening in a raised frame, with a grating of thick bars over it. */
function hatch(g: THREE.Object3D, x: number, long: number, wide: number): void {
  const y = deckAt(x);
  box(g, DARK, long, 0.4, wide, x, y - 0.1, 0);
  for (const s of [-1, 1]) {
    box(g, FRAME, long + 0.3, 0.65, 0.3, x, y - 0.1, (s * wide) / 2);
    box(g, FRAME, 0.3, 0.65, wide, x + (s * long) / 2, y - 0.1, 0);
  }
  for (let k = 1; k < 5; k++) box(g, DECK, long, 0.14, 0.18, x, y + 0.28, (k / 5 - 0.5) * wide);
  for (let k = 1; k < 4; k++) box(g, DECK, 0.18, 0.14, wide, x + (k / 4 - 0.5) * long, y + 0.3, 0);
}

/** Stairs from her main deck up to the deck over it, whose edge is at x. `way` is 1 for stairs that climb toward her bow. */
function stairs(g: THREE.Object3D, x: number, top: number, z: number, way: number): void {
  const steps = 5;
  const foot = deckAt(x - way * 2.5);
  for (let i = 0; i < steps; i++) box(g, i % 2 ? '#a87c4c' : FRAME, 0.5, ((top - foot) * (i + 1)) / (steps + 1), 1.9, x - way * (0.25 + (steps - 1 - i) * 0.48), foot, z);
}

/** Barrels standing on a deck, each at its own place. */
function barrels(g: THREE.Object3D, places: [number, number][]): void {
  for (const [x, z] of places) {
    const y = deckAt(x) - 0.05;
    post(g, '#a06a3a', 0.46, 0.46, 1.15, x, y, z, 8);
    for (const up of [0.2, 0.8]) post(g, IRON, 0.5, 0.5, 0.13, x, y + up, z, 8);
  }
}

/** A coil of rope lying on a deck. */
function coil(g: THREE.Object3D, x: number, z: number): void {
  add(g, new THREE.TorusGeometry(0.5, 0.2, 5, 10), paint(ROPE), x, deckAt(x) + 0.15, z).rotation.x = Math.PI / 2;
}

/** A capstan, for hauling up her anchor: a drum with bars through its head. */
function capstan(g: THREE.Object3D, x: number): void {
  const y = deckAt(x) - 0.05;
  post(g, FRAME, 1.15, 1.15, 0.25, x, y, 0, 10);
  post(g, WOOD, 0.75, 0.5, 1.1, x, y + 0.2, 0, 8);
  post(g, RED, 0.72, 0.72, 0.35, x, y + 1.3, 0, 8);
  for (let k = 0; k < 3; k++) box(g, FRAME, 4, 0.15, 0.17, x, y + 1.4, 0).rotation.y = (k * Math.PI) / 3 + 0.3;
}

/** Her boat, stowed on two blocks on her main deck. */
function boat(g: THREE.Object3D, x: number): void {
  const b = new THREE.Group();
  b.position.set(x, deckAt(x) + 0.35, 0);
  g.add(b);
  const rib = ([at, half, up]: Point): Point[] => [[at, 1.35 + up, half], [at, 1.1 + up, half], [at, 0.35 + up, half * 0.72], [at, up, 0], [at, 0.35 + up, -half * 0.72], [at, 1.1 + up, -half], [at, 1.35 + up, -half], [at, 0.75 + up * 0.6, -half * 0.8], [at, 0.75 + up * 0.6, half * 0.8], [at, 1.35 + up, half]];
  const pale = '#e4ddc8';
  skin(b, ([[3.8, 0.06, 0.45], [3, 0.75, 0.15], [1.4, 1.25, 0], [-1.4, 1.3, 0], [-3.4, 0.85, 0.12]] as Point[]).map(rib), [RED, pale, pale, pale, pale, RED, FRAME, '#6f5236', FRAME], pale);
  for (const at of [2, 0.2, -1.7]) box(b, DECK, 0.45, 0.12, 2.1, at, 1.05, 0);
  for (const at of [1.7, -1.9]) box(b, DARK, 0.4, 0.75, 2, at, -0.4, 0);
}

/** What stands on her decks. Each thing is big and plain enough to be made out from where a player looks. */
function fittings(g: THREE.Object3D): void {
  hatch(g, 13.7, 2.6, 3);
  boat(g, 8.2);
  capstan(g, -1.2);
  hatch(g, -5.4, 2.8, 3.2);
  hatch(g, -10, 2.8, 3.2);
  hatch(g, 21, 1.8, 2.4);
  hatch(g, -18.8, 1.6, 2.2);
  for (const s of [-1, 1]) {
    stairs(g, FORE, foreDeck(FORE), s * 4.4, 1);
    stairs(g, STERN[0][0], STERN[0][3], s * 4.2, -1);
    coil(g, 2.4, s * 1.6);
    coil(g, 24, s * 1.7);
  }
  barrels(g, [[11.6, 5.7], [10.5, 5.9], [11.1, 4.8], [-3, 6], [-4.1, 6.1], [1.2, -6], [0.1, -6], [0.6, -5], [-8.4, -5.8], [-9.5, -5.7]]);
  coil(g, 4.8, 5.4);
  coil(g, -7.4, 5.2);
  coil(g, 7.2, -5.4);
}

/** The forecastle: a broad deck, half round at the front, standing out over a narrower one. */
function forecastle(g: THREE.Object3D): void {
  const outline = (grow: number): [number, number][] => {
    const half = [FORE, 22, ROUND].map((x): [number, number] => [x, railAt(x) * grow]);
    for (let a = 1; a <= 6; a++) half.push([ROUND + Math.sin((a * Math.PI) / 12) * 6.4 * grow, Math.cos((a * Math.PI) / 12) * railAt(ROUND) * grow]);
    return [...half, ...half.slice(0, -1).reverse().map(([x, z]): [number, number] => [x, -z])];
  };
  // Heights here are from the deck.
  const wall = (y0: number, y1: number, g0: number, g1: number, colour: string) => {
    const f = new Faces();
    const [a, b] = [outline(g0), outline(g1)];
    const up = ([x, z]: [number, number], y: number): Point => [x, foreDeck(x) + y, z];
    a.forEach((_, i) => { const j = (i + 1) % a.length; f.quad(up(a[i], y0), up(a[j], y0), up(b[j], y1), up(b[i], y1), shade(colour)); });
    const m = f.mesh();
    planked(m, foreDeck);
    g.add(m);
  };
  wall(-3.9, -1.6, 0.94, 0.96, '#a37a2c');
  wall(-1.6, -1.35, 0.98, 1, RED);
  wall(-1.35, RAIL - 0.2, 1, 1, OCHRE);
  wall(RAIL - 0.2, RAIL, 1.02, 1.02, RED);
  const f = new Faces();
  const edge = outline(1);
  for (let i = 0; i < edge.length / 2 - 1; i++) { const j = edge.length - 1 - i; f.quad(...([edge[i], edge[i + 1], edge[j - 1], edge[j]].map(([x, z]): Point => [x, foreDeck(x), z]) as [Point, Point, Point, Point]), shade(DECK)); }
  const deck = f.mesh();
  planked(deck, foreDeck);
  g.add(deck);
}

/** Her stern: a covered gallery on each side, and over them a gilded one that climbs and reaches out past her rudder. */
function stern(g: THREE.Object3D): void {
  for (const s of [1, -1]) {
    planked(skin(g, ([[-20.4, 7.4, 3.9, 5.9], [-30.2, 5.3, 5.6, 7.8]] as const).map(([x, z, y0, y1]): Point[] => [[x, y0, s * (z - 1.8)], [x, y0, s * z], [x, y1, s * z], [x, y1 + 0.6, s * (z - 1.6)]]), ['#4c2b19', '#b9a267', SLATE]), (x) => 3.9 - (x + 20.4) * 0.18);
    for (let i = 0; i < 5; i++) add(g, new THREE.BoxGeometry(0.7, 0.7, 0.12), GLOW, -22.2 - i * 1.7, 5.3 + i * 0.3, s * (7.06 - i * 0.365)).rotation.y = s * -0.21;
    bar(g, RED, [-20.8, 3.9, s * 7.4], [-30.4, 5.6, s * 5.3], 0.14);
  }
  planked(skin(g, STERN.map(([x, z, foot, deck, rail]): Point[] => [[x, foot, z * 0.9], [x, (foot + rail) / 2, z], [x, rail - 0.25, z], [x, rail, z], [x, deck, z * 0.97], [x, deck, -z * 0.97], [x, rail, -z], [x, rail - 0.25, -z], [x, (foot + rail) / 2, -z], [x, foot, -z * 0.9], [x, foot, z * 0.9]]),
    ['#a37a2c', OCHRE, RED, OCHRE, DECK, OCHRE, RED, OCHRE, '#a37a2c', WOOD]), (x) => along(STERN, x, 4));
  // The cabin, with an arched roof.
  const cabin = new THREE.Group();
  cabin.position.set(-24.6, 8.1, 0);
  cabin.rotation.z = -0.2;
  box(cabin, OCHRE, 8, 1.6, 5, 0, 0, 0);
  for (const s of [1, -1]) for (let i = 0; i < 9; i++) add(cabin, new THREE.BoxGeometry(0.5, 0.6, 0.1), GLOW, -3.5 + i * 0.87, 1, s * 2.52);
  const roof = add(cabin, new THREE.CylinderGeometry(2.6, 2.6, 8.3, 12, 1, false, 0, Math.PI), paint(SLATE), 0, 1.6, 0);
  roof.userData.metal = true;
  roof.rotation.z = Math.PI / 2;
  roof.scale.x = 0.62;
  g.add(cabin);
  post(g, RED, 0.12, 0.12, 2.4, -31, 10, 0);
  add(g, new THREE.OctahedronGeometry(0.62), GLOW, -31, 12.9, 0);
  bar(g, '#4c2b19', [-32.6, 10, 0], [-33.2, 19.5, 0], 0.14);
  const f = new Faces();
  const red = shade('#c4473f');
  const wave = (i: number): number => Math.sin(i * 1.3) * 0.7;
  for (let i = 0; i < 6; i++) f.quad([-33.2 - i * 1.2, 19.3 - i * 0.55, wave(i)], [-34.4 - i * 1.2, 18.75 - i * 0.55, wave(i + 1)], [-34.4 - i * 1.2, 14.3 - i * 0.6, wave(i + 1)], [-33.2 - i * 1.2, 14.9 - i * 0.6, wave(i)], red);
  cloth(g, f.mesh(0.2), 'flag');
}

/** A mast with its long slanting yard and the three-cornered sail that hangs from it, swung a little across her. */
function lateen(g: THREE.Object3D, { x, top, low, high, clew }: (typeof MASTS)[number]): void {
  const foot = deckAt(x) - 0.5;
  bar(g, WOOD, [x, foot, 0], [x, top, 0], 0.5, 0.32, 8);
  const pennon = new Faces();
  pennon.tri([x, top + 2, 0], [x, top, 0], [x - 4.6, top + 0.8, 0.8], shade(RED));
  cloth(g, pennon.mesh(0.2), 'flag');
  bar(g, IRON, [x, top, 0], [x, top + 2.2, 0], 0.08);
  for (const s of [1, -1]) for (const k of [-4.5, -2.6, 2.4, 4.2]) bar(g, '#3a2a1c', [x, top - 2.5, 0], [x + k, (x > 20 ? 7 : along(STATIONS, x + k, 2)), s * 6.9], 0.05, 0.05, 3);

  const rig = new THREE.Group();
  rig.position.set(x, 0, 0);
  rig.rotation.y = 0.24;
  g.add(rig);
  const [a, b, c]: Point[] = [low, high, clew].map(([px, py]) => [px - x, py, 0.6]);
  bar(rig, WOOD, a, b, 0.42, 0.24, 7);
  // From the yard at t = 0 to the free edge at t = 1, and from the peak at s = 0 to the foot at s = 1.
  const at = (s: number, t: number): Point => {
    const p = [0, 1].map((q) => b[q] + s * (a[q] + t * (c[q] - a[q]) - b[q]));
    const slack = Math.sin(Math.PI * t);
    return [p[0] + t * (1 - s) * s * 5, p[1] + slack * s ** 5 * 3, 0.6 + Math.sin(Math.PI * Math.min(1, t * 0.86)) * s * (1.25 - s * 0.5) * (top / 29) * 5.4];
  };
  const f = new Faces();
  const [pale, dark] = ['#f0c877', '#e4ba68'].map(shade);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 14; k++) f.quad(at(i / 12, k / 14), at((i + 1) / 12, k / 14), at((i + 1) / 12, (k + 1) / 14), at(i / 12, (k + 1) / 14), ((i >> 1) + (k >> 1)) % 2 ? pale : dark);
  cloth(rig, f.mesh(0.42), 'sail');
}

// ---------- the wood ----------

/** How much of her one picture of planks covers, in metres along and across them, and how many planks that is. */
const TILE = [16, 8] as const;
const PLANKS = 16;
/** How bright the picture is on the whole, so that her colours can be brought back up to what they were. */
const BRIGHT = 0.8;

/** What the planks are drawn as: `shade` in greys, which darkens whatever colour it is laid over; `bumps`, which way each spot faces; and `shine`, how dull it is in green and how much of a metal in blue. */
interface PlankPictures { shade: THREE.Texture; bumps: THREE.Texture; shine: THREE.Texture }

/** The pictures of planks. They are drawn here, line up with each other, and meet themselves at every edge. */
function plankPictures(): PlankPictures {
  const c = document.createElement('canvas');
  [c.width, c.height] = [1024, 1024];
  const p = c.getContext('2d')!;
  // How high each spot stands, in greys, from which the bumps are worked out.
  const h = document.createElement('canvas');
  const o = document.createElement('canvas');
  h.width = h.height = o.width = o.height = c.width;
  const [rise, shine] = [h.getContext('2d', { willReadFrequently: true })!, o.getContext('2d')!];
  const any = seeded(1690);
  const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;
  const high = c.height / PLANKS;
  for (let row = 0; row < PLANKS; row++) {
    const y = row * high;
    // Two lengths of plank to a row, each its own shade. The second runs off one edge and in at the other.
    const start = any() * 512;
    for (const [from, long] of [[start, 512], [start + 512, 512]]) {
      const tone = 188 + any() * 44;
      for (const x of [from, from - c.width]) { p.fillStyle = grey(tone); p.fillRect(x, y, long, high);
        // Each plank stands a little higher or lower than the next, with its long edges rounded, and is its own dullness.
        for (let e = 0; e < 9; e++) { rise.fillStyle = grey(tone - 80 + e * 8); rise.fillRect(x, y + e, long, high - 2 * e); }
        shine.fillStyle = `rgb(0,${Math.round(110 + (232 - tone) * 2)},0)`; shine.fillRect(x, y, long, high);
      }
      for (let n = 0; n < 16; n++) {
        const [gx, gy, gl, dark, thick] = [from + any() * 400, y + 4 + any() * (high - 8), 60 + any() * 200, any() < 0.7, 1 + any() * 2];
        p.fillStyle = grey(dark ? 90 : 255, 0.1 + any() * 0.14);
        for (const x of [gx, gx - c.width]) { p.fillRect(x, gy, Math.min(gl, from + long - gx), thick); if (dark) { rise.fillStyle = grey(0, 0.12); rise.fillRect(x, gy, Math.min(gl, from + long - gx), thick); } }
      }
      for (const x of [from, from - c.width]) {
        p.fillStyle = grey(70, 0.8);
        p.fillRect(x, y, 3, high);
        rise.fillStyle = grey(20); rise.fillRect(x, y, 4, high);
        for (const nx of [10, long - 14]) for (const ny of [0.28, 0.72]) {
          p.fillRect(x + nx, y + ny * high, 5, 5);
          rise.fillStyle = grey(255); rise.fillRect(x + nx, y + ny * high, 5, 5);
          shine.fillStyle = 'rgb(0,90,255)'; shine.fillRect(x + nx, y + ny * high, 5, 5);
        }
      }
    }
    p.fillStyle = grey(60, 0.85);
    p.fillRect(0, y, c.width, 5);
  }
  const texture = (from: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(from);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { shade: texture(c), bumps: texture(facing(rise)), shine: texture(o) };
}

/** Which way each spot of a picture of heights faces, written as the colours of a normal map. */
function facing(heights: CanvasRenderingContext2D): HTMLCanvasElement {
  const n = heights.canvas.width;
  const from = heights.getImageData(0, 0, n, n).data;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const p = c.getContext('2d')!;
  const to = p.createImageData(n, n);
  const high = (x: number, y: number) => from[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // A canvas is counted down from its top, and a normal map up from its foot.
    const [dx, dy] = [(high(x - 1, y) - high(x + 1, y)) * 4, (high(x, y + 1) - high(x, y - 1)) * 4];
    const long = Math.hypot(dx, dy, 1);
    to.data.set([(dx / long) * 127.5 + 127.5, (dy / long) * 127.5 + 127.5, (1 / long) * 127.5 + 127.5, 255], (y * n + x) * 4);
  }
  p.putImageData(to, 0, 0);
  return c;
}

/** Mark a mesh as made of planks. `sheer` is the height, at each place along her, of the line they run beside. */
function planked(m: THREE.Mesh, sheer: (x: number) => number): void {
  m.userData.sheer = sheer;
}

const PLAIN = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
const PLANKED = PLAIN.clone();
const PICTURES = plankPictures();
PLANKED.map = PICTURES.shade;
PLANKED.color.setScalar(1 / BRIGHT);
/** The same planks with bumps, dull and shiny places, and nails of iron. */
const BUMPY = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, map: PICTURES.shade, normalMap: PICTURES.bumps, roughnessMap: PICTURES.shine, metalnessMap: PICTURES.shine, metalness: 1 });
BUMPY.color.setScalar(1 / BRIGHT);

/** Lay planks on every mesh marked for them: on what stands up if `sides`, and on what is flat enough to walk on if `decks`. */
function layPlanks(g: THREE.Object3D, sides: boolean, decks: boolean, maps: boolean): void {
  g.traverse((o) => {
    const sheer = o.userData.sheer as ((x: number) => number) | undefined;
    if (!sheer) return;
    const m = o as THREE.Mesh;
    const at = m.geometry.attributes.position;
    const uv: number[] = [];
    const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
    const out = new THREE.Vector3();
    m.geometry.clearGroups();
    for (let i = 0; i < at.count; i += 3) {
      corner.forEach((v, k) => v.fromBufferAttribute(at, i + k));
      new THREE.Triangle(...corner).getNormal(out);
      const deck = Math.abs(out.y) > 0.8 && corner[0].y > 2;
      // Across the flat of her stern the planks lie level. Along her sides they follow the sheer.
      const across = Math.abs(out.z) < 0.3;
      for (const { x, y, z } of corner) uv.push(...(deck ? [x / TILE[0], z / TILE[1]] : [(x - Math.abs(z)) / TILE[0], (across ? y : y - sheer(x)) / TILE[1]]));
      m.geometry.addGroup(i, 3, (deck ? decks : sides) ? 1 : 0);
    }
    // Neighbours drawn alike are drawn together.
    m.geometry.groups = m.geometry.groups.reduce<typeof m.geometry.groups>((all, next) => {
      const last = all[all.length - 1];
      if (last && last.materialIndex === next.materialIndex) last.count += next.count; else all.push(next);
      return all;
    }, []);
    m.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    m.material = [PLAIN, maps ? BUMPY : PLANKED];
  });
}

function galleass(better: boolean, slots: boolean, wood: boolean, deckWood: boolean, maps: boolean): THREE.Group {
  const g = new THREE.Group();
  hull(g);
  waist(g);
  fittings(g);
  forecastle(g);
  stern(g);
  batteries(g, better, slots);
  for (const mast of MASTS) lateen(g, mast);
  if (wood || deckWood) layPlanks(g, wood, deckWood, maps);
  return g;
}

/** The same ship in the realistic style, in one mesh. The frames round her slots are lines, and are drawn as they are. */
function realistic(ship: THREE.Group, maps: boolean): THREE.Group {
  const done = new THREE.Group();
  const shape = dress(meshesIn(ship), ship);
  const m = new THREE.Mesh(shape, (shape.userData.sorts as Sort[]).map((sort) => shipMaterials(maps)[sort]));
  m.castShadow = m.receiveShadow = true;
  done.add(m);
  ship.traverse((o) => { if ((o as THREE.LineSegments).isLineSegments) done.add(o.clone()); });
  return done;
}

// ---------- the page ----------

const query = new URLSearchParams(location.search);
const number = (name: string, otherwise: number) => (query.has(name) ? Number(query.get(name)) : otherwise);
/** What a player starts with, looking at the middle of her: `defaults` in src/state.ts. */
const START: Camera = { x: 0, y: 0, z: 0, zoom: 7, turn: NORTH, tilt: 0.5 };
let cam: Camera = { ...START, turn: number('turn', START.turn), tilt: number('tilt', START.tilt), zoom: number('zoom', START.zoom) };

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const better = document.querySelector<HTMLInputElement>('#better')!;
const slots = document.querySelector<HTMLInputElement>('#slots')!;
const fleet = document.querySelector<HTMLInputElement>('#fleet')!;
const wood = document.querySelector<HTMLInputElement>('#wood')!;
const deckWood = document.querySelector<HTMLInputElement>('#deckwood')!;
const maps = document.querySelector<HTMLInputElement>('#maps')!;
maps.checked = !query.has('flat');
wood.checked = !query.has('plain');
deckWood.checked = !query.has('plaindeck');
better.checked = query.has('better');
slots.checked = query.has('slots');
fleet.checked = query.has('fleet');

const HAZE = 0.0008;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera((FIELD * 180) / Math.PI, 1, 0.5, 7000);
const light = lightAt(number('hour', 13));
scene.fog = new THREE.FogExp2(light.low.getHex(), HAZE);
const sun = new THREE.DirectionalLight(light.sun, light.strong);
sun.position.copy(light.toward).multiplyScalar(400);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -130, right: 130, top: 130, bottom: -130, near: 10, far: 800 });
sun.shadow.normalBias = 0.4;
const soft = new THREE.HemisphereLight(light.top.clone().lerp(new THREE.Color('#ffffff'), 0.45), light.low.clone().multiplyScalar(0.6), light.soft * 1.35);
const sky = new Sky();
const sea = new Sea(0, 0);
scene.add(sun, soft, sky.group, sea.mesh);

/** The same ship twice, bow to stern: in the style of the game, and in a realistic one. `both` is the middle of the two. */
const PLACES = { both: 0, game: -40, realistic: 40 };
const look = document.querySelector<HTMLSelectElement>('#look')!;
look.value = query.get('look') ?? 'both';
const lookAt = () => { cam = { ...cam, x: PLACES[look.value as keyof typeof PLACES] ?? 0 }; };
look.onchange = lookAt;
lookAt();

let shown = new THREE.Group();
function build(): void {
  scene.remove(shown);
  shown = new THREE.Group();
  const plain = galleass(better.checked, slots.checked, wood.checked, deckWood.checked, maps.checked);
  const real = realistic(galleass(better.checked, slots.checked, false, false, false), maps.checked);
  plain.position.x = PLACES.game;
  real.position.x = PLACES.realistic;
  shown.add(plain, real);
  // In a row beyond her, with a gap in it so that she hides none of them.
  if (fleet.checked) (['destroyer', 'galleon', 'reaver', 'brig', 'sloop'] as ShipId[]).forEach((id, i) => { const ship = buildShip(id); ship.position.set([-128, -70, 66, 108, 142][i], 0, -85); shown.add(ship); });
  scene.add(shown);
}
maps.onchange = wood.onchange = deckWood.onchange = better.onchange = slots.onchange = fleet.onchange = build;
document.querySelector<HTMLButtonElement>('#reset')!.onclick = () => { cam = { ...START }; lookAt(); };
canvas.onpointerdown = (e) => canvas.setPointerCapture(e.pointerId);
canvas.onpointermove = (e) => { if (e.buttons) cam = { ...cam, turn: cam.turn + e.movementX * 0.006, tilt: Math.min(TILT_MAX, Math.max(TILT_MIN, cam.tilt + e.movementY * 0.005)) }; };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam = { ...cam, zoom: Math.min(60, Math.max(1.2, cam.zoom * Math.exp(-e.deltaY * 0.0015))) }; }, { passive: false });

let view = { width: 0, height: 0, dpr: 1 };
function fit(): void {
  view = { width: innerWidth, height: innerHeight, dpr: devicePixelRatio };
  renderer.setPixelRatio(view.dpr);
  renderer.setSize(view.width, view.height);
  camera.aspect = view.width / view.height;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);

function frame(now: number): void {
  const { eye } = eyeOf(cam, view);
  camera.position.set(eye[0], eye[2], eye[1]);
  camera.lookAt(cam.x, cam.z, cam.y);
  sky.update(camera, light, now / 1000);
  sea.update(camera, light, HAZE, now / 1000);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
fit();
build();
requestAnimationFrame(frame);
