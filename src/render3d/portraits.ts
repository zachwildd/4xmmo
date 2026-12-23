import * as THREE from 'three';
import { createShip } from '../sim/components/hull.ts';
import type { Game } from '../sim/game.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import type { GunId } from '../sim/kinds/guns.ts';
import { SHIPS } from '../sim/kinds/ships.ts';
import type { ShipStyle } from '../flags.ts';
import { Batches, materialOf } from './batches.ts';
import { add, box, paint, post } from './parts.ts';
import { CLOTH, gunShape, paintShip, styleNow } from './ship.ts';
import type { ShipId } from './ships.ts';

// Pictures of ships and of what is fitted to them, for the HUD. Each is taken once of the same
// model the game draws, so a picture is never out of date and a new ship has one from the start.

/** What a picture can be of: a kind of ship, a gun, or one of these. */
export type Picture = ShipId | GunId | 'sails' | 'wheel' | 'propeller';

const WIDE = 600;
const HIGH = 340;
const SKY = '#f2cf9a';
const SEA = '#2f7185';
const taken = new Map<string, string>();
let studio: { renderer: THREE.WebGLRenderer; lights: THREE.Object3D[] } | null = null;

function open() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(WIDE, HIGH);
  const sun = new THREE.DirectionalLight('#ffe2b0', 3.4);
  sun.position.set(3, 4, 5);
  return { renderer, lights: [sun, new THREE.HemisphereLight('#dcebf5', '#8a6a4a', 1.9)] };
}

/** A picture, as an address an <img> can show. `ships` is how ships and guns are drawn. */
export function portrait(of: Picture, ships: ShipStyle = 'low-poly'): string {
  const style = styleNow(ships);
  const name = `${style} ${of}`;
  let url = taken.get(name);
  if (url) return url;
  studio ??= open();
  const scene = new THREE.Scene();
  scene.add(...studio.lights);
  const thing = of in SHIPS ? shipModel(of as ShipId, style) : of in GUNS ? gunModel(of as GunId, style) : MADE[of as keyof typeof MADE]();
  scene.add(thing);
  thing.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(28, WIDE / HIGH, 0.1, 4000);
  if (of in SHIPS) {
    // She lies in the evening sun, seen from low on the water. What of her is under it does not count towards the size of the picture.
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, 60, 900);
    const sea = new THREE.Mesh(new THREE.CircleGeometry(3000, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: SEA }));
    scene.add(sea);
    frame(camera, corners(thing).filter((p) => p.y > -0.5), new THREE.Vector3(0.75, 0.11, 1), 0.86);
  } else frame(camera, corners(thing), of in GUNS ? new THREE.Vector3(0.7, 0.45, 1) : new THREE.Vector3(0.35, 0.15, 1), 0.94);
  studio.renderer.render(scene, camera);
  url = studio.renderer.domElement.toDataURL('image/png');
  taken.set(name, url);
  return url;
}

/** Every corner of every face of a model, where it stands. */
function corners(thing: THREE.Object3D): THREE.Vector3[] {
  const all: THREE.Vector3[] = [];
  const one = new THREE.Matrix4();
  thing.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const at = o.geometry.attributes.position;
    // The game draws many of one shape at once, each with a place of its own.
    const copies = o instanceof THREE.InstancedMesh ? o.count : 1;
    for (let n = 0; n < copies; n++) {
      if (o instanceof THREE.InstancedMesh) o.getMatrixAt(n, one);
      else one.identity();
      one.premultiply(o.matrixWorld);
      for (let i = 0; i < at.count; i++) all.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(one));
    }
  });
  return all;
}

/** Stand the camera off in a direction, so that these points are in the middle of the picture and take up `fill` of it. */
function frame(camera: THREE.PerspectiveCamera, points: THREE.Vector3[], from: THREE.Vector3, fill: number): void {
  from.normalize();
  const bounds = new THREE.Box3().setFromPoints(points);
  const middle = bounds.getCenter(new THREE.Vector3());
  let far = bounds.getSize(new THREE.Vector3()).length() * 2;
  const up = Math.tan((camera.fov * Math.PI) / 360);
  // Each go puts right most of what is left wrong: things nearer the camera look bigger, so it is not exact at once.
  for (let go = 0; go < 10; go++) {
    camera.position.copy(middle).addScaledVector(from, far);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    const seen = new THREE.Box3().setFromPoints(points.map((p) => p.clone().project(camera)));
    const [x, y] = [(seen.max.x + seen.min.x) / 2, (seen.max.y + seen.min.y) / 2];
    middle.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), x * far * up * camera.aspect);
    middle.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), y * far * up);
    far *= Math.max(seen.max.x - seen.min.x, seen.max.y - seen.min.y) / 2 / fill;
  }
}

/** A new ship of a kind under full sail, painted as the game paints her. */
function shipModel(id: ShipId, ships: ShipStyle): THREE.Object3D {
  const ship = createShip({ entities: [], nextId: -1 } as unknown as Game, id, 0, 0);
  ship.heading = 0;
  ship.sails.set = 1;
  const batches = new Batches();
  batches.begin(0, 0, 1000);
  paintShip({ batches, t: 0, x: 0, y: 0, ships }, ship, 'mine', 0);
  batches.end();
  return batches.group;
}

/** A gun by itself, as it is drawn on a ship. */
function gunModel(id: GunId, ships: ShipStyle): THREE.Object3D {
  const shape = gunShape(id, ships);
  return new THREE.Mesh(shape, materialOf(shape));
}

const MADE = {
  sails: () => {
    const g = new THREE.Group();
    post(g, '#6b4426', 0.09, 0.13, 3.1, 0, 0, 0);
    for (const [foot, high, wide] of [[0.35, 1.35, 2.7], [1.8, 1, 2.1]]) {
      const cloth = add(g, CLOTH, new THREE.MeshLambertMaterial({ vertexColors: true, color: '#fff3d6', side: THREE.DoubleSide }), 0.1, foot + high, 0);
      cloth.scale.set(high, high, wide);
      box(g, '#53331c', 0.1, 0.1, wide * 1.08, 0.08, foot + high, 0);
    }
    g.rotation.y = -Math.PI / 2 + 0.5;
    return g;
  },
  wheel: () => {
    const g = new THREE.Group();
    add(g, new THREE.TorusGeometry(1, 0.1, 6, 24), paint('#7a4a26'), 0, 0, 0);
    add(g, new THREE.TorusGeometry(0.86, 0.04, 6, 24), paint('#d9a441'), 0, 0, 0.05);
    for (let i = 0; i < 8; i++) {
      const spoke = new THREE.Group();
      post(spoke, '#8a5630', 0.05, 0.06, 1.42, 0, 0, 0);
      spoke.rotation.z = (i * Math.PI) / 4 + 0.2;
      g.add(spoke);
    }
    add(g, new THREE.CylinderGeometry(0.24, 0.24, 0.24, 12).rotateX(Math.PI / 2), paint('#d9a441'), 0, 0, 0);
    return g;
  },
  propeller: () => {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Group();
      const leaf = add(blade, new THREE.SphereGeometry(0.5, 10, 8).scale(0.72, 1.05, 0.09), paint('#c98a3a'), 0, 0.62, 0);
      leaf.rotation.y = 0.6;
      blade.rotation.z = (i * Math.PI) / 2 + 0.35;
      g.add(blade);
    }
    add(g, new THREE.CylinderGeometry(0.2, 0.26, 0.6, 10).rotateX(Math.PI / 2), paint('#8d5a24'), 0, 0, 0.05);
    return g;
  },
};
