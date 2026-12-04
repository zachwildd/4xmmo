import type { Entity } from '../entities.ts';
import type { Game } from '../game.ts';
import type { ItemId } from '../items.ts';
import { def } from '../kinds.ts';
import { dropItems } from './stack.ts';

// Loot: what an entity leaves behind when it dies. It is only numbers.

export interface LootRoll {
  item: ItemId;
  /** Chance this item is left at all. */
  chance: number;
  /** How many, at least and at most, when it is. */
  min: number;
  max: number;
}

export interface LootDef {
  rolls: LootRoll[];
}

/** It has died at this spot: roll for each thing it might leave, and set down what comes up. */
export function leaveLoot(game: Game, entity: Entity, x: number, y: number): void {
  for (const roll of def(entity, 'loot').rolls) {
    if (game.rng() >= roll.chance) continue;
    const qty = roll.min + Math.floor(game.rng() * (roll.max - roll.min + 1));
    dropItems(game, x, y, roll.item, qty, 0.8);
  }
}
