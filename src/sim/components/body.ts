// Body: the room an entity takes up, as a circle seen from above. It is only numbers.

export interface BodyDef {
  /** Metres from its middle to its edge. */
  radius: number;
  /**
   * It is on the wing. It goes over water as freely as over land, and passes over
   * whatever is on the ground.
   */
  flies?: boolean;
}
