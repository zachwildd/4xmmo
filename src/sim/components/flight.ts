// Flight: something loosed or thrown, on its way through the air. It has a position and a
// motion as well, and what it does to what it meets, or where it comes down, is for other
// components to say (see cannonball.ts).

export interface Flight {
  /** Seconds in the air so far. */
  age: number;
  /** Seconds the whole flight lasts. */
  life: number;
}

/** It has been in the air this much longer. */
export function older(flight: Flight, dt: number): void {
  flight.age += dt;
}

/** Has its time in the air run out? */
export function spent(flight: Flight): boolean {
  return flight.age >= flight.life;
}
