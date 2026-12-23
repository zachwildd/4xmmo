import * as THREE from 'three';
import { GUNS } from '../sim/kinds/guns.ts';
import type { GunDef, GunId } from '../sim/kinds/guns.ts';
import { SHIPS } from '../sim/kinds/ships.ts';
import { barrelBack, DECK_GAP, isBattery } from '../sim/components/guns.ts';
import type { Mount } from '../sim/components/guns.ts';
import { galleass, railHigh } from './galleass.ts';
import { add, box, Faces, GLOW, paint, post } from './parts.ts';

// Ships, built from the game's own rows: her length, her beam, where her masts stand and where
// her guns are. The rest is looks. A sailing ship is one recipe; the destroyer has her own, and
// so has the galleass, in galleass.ts.

export type ShipId = keyof typeof SHIPS;

/** Points along a hull from bow to stern: how far forward, half her breadth there, and how high her side stands out of the water. */
type Station = [x: number, half: number, high: number];

interface HullPaint {
  side: string;
  /** The band along the top of her side. */
  band: string;
  /** Below and just above the water. */
  foot: string;
  deck: string;
}

/** About how big the panels are that a hull is made of, in metres. A hit knocks out whole panels, so smaller ones make a finer hole. */
const PANEL = 0.9;

/** The same hull with stations put in between, so that none is further than a panel from the next. */
function closer(stations: Station[]): Station[] {
  const all: Station[] = [stations[0]];
  for (let i = 1; i < stations.length; i++) {
    const [a, b] = [stations[i - 1], stations[i]];
    const n = Math.max(1, Math.round(Math.abs(a[0] - b[0]) / PANEL));
    for (let k = 1; k <= n; k++) all.push([0, 1, 2].map((q) => a[q] + ((b[q] - a[q]) * k) / n) as Station);
  }
  return all;
}

/** A hull that can be holed: a skin of small panels, and inside it a dark core for a hole to show. */
function hull(stations: Station[], draft: number, rail: number, colours: HullPaint): THREE.Mesh {
  const dark = '#17110f';
  const skin = loft(closer(stations), draft, rail, colours);
  // Drawn in toward its own middle, so that neither end shows through the skin.
  const middle = (stations[0][0] + stations[stations.length - 1][0]) / 2;
  const core = loft(stations.map(([x, half, high]) => [middle + (x - middle) * 0.96, half * 0.88, high - rail - 0.1]), draft * 0.8, 0.35, { side: dark, band: dark, foot: dark, deck: dark });
  // Shot goes by the skin alone.
  core.raycast = () => {};
  skin.add(core);
  skin.userData.hull = true;
  return skin;
}

/** A hull lofted through its stations: a keel, a bilge, a side, a band at the rail, and a deck a little below it. */
function loft(stations: Station[], draft: number, rail: number, colours: HullPaint): THREE.Mesh {
  const f = new Faces();
  const [side, band, foot, deck] = [colours.side, colours.band, colours.foot, colours.deck].map((c) => new THREE.Color(c));
  // Down one side of her at a station, from the rail to the keel.
  const tall = Math.max(1, Math.round((Math.max(...stations.map((s) => s[2])) - rail) / PANEL));
  const ribs = stations.map(([x, half, high]) => [
    [half, high],
    ...Array.from({ length: tall + 1 }, (_, i) => [half * (0.99 - (0.09 * i) / tall), high - rail * 0.8 + ((0.35 - high + rail * 0.8) * i) / tall]),
    [half * 0.62, -draft * 0.6],
    [0, -draft],
  ].map(([z, y]) => ({ x, y, z })));
  const bands = [band, ...Array.from({ length: tall }, () => side), foot, foot];
  const across = Math.max(1, Math.round((Math.max(...stations.map((s) => s[1])) * 2) / PANEL));
  for (let i = 0; i + 1 < ribs.length; i++) {
    for (const s of [1, -1]) {
      for (let k = 0; k < bands.length; k++) {
        const at = (r: number, q: number): [number, number, number] => [ribs[r][q].x, ribs[r][q].y, ribs[r][q].z * s];
        f.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1), bands[k]);
      }
    }
    const d = (r: number, n: number): [number, number, number] => [stations[r][0], stations[r][2] - rail, stations[r][1] * 0.96 * ((2 * n) / across - 1)];
    for (let n = 0; n < across; n++) f.quad(d(i, n), d(i + 1, n), d(i + 1, n + 1), d(i, n + 1), deck);
  }
  // Her stern, closed off flat.
  const last = ribs[ribs.length - 1];
  for (let k = 0; k < bands.length; k++) {
    const p = (q: number, s: number): [number, number, number] => [last[q].x, last[q].y, last[q].z * s];
    f.quad(p(k, 1), p(k, -1), p(k + 1, -1), p(k + 1, 1), bands[k]);
  }
  return f.mesh();
}

