import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLOW } from './parts.ts';
import { SURFACES } from './shipMaterial.ts';
import type { Sort } from './shipMaterial.ts';

// Making a ship ready for the realistic style. She is built as she always is, of plain coloured
// pieces, and this works out from the colour of each what it is made of, and which way its grain
// runs. Her shape is the same but for its edges, which are rounded by the light where they are shallow.

const hex = (name: string) => new THREE.Color(name).getHex();
const named = (...names: string[]) => new Set(names.map(hex));

/** Colours that are paint, and so lie over the wood. Any colour not in one of these lists is bare wood, and says only how dark it is. */
const PAINTS = named('#a92f27', '#cfa548', '#6d8792', '#b9a267', '#a37a2c', '#e4ddc8', '#2b2729', '#8e2d24', '#5e2620', '#c29a52', '#4e6a6c', '#d8cfb4', '#6a3a2c', '#e0d6bc', '#3f5566');
/** Bare metal. */
const METALS = named('#24282c', '#c8873a', '#4b4f57');
/** Painted steel: the destroyer, and what is bolted to a wooden ship. */
const STEELS = named('#717c82', '#8d989d', '#7a3328', '#8b8478', '#a4adb1', '#b9c1c3', '#98a2a6', '#6d767c', '#7d888d', '#4d565c', '#a5402f', '#3a3436', '#5f6b3a', '#4c5630', '#b5452c');
const ROPE = hex('#d3bd8c');
const IRON = hex('#24282c');

/** Bare wood that is neither darker nor paler than its picture. */
const BARE = { hull: '#7b4a2b', timber: '#7b4a2b', deck: '#b98f5c' };
const WINDOW = new THREE.Color('#2b2a22');
const WHITE = new THREE.Color('#ffffff');

