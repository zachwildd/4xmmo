import { PACK_CAPACITY } from '../items.ts';
import type { KindDef } from '../kinds.ts';

// Who walks about: for now, only the players themselves.

export const PEOPLE = {
  /** A player's own body. What they carry on them is tiny next to a ship's hold. */
  person: {
    name: 'Person',
    family: 'person',
    health: { max: 100 },
    body: { radius: 0.6 },
    storage: { capacity: PACK_CAPACITY },
  },
} satisfies Record<string, KindDef>;