/** A square sail hung from its yard and bellying forward, in a few flat panels. */
function sail(to: THREE.Object3D, colour: string, x: number, foot: number, high: number, wideFoot: number, wideHead: number): void {
  const f = new Faces();
  const c = new THREE.Color(colour);
  const shade = c.clone().multiplyScalar(0.9);
  const at = (u: number, v: number): [number, number, number] => {
    const wide = wideFoot + (wideHead - wideFoot) * v;
    return [x + Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.88)) * high * 0.2 * (1 - (2 * u - 1) ** 2 * 0.6), foot + high * v, (u - 0.5) * wide];
  };
  // Sewn from eight cloths across, each of six pieces, two shades of it in larger squares.
  for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) f.quad(at(i / 8, j / 6), at((i + 1) / 8, j / 6), at((i + 1) / 8, (j + 1) / 6), at(i / 8, (j + 1) / 6), ((i >> 1) + (j >> 1)) % 2 ? c : shade);
  const cloth = f.mesh(0.22);
  cloth.userData.sail = { x, foot, high, wide: wideFoot, colour } satisfies Sail;
  to.add(cloth);
}

/** A sail as it hangs from its mast: how far forward, the height of its foot, how deep and how wide it is. */
export interface Sail {
  x: number;
  foot: number;
  high: number;
  wide: number;
  colour: string;
}

/** The gun on a mount, standing on a deck at `y`, as one group that turns about the mount. */
function gun(to: THREE.Object3D, m: Mount, y: number): void {
  if (!m.standard) return;
  const g = buildGun(m.standard);
  g.position.set(m.x, y, m.y);
  g.rotation.y = -m.face;
  g.userData.mount = m;
  to.add(g);
}

/** A gun by itself, pointing along +x. */
export function buildGun(id: GunId): THREE.Group {
  const row: GunDef = GUNS[id];
  const g = new THREE.Group();
  const metal = id.startsWith('bronze') ? '#c8873a' : '#24282c';
  const barrel = (r: number, high: number, z: number, length = row.length) => {
    const b = add(g, new THREE.CylinderGeometry(r * 0.8, r, length, 7), paint(metal), length / 2, high, z);
    b.rotation.z = -Math.PI / 2;
  };
  if (row.type === 'turret') {
    post(g, '#6d767c', 1.5, 1.4, 0.5, 0, 0, 0, 10);
    const house = post(g, '#a4adb1', 1.75, 1.25, 1.5, -0.1, 0.5, 0, 6);
    house.rotation.y = Math.PI / 6;
    for (const z of row.barrels === 2 ? [-0.42, 0.42] : [0]) barrel(0.2, 1.3, z, row.length + 1.4);
    return g;
  }
  if (row.type === 'tube') {
    post(g, '#6d767c', 1.1, 1.1, 0.4, 1, 0, 0, 10);
    for (const z of [-0.4, 0.4]) barrel(0.34, 0.8, z);
    return g;
  }
  if (isBattery(row.type)) {
    // All that shows of it is in her side: for each cannon a dark port with its red lid up, and the muzzle run out. Its lower deck is at the foot.
    const decks = row.decks ?? 1;
    const abreast = row.barrels! / decks;
    for (let n = 0; n < row.barrels!; n++) {
      const port = new THREE.Group();
      const aside = ((n % abreast) - (abreast - 1) / 2) * row.gap!;
      port.position.set(row.length - barrelBack(row, aside), 0.5 + (decks - 1 - Math.floor(n / abreast)) * DECK_GAP, aside);
      // Round a bow each looks out its own way.
      if (row.round) port.rotation.y = -Math.asin(aside / row.round);
      box(port, '#120c0a', 0.12, 0.84, 0.84, 0, -0.42, 0);
      box(port, '#a92f27', 0.1, 0.8, 0.9, 0.36, 0.28, 0).rotation.z = -1.15;
      add(port, new THREE.CylinderGeometry(0.21, 0.27, 1.5, 8), paint(metal), 0.35, -0.04, 0).rotation.z = -Math.PI / 2;
      g.add(port);
    }
    return g;
  }
  if (row.lot === 'rpg') {
    // A launcher on a post: a tube open at both ends and flared behind, a shield, and the rocket's head out in front.
    post(g, '#24282c', 0.5, 0.2, 0.95, 0.5, 0, 0);
    const along = (colour: string, r0: number, r1: number, length: number, x: number) => {
      add(g, new THREE.CylinderGeometry(r1, r0, length, 8), paint(colour), x, 1.15, 0).rotation.z = -Math.PI / 2;
    };
    along('#5f6b3a', 0.2, 0.2, 2.2, 0.6);
    along('#24282c', 0.42, 0.2, 0.5, -0.7);
    along('#8a5a34', 0.25, 0.25, 0.7, 0.5);
    along('#b5452c', 0.2, 0.36, 0.35, 1.85);
    along('#b5452c', 0.36, 0.05, 0.75, 2.4);
    box(g, '#4c5630', 0.1, 0.9, 1.3, 1.15, 0.55, 0);
    return g;
  }
  box(g, '#5f4128', row.length * 0.7, 0.45, 0.9, row.length * 0.4, 0, 0);
  barrel(0.16 + row.size * 0.06, 0.65, 0, row.length + 0.7);
  return g;
}

