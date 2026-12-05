// Motion: how fast an entity is moving, in metres a second. What moves it, and what slows
// it, is for other components to say (see drift.ts and sails.ts).

export interface Motion {
  vx: number;
  vy: number;
}

/** How fast it is going, whichever way. */
export function speed(motion: Motion): number {
  return Math.hypot(motion.vx, motion.vy);
}

/** Set it going at this speed. */
export function drive(motion: Motion, vx: number, vy: number): void {
  motion.vx = vx;
  motion.vy = vy;
}

/** Add this much to its speed. */
export function push(motion: Motion, dvx: number, dvy: number): void {
  motion.vx += dvx;
  motion.vy += dvy;
}

/** Keep this fraction of its speed, in the same direction. */
export function slow(motion: Motion, keep: number): void {
  motion.vx *= keep;
  motion.vy *= keep;
}
