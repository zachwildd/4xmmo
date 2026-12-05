// Footprint: the ground something built on land takes up. It is only numbers.

export interface FootprintDef {
  /** How wide and how deep it is, in metres. */
  size: [number, number];
  /** Nothing else may be built within this of its middle. */
  radius: number;
}
