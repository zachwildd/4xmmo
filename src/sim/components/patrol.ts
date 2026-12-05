// Patrol: how a ship sails when nobody owns her and she sails herself.

/** How she behaves: changing course often, running from anyone who comes close, or holding a course for a long while. */
export type Behaviour = 'wander' | 'flee' | 'steady';

export interface PatrolDef {
  behaviour: Behaviour;
  /** How likely this kind is to be the next to arrive, against the others. */
  weight: number;
  /** How many crates one carries when she arrives: the least and the most. A crate of bulk goods takes 50 of her storage. */
  cargo: [number, number];
}