const bright = (c: THREE.Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;

/**
 * Which ways a picture's right and up point on a face, as directions on the ship. The bumps in a
 * normal map are read against these, and three.js turns them with the ship into the world, so a
 * bump is lit from the side the sun is really on whichever way she heads.
 */
function directions(at: THREE.Vector3[], uv: THREE.Vector2[]): [THREE.Vector3, THREE.Vector3] {
  const [a, b] = [at[1].clone().sub(at[0]), at[2].clone().sub(at[0])];
  const [p, q] = [uv[1].clone().sub(uv[0]), uv[2].clone().sub(uv[0])];
  const area = Math.sign(p.x * q.y - q.x * p.y) || 1;
  return [a.clone().multiplyScalar(q.y * area).addScaledVector(b, -p.y * area), b.clone().multiplyScalar(p.x * area).addScaledVector(a, -q.x * area)];
}

/**
 * Pieces put together into one shape, as `join` in parts.ts does it, but for the realistic style:
 * in one group for each surface, whose names are in `userData.sorts`, in the same order.
 *
 * What a piece may say of itself in its `userData`: `sheer`, the height along her of the line her
 * planks run beside; `cloth`, 'sail' or 'flag', with `canvas` the colour of a sail if whoever draws
 * it will not tint it; and `metal`, for a piece that is bare metal whatever its colour.
 */
export function dress(pieces: THREE.Mesh[], within: THREE.Object3D): THREE.BufferGeometry {
  const parts = new Map<Sort, Record<'position' | 'normal' | 'color' | 'paint' | 'uv' | 'tangent', number[]>>();
  within.updateMatrixWorld(true);
  const back = within.matrixWorld.clone().invert();
  for (const m of pieces) {
    const { sheer, cloth, canvas, metal } = m.userData as { sheer?: (x: number) => number; cloth?: 'sail' | 'flag'; canvas?: string; metal?: boolean };
    const g = toCreasedNormals(m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(), cloth ? 1.5 : 0.62);
    const { position: at, normal, color: tint, was } = g.attributes;
    const placing = back.clone().multiply(m.matrixWorld);
    const turn = new THREE.Matrix3().getNormalMatrix(placing);
    const size = new THREE.Box3().setFromBufferAttribute(at as THREE.BufferAttribute).getSize(new THREE.Vector3()).toArray();
    const corner = [0, 1, 2].map(() => new THREE.Vector3());
    const flat = new THREE.Vector3();
    const colour = new THREE.Color();
    for (let i = 0; i < at.count; i += 3) {
      corner.forEach((v, k) => v.fromBufferAttribute(at, i + k));
      THREE.Triangle.getNormal(corner[0], corner[1], corner[2], flat);
      // A scorched piece keeps the colour it had, which says what it is, beside the one it has now.
      const from = was ?? tint;
      if (from) colour.setRGB(from.getX(i), from.getY(i), from.getZ(i)); else colour.copy((m.material as THREE.MeshLambertMaterial).color);
      const name = colour.getHex();
      const deck = Math.abs(flat.y) > 0.8 && corner[0].y > 0.5;
      const sort: Sort = m.material === GLOW ? 'glass' : cloth || name === ROPE ? 'cloth' : metal || METALS.has(name) ? 'metal' : STEELS.has(name) ? 'steel' : sheer ? (deck ? 'deck' : 'hull') : 'timber';
      const wood = sort === 'hull' || sort === 'deck' || sort === 'timber';
      const painted = sort === 'cloth' ? cloth !== 'sail' : wood && PAINTS.has(name);
      const shown = sort === 'glass' ? WINDOW.clone()
        : cloth === 'sail' ? (canvas ? new THREE.Color(canvas) : WHITE.clone())
        : wood && !painted ? new THREE.Color().setScalar(Math.min(1.7, Math.max(0.12, bright(colour) / bright(new THREE.Color(BARE[sort])))))
        : colour.clone().multiplyScalar(name === IRON ? 3.5 : 1);
      if (was) shown.multiplyScalar(bright(new THREE.Color(tint.getX(i), tint.getY(i), tint.getZ(i))) / Math.max(0.001, bright(colour)));

      // The grain runs the long way of each piece, and along her sides it follows the sheer. Cloth hangs upright.
      const facing = [flat.x, flat.y, flat.z].map(Math.abs);
      const out = facing.indexOf(Math.max(...facing));
      const [u, v] = cloth ? [size[0] > size[2] ? 0 : 2, 1] : [0, 1, 2].filter((axis) => axis !== out).sort((a, b) => size[b] - size[a]);
      const tile = metal ? 3 : SURFACES[sort].tile;
      const uv = corner.map((p) => {
        if (!sheer) return new THREE.Vector2(p.getComponent(u), p.getComponent(v)).divideScalar(tile);
        if (deck) return new THREE.Vector2(p.x, p.z).divideScalar(tile);
        // Across the flat of her stern the planks lie level.
        return new THREE.Vector2(p.x - Math.abs(p.z), Math.abs(flat.z) < 0.3 ? p.y : p.y - sheer(p.x)).divideScalar(tile);
      });
      const placed = corner.map((p) => p.clone().applyMatrix4(placing));
      const [right, up] = directions(placed, uv);

      let part = parts.get(sort);
      if (!part) parts.set(sort, (part = { position: [], normal: [], color: [], paint: [], uv: [], tangent: [] }));
      for (let k = 0; k < 3; k++) {
        const n = new THREE.Vector3().fromBufferAttribute(normal, i + k).applyMatrix3(turn).normalize();
        const t = right.clone().addScaledVector(n, -right.dot(n)).normalize();
        part.position.push(placed[k].x, placed[k].y, placed[k].z);
        part.normal.push(n.x, n.y, n.z);
        part.color.push(shown.r, shown.g, shown.b);
        part.paint.push(painted ? 1 : 0);
        part.uv.push(uv[k].x, uv[k].y);
        part.tangent.push(t.x, t.y, t.z, n.clone().cross(t).dot(up) < 0 ? -1 : 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  const all = [...parts.values()];
  for (const [name, wide] of [['position', 3], ['normal', 3], ['color', 3], ['paint', 1], ['uv', 2], ['tangent', 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(all.flatMap((p) => p[name]), wide));
  let start = 0;
  all.forEach((p, i) => { g.addGroup(start, p.paint.length, i); start += p.paint.length; });
  g.userData.sorts = [...parts.keys()];
  return g;
}
