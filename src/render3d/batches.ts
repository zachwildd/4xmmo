import * as THREE from 'three';
import { SOFT, SOLID } from './parts.ts';
import { shipMaterials } from './shipMaterial.ts';
import type { Sort } from './shipMaterial.ts';

// Everything in the 3D view but the land, the sea and the sky is put down afresh each
// frame: a painter says "this shape, here, this colour". All the puttings of one
// shape are drawn together in one go, however many there are, which is what keeps a hundred
// ships cheap. A shape not put down for a while is let go.

interface Batch {
  mesh: THREE.InstancedMesh;
  fade: THREE.InstancedBufferAttribute | null;
  count: number;
  idle: number;
}

const WHITE = new THREE.Color('#ffffff');
/** Frames a shape is kept after it was last wanted. */
const KEEP = 240;
const colours = new Map<string, THREE.Color>();
/** The colour a name stands for, worked out once. */
export function colour(name: string): THREE.Color {
  let c = colours.get(name);
  if (!c) colours.set(name, (c = new THREE.Color(name)));
  return c;
}

/** What a shape is drawn with: SOLID, or for one from `dress` in dress.ts, the ship material of each of its groups. */
export function materialOf(shape: THREE.BufferGeometry): THREE.Material | THREE.Material[] {
  const sorts = shape.userData.sorts as Sort[] | undefined;
  return sorts ? sorts.map((sort) => shipMaterials()[sort]) : SOLID;
}

export class Batches {
  readonly group = new THREE.Group();
  private solid = new Map<THREE.BufferGeometry, Batch>();
  /** What is too far off for its shadow to be seen, so that none is worked out for it. */
  private far = new Map<THREE.BufferGeometry, Batch>();
  private from = { x: 0, y: 0, shaded: 0 };
  private soft = new Map<THREE.BufferGeometry, Batch>();

  /** Put a shape down. `tint` multiplies its own colours. */
  put(shape: THREE.BufferGeometry, at: THREE.Matrix4, tint: THREE.Color = WHITE): void {
    // The last column of a matrix is where it puts things.
    const [x, y] = [at.elements[12], at.elements[14]];
    const near = Math.hypot(x - this.from.x, y - this.from.y) < this.from.shaded;
    const b = this.next(near ? this.solid : this.far, shape, false);
    b.mesh.setMatrixAt(b.count, at);
    b.mesh.setColorAt(b.count++, tint);
  }

  /** Put down something that can be seen through: smoke, a ring on the water. `alpha` is how solid it is, 0 to 1. */
  putSoft(shape: THREE.BufferGeometry, at: THREE.Matrix4, tint: THREE.Color, alpha: number): void {
    const b = this.next(this.soft, shape, true);
    b.mesh.setMatrixAt(b.count, at);
    b.mesh.setColorAt(b.count, tint);
    b.fade!.setX(b.count++, alpha);
  }

  private next(kept: Map<THREE.BufferGeometry, Batch>, shape: THREE.BufferGeometry, soft: boolean): Batch {
    const b = kept.get(shape);
    if (b && b.count < b.mesh.instanceMatrix.count) return b;
    // Twice the room, with what has been put down so far this frame carried over.
    const room = b ? b.mesh.instanceMatrix.count * 2 : 4;
    const mesh = new THREE.InstancedMesh(soft ? shape.clone() : shape, soft ? SOFT : materialOf(shape), room);
    mesh.setColorAt(0, WHITE);
    mesh.frustumCulled = false;
    mesh.castShadow = kept === this.solid;
    mesh.receiveShadow = !soft;
    let fade: THREE.InstancedBufferAttribute | null = null;
    if (soft) mesh.geometry.setAttribute('fade', (fade = new THREE.InstancedBufferAttribute(new Float32Array(room), 1)));
    if (b) {
      (mesh.instanceMatrix.array as Float32Array).set(b.mesh.instanceMatrix.array);
      (mesh.instanceColor!.array as Float32Array).set(b.mesh.instanceColor!.array);
      fade?.array.set(b.fade!.array);
      this.drop(b);
    }
    this.group.add(mesh);
    const made = { mesh, fade, count: b?.count ?? 0, idle: 0 };
    kept.set(shape, made);
    return made;
  }

  private drop(b: Batch): void {
    this.group.remove(b.mesh);
    b.mesh.dispose();
    if (b.fade) b.mesh.geometry.dispose();
  }

  /** Before a frame's painting. Shadows are cast by what is within `shaded` metres of a place on the map. */
  begin(x: number, y: number, shaded: number): void {
    this.from = { x, y, shaded };
    for (const kept of [this.solid, this.far, this.soft]) for (const b of kept.values()) b.count = 0;
  }

  /** After it: hand over what was put down. */
  end(): void {
    for (const kept of [this.solid, this.far, this.soft]) for (const [shape, b] of kept) {
      b.mesh.count = b.count;
      b.mesh.visible = b.count > 0;
      b.idle = b.count ? 0 : b.idle + 1;
      if (b.idle > KEEP) { this.drop(b); kept.delete(shape); continue; }
      b.mesh.instanceMatrix.needsUpdate = b.mesh.instanceColor!.needsUpdate = true;
      if (b.fade) b.fade.needsUpdate = true;
    }
  }
}
