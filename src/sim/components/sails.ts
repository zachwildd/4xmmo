// Sails: what moves a ship, and how handily.

export interface SailsDef {
  /** Top speed, as a multiple of a brig's. */
  speed: number;
  /** How quickly she gains speed, as a multiple of a brig's. */
  accel: number;
  /** How quickly she turns, as a multiple of a brig's. */
  turn: number;
  /** Where each mast stands, in metres forward of midships, and half the width of its yard. */
  masts: { x: number; yard: number }[];
}
