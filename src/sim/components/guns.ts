// Guns: a ship's two broadsides.

export interface GunsDef {
  /** Where the guns stand along each side, in metres forward of midships, bow first. */
  at: number[];
  /** Seconds to load a broadside again. */
  reload: number;
}
