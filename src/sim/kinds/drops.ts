import type { KindDef } from '../kinds.ts';

// What lies loose in the world, waiting to be picked up.

export const DROPS = {
  /** A bundle of goods, floating in the sea or lying on the ground: cargo from a wreck, what a creature left, what did not fit. */
  drop: {
    name: 'Loose goods',
    family: 'drop',
    drift: { drag: 0.8 },
    stack: { life: 300, settle: 0.8, bundle: 6 },
  },
} satisfies Record<string, KindDef>;
