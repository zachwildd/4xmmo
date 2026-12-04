import type { KindDef } from '../kinds.ts';

// What flies: shot from a gun, loosed from a weapon, thrown by hand.

export const PROJECTILES = {
  /** What a ship's gun fires. */
  cannonball: {
    name: 'Cannonball',
    family: 'cannonball',
    cannonball: { damage: 8 },
  },
  /** What a hand weapon looses: a ball, a pellet or an arrow, according to the weapon. */
  shot: {
    name: 'Shot',
    family: 'shot',
  },
  /** Thrown by hand. It does half of what a cannonball does, to every ship in reach of where it goes off. */
  grenade: {
    name: 'Grenade',
    family: 'grenade',
    burst: { radius: 4, damage: 4 },
  },
} satisfies Record<string, KindDef>;
