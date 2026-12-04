export interface Camera {
  x: number;
  y: number;
  /** Pixels per metre. */
  zoom: number;
}

/**
 * What the scene hands every painter: the canvas (already in world space, so
 * painters draw in metres), the game time, and the part of the world on screen.
 */
export interface Frame {
  ctx: CanvasRenderingContext2D;
  /** Game time in seconds, for anything that moves on its own. */
  t: number;
  /** Pixels per metre, for marks that must stay a readable size on screen. */
  zoom: number;
  /** The edges of the view, in world metres. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Is a point on screen, or within `margin` metres of it? */
export function visible(f: Frame, x: number, y: number, margin: number): boolean {
  return x > f.x0 - margin && x < f.x1 + margin && y > f.y0 - margin && y < f.y1 + margin;
}
