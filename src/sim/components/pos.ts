// Position: where an entity is in the world, in metres. x runs east and y south.

export interface Pos {
  x: number;
  y: number;
}

/** Move it by this much. */
export function shift(pos: Pos, dx: number, dy: number): void {
  pos.x += dx;
  pos.y += dy;
}
