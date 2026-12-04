import type { KindDef } from '../kinds.ts';

// What flies: shot from a gun, loosed from a weapon, thrown by hand.

export const PROJECTILES = {
  /** What a ship's gun fires. */
  cannonball: {
    name: 'Cannonball',
    family: 'cannonball',
    cannonball: { damage: 8 },
  },
} satisfies Record<string, KindDef>;
