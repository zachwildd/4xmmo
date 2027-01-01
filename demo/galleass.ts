import * as THREE from 'three';
import { eyeOf, FIELD, NORTH, TILT_MAX, TILT_MIN } from '../src/camera.ts';
import type { Camera } from '../src/camera.ts';
import { dress } from '../src/render3d/dress.ts';
import { meshesIn, seeded } from '../src/render3d/parts.ts';
import { Sea } from '../src/render3d/sea.ts';
import { shipMaterials } from '../src/render3d/shipMaterial.ts';
import type { Sort } from '../src/render3d/shipMaterial.ts';
import { buildGun, buildShip } from '../src/render3d/ships.ts';
import type { ShipId } from '../src/render3d/ships.ts';
import { lightAt, Sky } from '../src/render3d/sky.ts';
import type { Mount } from '../src/sim/components/guns.ts';

// The galleass, to see her from where a player would without a server, in both styles. She is
// built by src/render3d/galleass.ts, as in the game. The sea, the sky and the camera are the game's too.
// The planks laid on her in the first style are only here, and are not in the game.
// The address can set the view, for taking pictures: ?turn=-1.5&tilt=0.5&zoom=7&better&slots&fleet&flat&plain&plaindeck&look=realistic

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

/** She as the game builds her, with bronze batteries if `better`, and a frame round what is one slot if `slots`. */
function galleass(better: boolean, slots: boolean, wood: boolean, deckWood: boolean, maps: boolean): THREE.Group {
  const g = buildShip('galleass');
  for (const gun of g.children.filter((c) => c.userData.mount)) {
    if (better) gun.clear().add(buildGun((gun.userData.mount as Mount).type === 'bow' ? 'bronze-bow-battery' : 'bronze-battery'));
    if (slots) {
      const box = new THREE.Box3().setFromObject(gun).expandByScalar(0.3);
      const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(...box.getSize(new THREE.Vector3()).toArray())), new THREE.LineBasicMaterial({ color: '#fff2a8' }));
      box.getCenter(frame.position);
      g.add(frame);
    }
  }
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
