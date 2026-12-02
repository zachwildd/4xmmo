export interface Wind {
  /** Direction the wind blows TOWARD, radians (0 = east, clockwise on screen). */
  dir: number;
  /** Speed in m/s. */
  speed: number;
}

/** Global wind as a pure function of sim time: slowly veers and gusts. */
export function windAt(t: number): Wind {
  return {
    dir: -0.6 + 0.5 * Math.sin(t * 0.02) + 0.2 * Math.sin(t * 0.071 + 1.3),
    speed: 9 + 1.5 * Math.sin(t * 0.05 + 2),
  };
}
