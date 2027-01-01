import { purse } from './components/gold.ts';
import { GUNS } from './kinds/guns.ts';
import type { GunId } from './kinds/guns.ts';
import { partDef } from './kinds/parts.ts';
import type { PartSlot } from './kinds/parts.ts';
import type { Player } from './game.ts';

// A player's inventory: the guns and parts they own that are not fitted to a ship. What is bought
// comes into it. Fitting an item takes it out and puts it on a ship, and what was there before
// comes back in. It is only a count of each item: any two of the same are alike.

/** The sorts of item there are: a gun, or a part for one of the slots. */
export type ItemSort = 'gun' | PartSlot;

/** How many there are of each item, by its sort and then its id. One there are none of is left out. */
export type Inventory = Record<ItemSort, Record<string, number>>;

export const emptyInventory = (): Inventory => ({ gun: {}, cloth: {}, rudder: {} });

/** What an item costs in gold, or nothing if there is no such item. `sort` and `id` may be anything a client has sent. */
export function priceOf(sort: unknown, id: unknown): number | undefined {
  if (sort !== 'gun') return partDef(sort, id)?.price;
  return typeof id === 'string' && Object.hasOwn(GUNS, id) ? GUNS[id as GunId].price : undefined;
}

export const countOf = (inventory: Inventory, sort: ItemSort, id: string): number => inventory[sort][id] ?? 0;

export function putIn(inventory: Inventory, sort: ItemSort, id: string, n = 1): void {
  inventory[sort][id] = countOf(inventory, sort, id) + n;
}

/** Take one out. Whoever calls this has checked that there is one. */
export function takeOut(inventory: Inventory, sort: ItemSort, id: string): void {
  const left = countOf(inventory, sort, id) - 1;
  if (left > 0) inventory[sort][id] = left;
  else delete inventory[sort][id];
}

/** Why a player cannot buy so many of an item, or '' if they can. What has no price is what ships are built with, and is not sold. All three may be anything a client has sent. */
export function buyItemBlock(sort: unknown, id: unknown, n: unknown, by: Player): string {
  const price = priceOf(sort, id);
  if (price === undefined || !Number.isInteger(n) || (n as number) < 1) return 'There is no such item';
  if (price === 0) return 'That is not for sale';
  return purse(by) < price * (n as number) ? 'Not enough gold' : '';
}

/** The inventory a player had when they were saved. Anything in the save that is not a count of some item there is, is left out. */
export function restoreInventory(saved: unknown): Inventory {
  const inventory = emptyInventory();
  for (const sort of Object.keys(inventory) as ItemSort[]) {
    const of = (saved as Partial<Record<ItemSort, unknown>> | null | undefined)?.[sort];
    for (const [id, n] of Object.entries(of ?? {})) {
      if (priceOf(sort, id) !== undefined && Number.isInteger(n) && n > 0) inventory[sort][id] = n;
    }
  }
  return inventory;
}