/** A flag streaming aft from a staff. */
function flag(to: THREE.Object3D, colour: string, x: number, y: number, size: number): void {
  const f = new Faces();
  const c = new THREE.Color(colour);
  f.tri([x, y, 0], [x, y - size * 0.5, 0], [x - size * 1.6, y - size * 0.2, size * 0.25], c);
  to.add(f.mesh());
}

/** An empty mast standing at a place on her. */
function mastAt(ship: THREE.Group, x: number, y: number): THREE.Group {
  const mast = new THREE.Group();
  mast.position.set(x, y, 0);
  mast.userData.mast = true;
  mast.userData.spot = `mast${ship.children.filter((c) => c.userData.mast).length}`;
  ship.add(mast);
  return mast;
}

/** How high the deck of a ship with masts is amidships, for her beam, and how much more toward each end, `u` being parts of her length forward. */
const deckAmidships = (beam: number) => 0.7 + beam * 0.26;
const sheer = (u: number, high: number) => (u > 0 ? 2.6 : 3.4) * u * u * high * 0.75;
/** The destroyer's main deck, and her forecastle. */
const LOW = 2.4;
const FORE = 4.3;

/** How high the gun on a mount stands. */
export function gunHeight(id: ShipId, m: Mount): number {
  if (id === 'destroyer') return m.x > 13 ? FORE : LOW;
  // Her batteries are in her side: the upper ports of one are a little under her rail, and it is built up from the lower.
  if (id === 'galleass') return m.high === undefined ? railHigh(m.x) - 2.95 : m.high - 0.5;
  const { length, beam } = SHIPS[id].hull;
  const high = deckAmidships(beam);
  return high + sheer(m.x / length, high) + (id === 'reaver' ? 0.7 : 0.1);
}

