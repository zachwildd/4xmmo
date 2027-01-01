import type { KindDef } from '../kinds.ts';

// What floats where a ship has gone down.

export const FLOTSAM = {
  /** The gold a ship was carrying when she sank. It belongs to whichever ship comes alongside first (see components/gold.ts). */
  chest: {
    name: 'Chest of gold',
    family: 'chest',
  },
} satisfies Record<string, KindDef>;
