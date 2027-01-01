import type { Player } from '../game.ts';

// Gold: what a ship is carrying. She earns it by sinking other ships, whoever is at her helm and
// whether anyone is, and it goes down with her. A player has none of their own: what they can
// spend is what the ship they are sailing carries.

export type Gold = number;

/** Gold a ship is paid for sinking another. */
export const BOUNTY = 100;

/** A ship is paid this much gold. */
export function earn(ship: { gold?: Gold }, n: number): void {
  ship.gold = (ship.gold ?? 0) + n;
}

/** This much of a ship's gold is paid out. Whoever calls this has checked that she carries it. */
export function spend(ship: { gold?: Gold }, n: number): void {
  earn(ship, -n);
}

/** All a ship carries is gone. */
export function loseGold(ship: { gold?: Gold }): void {
  ship.gold = 0;
}

/** What a player has to spend: what the ship they are sailing carries, and nothing at no helm. */
export function purse(who: Player): number {
  return who.ship?.gold ?? 0;
}
