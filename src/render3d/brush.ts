import * as THREE from 'three';
import type { ShipStyle } from '../flags.ts';
import { colour } from './batches.ts';
import type { Batches } from './batches.ts';
import { plain } from './parts.ts';

// What a 3D painter is handed: the shapes to put down, where the camera is, and the time. Places are given as the world has them, x
// and y on the map and then how high.

export const BALL = plain(new THREE.IcosahedronGeometry(1, 1));
export const CUBE = plain(new THREE.BoxGeometry(1, 1, 1));
/** A post one metre high standing on its foot, and one that comes to a point. */
export const POST = plain(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0));
export const CONE = plain(new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0));
export const LUMP = plain(new THREE.DodecahedronGeometry(1));
/** A flat ring one metre across its outside from the middle. */
export const RING = plain(new THREE.RingGeometry(0.86, 1, 28).rotateX(-Math.PI / 2));

const place = new THREE.Object3D();
place.rotation.order = 'YXZ';

/** A place, a heading and a size as one matrix. `pitch` tips the front up, and `roll` leans it to the right. */
export function matrix(x: number, y: number, high: number, heading = 0, size: [number, number, number] | number = 1, pitch = 0, roll = 0): THREE.Matrix4 {
  place.position.set(x, high, y);
  place.rotation.set(roll, -heading, pitch);
  if (typeof size === 'number') place.scale.setScalar(size);
  else place.scale.set(...size);
  place.updateMatrix();
  return place.matrix;
}

export interface Brush {
  batches: Batches;
  /** The time in the world, in seconds, for whatever sways or turns. */
  t: number;
  /** Where the camera looks from, on the map. */
  x: number;
  y: number;
  /** How ships are drawn. */
  ships: ShipStyle;
}

/** Is something near enough to be worth drawing? */
export const near = (b: Brush, at: { x: number; y: number }, within: number) => Math.hypot(at.x - b.x, at.y - b.y) < within;

/** Parts put down in the frame of something that stands somewhere and faces some way: `x` ahead of it, `y` to its right. */
export function within(b: Brush, base: THREE.Matrix4) {
  const frame = base.clone();
  const at = new THREE.Matrix4();
  return (shape: THREE.BufferGeometry, tint: string, x: number, y: number, high: number, size: [number, number, number] | number, heading = 0, pitch = 0, roll = 0) =>
    b.batches.put(shape, at.multiplyMatrices(frame, matrix(x, y, high, heading, size, pitch, roll)), colour(tint));
}
