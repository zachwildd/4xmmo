import type { KindDef } from '../kinds.ts';

// What sails. Add a ship by adding a row.

export const SHIPS = {
  /** Small, quick and nimble, but fragile. Runs when you get close. */
  sloop: {
    name: 'Sloop',
    family: 'ship',
    hull: { length: 20, beam: 6 },
    sails: { speed: 1.25, accel: 1.4, turn: 1.5, masts: [{ x: 1.5, yard: 6 }] },
    health: { max: 50 },
    guns: { at: [3, -3], reload: 4 },
    storage: { capacity: 1000 },
    patrol: { behaviour: 'flee', weight: 4, cargo: [4, 9] },
  },
  /** The all-rounder. Also what a player starts with. */
  brig: {
    name: 'Brig',
    family: 'ship',
    hull: { length: 28, beam: 8 },
    sails: {
      speed: 1,
      accel: 1,
      turn: 1,
      masts: [
        { x: 6.5, yard: 6.8 },
        { x: -4.5, yard: 8 },
      ],
    },
    health: { max: 100 },
    guns: { at: [5.5, 1, -3.5, -8], reload: 6 },
    storage: { capacity: 2500 },
    patrol: { behaviour: 'wander', weight: 4, cargo: [12, 24] },
  },
  /** Huge, slow and very hard to sink. Holds its course. */
  galleon: {
    name: 'Galleon',
    family: 'ship',
    hull: { length: 42, beam: 12 },
    sails: {
      speed: 0.7,
      accel: 0.6,
      turn: 0.55,
      masts: [
        { x: 12, yard: 8.5 },
        { x: 1, yard: 11.5 },
        { x: -11, yard: 9 },
      ],
    },
    health: { max: 240 },
    guns: { at: [14, 9.5, 5, 0.5, -4, -8.5, -13], reload: 8 },
    storage: { capacity: 8000 },
    patrol: { behaviour: 'steady', weight: 2, cargo: [40, 70] },
  },
} satisfies Record<string, KindDef>;
