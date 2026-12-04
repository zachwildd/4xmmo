// Position: where an entity is in the world, in metres. x runs east and y south.

export interface Pos {
  x: number;
  y: number;
}

/** Put it here. */
export function place(pos: Pos, x: number, y: number): void {
  pos.x = x;
  pos.y = y;
}

/** Move it by this much. */
export function shift(pos: Pos, dx: number, dy: number): void {
  pos.x += dx;
  pos.y += dy;
}
