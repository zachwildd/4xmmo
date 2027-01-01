import { create, each, remove } from '../entities.ts';
import type { Game, Player } from '../game.ts';
import { pointInHull, ships } from './hull.ts';
import type { Ship } from './hull.ts';

// Gold: what a ship is carrying. She earns it by sinking other ships, whoever is at her helm and
// whether anyone is. When she goes down it is left floating in a chest, for the first ship of
// anyone's that comes alongside. A player has none of their own: what they can spend is what the
// ship they are sailing carries.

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

/** How near a ship has to come to a chest to take it up, in metres from her side. It is as near as a ship sent to where it floats will come (see ARRIVE in orders/move.ts). */
const ALONGSIDE = 25;

/** A ship that has gone down leaves what gold she carried floating there. */
export function dropGold(game: Game, ship: Ship): void {
  const { gold } = ship;
  if (gold > 0) create(game, 'chest', { pos: { ...ship.pos }, gold });
  loseGold(ship);
}

/** Every chest that a ship has come alongside is taken up by her, whoever's she is. If there are several, by the one that has been in the world longest. */
export function stepChests(game: Game): void {
  for (const chest of each(game, 'gold', 'pos')) {
    if (chest.kind !== 'chest') continue;
    const taker = ships(game).find((s) => s.hull.sinking === 0 && pointInHull(s, chest.pos.x, chest.pos.y, ALONGSIDE));
    if (!taker) continue;
    earn(taker, chest.gold);
    remove(chest);
  }
}

/** What a player has to spend: what the ship they are sailing carries, and nothing at no helm. */
export function purse(who: Player): number {
  return who.ship?.gold ?? 0;
}
