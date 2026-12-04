// Heading: which way an entity faces, in radians. 0 is east, and it turns clockwise on screen.

export type Heading = number;

/** Turn it to face this way. */
export function face(entity: { heading?: Heading }, angle: number): void {
  entity.heading = angle;
}