/** Any ship with masts. Everything about her size follows from her row. */
function sailing(id: Exclude<ShipId, 'destroyer' | 'galleass'>): THREE.Group {
  const row = SHIPS[id];
  const L = row.hull.length;
  const B = row.hull.beam;
  const dark = id === 'reaver';
  const colours: HullPaint = dark
    ? { side: '#2b2729', band: '#8e2d24', foot: '#5e2620', deck: '#6b5a4c' }
    : { galleon: { side: '#7a4a2c', band: '#c29a52', foot: '#4a3226', deck: '#b8946a' }, brig: { side: '#4e6a6c', band: '#d8cfb4', foot: '#6a3a2c', deck: '#b8946a' }, sloop: { side: '#8c5538', band: '#e0d6bc', foot: '#4c3a30', deck: '#c3a077' }, cutter: { side: '#3f5566', band: '#d8cfb4', foot: '#6a3a2c', deck: '#c3a077' } }[id as Exclude<typeof id, 'reaver'>];
  const cloth = dark ? '#a8382c' : '#e9dfc6';
  const g = new THREE.Group();
  const high = deckAmidships(B);
  const rail = 0.8;
  // Her plan, as parts of her length and beam, and the rise of her deck toward each end.
  const plan: [number, number][] = [[0.5, 0.03], [0.46, 0.3], [0.38, 0.62], [0.26, 0.88], [0.1, 1], [-0.12, 1], [-0.3, 0.93], [-0.42, 0.8], [-0.5, 0.66]];
  const rise = (u: number) => sheer(u, high);
  const skin = hull(plan.map(([u, w]) => [u * L, (w * B) / 2, high + rail + rise(u)]), B * 0.3, rail, colours);
  // The line of her rail, for her planks to follow.
  skin.userData.sheer = (x: number) => high + rail + rise(x / L);
  g.add(skin);
  const deckAt = (x: number) => high + rise(x / L);

  // Aft: a raised quarterdeck with stern windows, taller on a bigger ship.
  const cabin = B * 0.2;
  const aft = -L * 0.41;
  box(g, colours.side, L * 0.17, cabin + 1, B * 0.68, aft, deckAt(aft) - 0.8, 0);
  box(g, colours.band, L * 0.18, 0.22, B * 0.72, aft, deckAt(aft) + cabin + 0.2, 0);
  for (const z of [-0.2, 0, 0.2]) add(g, new THREE.BoxGeometry(0.12, cabin * 0.55, B * 0.12), GLOW, -L * 0.5 + 0.0, deckAt(aft) + cabin * 0.45, z * B);
  // A stern lantern.
  post(g, '#3a2c20', 0.07, 0.07, 1.3, -L * 0.48, deckAt(aft) + cabin + 0.4, 0, 5);
  add(g, new THREE.OctahedronGeometry(0.42), GLOW, -L * 0.48, deckAt(aft) + cabin + 2, 0);
  // Hatches down the middle of her deck.
  for (const u of [0.14, -0.1]) box(g, '#6f5236', L * 0.07, 0.35, B * 0.26, u * L, deckAt(u * L), 0);

  // Bowsprit, or a ram on the reaver.
  if (dark) {
    const ram = add(g, new THREE.ConeGeometry(0.9, 6, 5), paint('#4b4f57'), L * 0.5 + 2, 1, 0);
    ram.rotation.z = -Math.PI / 2;
    for (const s of [-1, 1]) {
      const horn = add(g, new THREE.ConeGeometry(0.6, 5, 5), paint('#8e2d24'), -L * 0.52, deckAt(aft) + 2.6, s * B * 0.36);
      horn.rotation.set(s * 0.25, 0, 0.7);
    }
  } else {
    const spar = add(g, new THREE.CylinderGeometry(0.12, 0.26, L * 0.26, 6), paint('#6b4a2c'), L * 0.58, deckAt(L * 0.5) + 1.7, 0);
    spar.rotation.z = -Math.PI / 2 + 0.32;
  }

  const masts = [...row.sails.masts];
  for (const m of masts) {
    // Everything on a mast is one group about its foot, so that it can come down whole.
    const mast = mastAt(g, m.x, deckAt(m.x));
    const foot = 0;
    const tall = m.yard * 2.75;
    post(mast, '#6b4a2c', 0.18 + B * 0.025, 0.12, tall, 0, foot, 0, 7);
    const course = { y: foot + tall * 0.17, high: tall * 0.38, foot: m.yard * 1.8, head: m.yard * 1.6 };
    const top = { y: foot + tall * 0.6, high: tall * 0.3, foot: m.yard * 1.45, head: m.yard * 1.05 };
    for (const s of [course, top]) {
      sail(mast, cloth, 0.35, s.y, s.high, s.foot, s.head);
      const yard = add(mast, new THREE.CylinderGeometry(0.11, 0.11, s.head * 1.12, 5), paint('#4f3621'), 0.25, s.y + s.high, 0);
      yard.rotation.x = Math.PI / 2;
    }
    flag(mast, dark ? '#d8a63c' : '#b23c2e', 0, foot + tall, 1.1 + B * 0.1);
  }
  for (const m of row.guns.mounts as Mount[]) {
    if (dark) post(g, '#3a3436', 1.05, 1.3, high + rail, m.x, 0.3, Math.sign(m.y) * (B / 2 - 0.1), 8);
    gun(g, m, gunHeight(id, m));
  }
  return g;
}

