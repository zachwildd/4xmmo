import * as THREE from 'three';
import { add, box, Faces, GLOW, paint, post } from './parts.ts';

// The galleass, the great ship of the Iron Reavers, after an engraving of 1690. Her measurements
// began as those of her drawing in docs/research/ship-art/test-page.html, and she has since lost
// her oars and the frame they rested on. ships.ts puts her guns on her; what those can do, and
// where they are, is in her row in sim/kinds/ships.ts.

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

/** Mark something made of cloth as that, for the realistic style, which sews it of paler canvas. */
function cloth(to: THREE.Object3D, m: THREE.Mesh, sort: 'sail' | 'flag'): void {
  m.userData.cloth = sort;
  m.userData.canvas = '#e9dfc6';
  to.add(m);
}

/** Mark a mesh as made of planks. `sheer` is the height, at each place along her, of the line they run beside. */
function planked(m: THREE.Mesh, sheer: (x: number) => number): void {
  m.userData.sheer = sheer;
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

/** How high her rail stands at x, which her gunports are measured down from. */
export const railHigh = (x: number) => along(STATIONS, x, 2);

/** About how long the panels of her side are, in metres. A hit knocks out whole panels, so smaller ones make a finer hole. */
const PANEL = 0.9;

function hull(g: THREE.Object3D): void {
  // Her stem curves back to the water, and her stern is cut away under the gallery.
  const part = (y: number) => Math.min(1, Math.max(0, y / 7.9));
  const stem = (y: number) => 28.4 + 5.6 * Math.sqrt(part(y));
  const inside = (x: number, y: number) => Math.min(stem(y), Math.max(-25.4 - 5 * Math.min(1, part(y) * 2.2) ** 0.6, x));
  // One skin, from her starboard rail round under her keel to her port rail, so that both ends are closed. Each row is a height, how much of her breadth she has there, and the colour from there down.
  const rows = (high: number) => [
    [high, 1, SLATE], [high - 0.25, 1, OCHRE], [high - 0.85, 1, OCHRE], [high - 1.45, 1, RED], [high - 1.7, 1, '#96603a'], [(high - 0.75) / 2, 0.985, '#96603a'],
    [0.95, 0.97, RED], [0.65, 0.96, WOOD], [0, 0.93, '#4c2b19'], [-1.2, 0.6, '#4c2b19'],
  ] as const;
  const rib = ([x, half, high]: Point): Point[] => {
    const down = rows(high).map(([y, w]): Point => [inside(x, y), y, half * w]);
    return [...down, [inside(x, -2), -2, 0], ...down.reverse().map(([px, y, z]): Point => [px, y, -z])];
  };
  const strips = rows(0).map(([, , colour]) => colour);
  const close = STATIONS.flatMap((from, i): Point[] => {
    const to = STATIONS[i + 1];
    if (!to) return [from];
    const n = Math.max(1, Math.round((from[0] - to[0]) / PANEL));
    return Array.from({ length: n }, (_, k) => [0, 1, 2].map((q) => from[q] + ((to[q] - from[q]) * k) / n) as Point);
  });
  const side = skin(g, close.map(rib), [...strips, ...[...strips].reverse()], WOOD);
  planked(side, railHigh);
  side.userData.hull = true;
  // Inside her it is dark, for a hole to show. It is drawn in from her side, and stops short of her deck and of both ends.
  const inner = STATIONS.slice(2, -1).map(([x, half, high]): Point[] => ([[1, high - RAIL - 0.3], [1, 1], [0.6, -1], [-0.6, -1], [-1, 1], [-1, high - RAIL - 0.3], [1, high - RAIL - 0.3]] as const).map(([w, y]) => [inside(x, y) * 0.97, y, (half - 0.7) * w]));
  skin(side, inner, ['#17110f']);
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

/**
 * A mast with its long slanting yard and the three-cornered sail that hangs from it, swung a little
 * across her. It is one group about its foot, so that it can come down whole. The sail is made as
 * one hangs from a level yard: along its yard is z, down from it is -y and it bellies toward x, so
 * that making it less deep gathers it up to its yard. Its mesh is then turned to where the yard is.
 */
function lateen(g: THREE.Object3D, { x, top, low, high, clew }: (typeof MASTS)[number], n: number): void {
  const foot = deckAt(x) - 0.5;
  const mast = new THREE.Group();
  mast.position.set(x, foot, 0);
  mast.userData.spot = `mast${n}`;
  g.add(mast);
  const up = top - foot;
  bar(mast, WOOD, [0, 0, 0], [0, up, 0], 0.5, 0.32, 8);
  // The flag of whoever sails her flies from the mainmast, and a pennon from each of the others.
  if (n !== 1) {
    const pennon = new Faces();
    pennon.tri([0, up + 2, 0], [0, up, 0], [-4.6, up + 0.8, 0.8], shade(RED));
    cloth(mast, pennon.mesh(0.2), 'flag');
  }
  bar(mast, IRON, [0, up, 0], [0, up + 2.2, 0], 0.08);
  for (const s of [1, -1]) for (const k of [-4.5, -2.6, 2.4, 4.2]) bar(mast, DARK, [0, up - 2.5, 0], [k, (x > 20 ? 7 : railHigh(x + k)) - foot, s * 6.9], 0.05, 0.05, 3);

  const swung = new THREE.Matrix4().makeRotationY(0.24);
  const [a, b, c] = [low, high, clew].map(([px, py]) => new THREE.Vector3(px - x, py - foot, 0.6).applyMatrix4(swung));
  bar(mast, WOOD, a.toArray(), b.toArray(), 0.42, 0.24, 7);

  const alongYard = b.clone().sub(a).normalize();
  const fromClew = a.clone().sub(c);
  fromClew.addScaledVector(alongYard, -fromClew.dot(alongYard)).normalize();
  const pose = new THREE.Matrix4().makeBasis(fromClew.clone().cross(alongYard), fromClew, alongYard).setPosition(a);
  const flat = pose.clone().invert().multiply(swung);
  // From the yard at t = 0 to the free edge at t = 1, and from the peak at s = 0 to the foot at s = 1.
  const [p0, p1, p2] = [low, high, clew].map(([px, py]) => [px - x, py - foot]);
  const at = (s: number, t: number): Point => {
    const p = [0, 1].map((q) => p1[q] + s * (p0[q] + t * (p2[q] - p0[q]) - p1[q]));
    const slack = Math.sin(Math.PI * t);
    return new THREE.Vector3(p[0] + t * (1 - s) * s * 5, p[1] + slack * s ** 5 * 3, 0.6 + Math.sin(Math.PI * Math.min(1, t * 0.86)) * s * (1.25 - s * 0.5) * (top / 29) * 5.4).applyMatrix4(flat).toArray();
  };
  const f = new Faces();
  const [pale, dark] = ['#f0c877', '#e4ba68'].map(shade);
  for (let i = 0; i < 12; i++) for (let k = 0; k < 14; k++) f.quad(at(i / 12, k / 14), at((i + 1) / 12, k / 14), at((i + 1) / 12, (k + 1) / 14), at(i / 12, (k + 1) / 14), ((i >> 1) + (k >> 1)) % 2 ? pale : dark);
  const sail = f.mesh(0.42);
  pose.decompose(sail.position, sail.quaternion, sail.scale);
  sail.userData.lateen = { top: up };
  cloth(mast, sail, 'sail');
}

/** The galleass, all but her guns. */
export function galleass(): THREE.Group {
  const g = new THREE.Group();
  hull(g);
  waist(g);
  fittings(g);
  forecastle(g);
  stern(g);
  MASTS.forEach((mast, n) => lateen(g, mast, n));
  return g;
}
