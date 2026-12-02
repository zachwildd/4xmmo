/** How an AI captain of this class behaves. */
export type Behaviour = 'wander' | 'flee' | 'steady';

/** Everything that distinguishes one kind of ship from another. Add a class by adding an entry. */
export interface ShipClass {
  name: string;
  /** Hull size in metres. */
  length: number;
  beam: number;
  maxHp: number;
  /** Top-speed multiplier (1 = brig). */
  speed: number;
  /** Acceleration multiplier (1 = brig). */
  accel: number;
  /** Turn-rate multiplier (1 = brig). */
  turn: number;
  /** Gun positions along each side, metres forward of midships, bow first. */
  gunX: number[];
  /** Seconds to reload a broadside. */
  reload: number;
  /** Mast positions (metres forward of midships) and yard half-widths. */
  masts: { x: number; yard: number }[];
  behaviour: Behaviour;
  /** Relative chance of this class being picked when an enemy spawns. */
  spawnWeight: number;
  /** Cargo space in the hold (a crate of bulk goods takes 50). */
  holdCapacity: number;
  /** How many crates an AI ship of this class typically carries: [min, max]. */
  cargoCrates: [number, number];
}

/** Small, quick and nimble, but fragile. Runs when you get close. */
export const SLOOP: ShipClass = {
  name: 'Sloop',
  length: 20,
  beam: 6,
  maxHp: 50,
  speed: 1.25,
  accel: 1.4,
  turn: 1.5,
  gunX: [3, -3],
  reload: 4,
  masts: [{ x: 1.5, yard: 6 }],
  behaviour: 'flee',
  spawnWeight: 4,
  holdCapacity: 1000,
  cargoCrates: [4, 9],
};

/** The all-rounder. Also what the player sails. */
export const BRIG: ShipClass = {
  name: 'Brig',
  length: 28,
  beam: 8,
  maxHp: 100,
  speed: 1,
  accel: 1,
  turn: 1,
  gunX: [5.5, 1, -3.5, -8],
  reload: 6,
  masts: [
    { x: 6.5, yard: 6.8 },
    { x: -4.5, yard: 8 },
  ],
  behaviour: 'wander',
  spawnWeight: 4,
  holdCapacity: 2500,
  cargoCrates: [12, 24],
};

/** Huge, slow and very hard to sink. Holds its course. */
export const GALLEON: ShipClass = {
  name: 'Galleon',
  length: 42,
  beam: 12,
  maxHp: 240,
  speed: 0.7,
  accel: 0.6,
  turn: 0.55,
  gunX: [14, 9.5, 5, 0.5, -4, -8.5, -13],
  reload: 8,
  masts: [
    { x: 12, yard: 8.5 },
    { x: 1, yard: 11.5 },
    { x: -11, yard: 9 },
  ],
  behaviour: 'steady',
  spawnWeight: 2,
  holdCapacity: 8000,
  cargoCrates: [40, 70],
};

export const ENEMY_CLASSES: ShipClass[] = [SLOOP, BRIG, GALLEON];