/** The destroyer: a high forecastle, a bridge, two funnels, and her turrets fore and aft. */
function destroyer(): THREE.Group {
  const g = new THREE.Group();
  const rail = 0.12;
  const colours: HullPaint = { side: '#717c82', band: '#8d989d', foot: '#7a3328', deck: '#8b8478' };
  const aft: Station[] = [[13.6, 3.1, LOW], [9, 3.4, LOW], [4, 3.5, LOW], [-8, 3.5, LOW], [-15, 3.35, LOW], [-21, 3, LOW], [-25, 2.5, LOW + 0.1], [-27.2, 1.9, LOW + 0.15], [-28, 1, LOW + 0.2]];
  const fore: Station[] = [[28.6, 0.05, FORE + 1], [26.5, 0.65, FORE + 0.7], [24, 1.35, FORE + 0.5], [21, 2.05, FORE + 0.25], [17.5, 2.7, FORE + 0.1], [13.5, 3.1, FORE]];
  g.add(hull(fore, 1.9, rail, colours), hull(aft, 1.9, rail, colours));

  // The bridge: a house, a wheelhouse with lit windows, and wings out to each side.
  box(g, '#a4adb1', 6.4, 2.6, 4.6, 10.2, LOW, 0);
  const house = new THREE.Group();
  house.userData.spot = 'house0';
  g.add(house);
  box(house, '#b9c1c3', 4.4, 2.2, 3.6, 10.4, LOW + 2.6, 0);
  add(house, new THREE.BoxGeometry(4.5, 0.7, 3.7), GLOW, 10.4, LOW + 4, 0);
  box(house, '#7a3328', 5, 0.25, 4.2, 10.4, LOW + 4.8, 0);
  box(g, '#a4adb1', 1.8, 0.9, 7, 9.4, LOW + 2.6, 0);
  // Her mast, with its yard, crow's nest and lamp.
  const mast = mastAt(g, 6.6, LOW);
  post(mast, '#4d565c', 0.2, 0.1, 13, 0, 0, 0, 6);
  box(mast, '#4d565c', 0.16, 0.16, 5.6, 0, 9.4, 0);
  post(mast, '#8d989d', 0.55, 0.7, 0.9, 0, 7, 0, 7);
  add(mast, new THREE.OctahedronGeometry(0.4), GLOW, 0, 13.2, 0);
  flag(mast, '#2f6fd6', 0, 12.4, 1.7);

  for (const x of [3.6, -7.6]) {
    box(g, '#98a2a6', 4.6, 1.1, 2.9, x, LOW, 0);
    // Everything of a funnel is put in one group, so that it can go whole.
    const funnel = new THREE.Group();
    funnel.userData.spot = `funnel${x > 0 ? 0 : 1}`;
    g.add(funnel);
    for (const [colour, from, high] of [['#7d888d', 1.1, 3.5], ['#a5402f', 4.6, 0.8], ['#24282c', 5.4, 0.7]] as const) {
      const f = post(funnel, colour, 1.35, 1.3, high, x - from * 0.09, LOW + from, 0, 10);
      f.scale.z = 0.72;
    }
  }
  // Her boats, an after house, and a staff at the stern.
  for (const s of [-1, 1]) {
    for (const x of [-12, 0.4]) {
      if (x > 0 && s < 0) continue;
      const boat = add(g, new THREE.CylinderGeometry(0.75, 0.45, 4, 6, 1), paint('#e4ddc8'), x, LOW + 1.15, s * 2.3);
      boat.rotation.z = Math.PI / 2;
      boat.scale.z = 0.8;
    }
  }
  box(g, '#a4adb1', 3.2, 1.8, 2.6, -12.4, LOW, 0);
  post(g, '#4d565c', 0.08, 0.06, 3, -27, LOW, 0, 5);
  flag(g, '#2f6fd6', -27, LOW + 3, 1.4);
  for (const m of SHIPS.destroyer.guns.mounts as Mount[]) gun(g, m, gunHeight('destroyer', m));
  return g;
}

/** A ship of one of the game's kinds. */
export function buildShip(id: ShipId): THREE.Group {
  if (id === 'destroyer') return destroyer();
  if (id !== 'galleass') return sailing(id);
  const g = galleass();
  for (const m of SHIPS.galleass.guns.mounts) gun(g, m, gunHeight(id, m));
  return g;
}
