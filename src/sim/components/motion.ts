// Motion: how fast an entity is moving, in metres a second. What moves it, and what slows
// it, is for other components to say (see drift.ts).

export interface Motion {
  vx: number;
  vy: number;
}

/** Keep this fraction of its speed, in the same direction. */
export function slow(motion: Motion, keep: number): void {
  motion.vx *= keep;
  motion.vy *= keep;
}
