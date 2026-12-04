import { fullDamage, WEAPONS } from './kinds/weapons.ts';
import type { WeaponDef } from './kinds/weapons.ts';

// Items and storage. Everything a ship or a person carries is an item with a
// volume, and every container has a capacity in the same units. That one rule
// is what makes a ship's hold and a person's pack different: a crate of timber
// simply does not fit in a pack.

export type ItemId =
  | 'timber' | 'iron' | 'sailcloth' | 'gunpowder' | 'rum'
  | 'cutlass' | 'mace' | 'pistol' | 'musket' | 'blunderbuss' | 'bow'
  | 'grenade'
  | 'crabmeat' | 'shell' | 'hide' | 'tusk' | 'feather';

export interface ItemDef {
  id: ItemId;
  name: string;
  /** Space one unit takes up. */
  volume: number;
  /** "r, g, b" for drawing. */
  color: string;
  /** Bulk cargo travels in crates; anything else is a single object a person could carry. */
  bulk: boolean;
  /** How it fights, if this is a weapon. A person fights with the hardest-hitting one they carry. */
  weapon?: WeaponDef;
}


/** One crate or barrel of cargo. */
const CRATE = 50;
/** Something that fits in a pocket: a claw, a tusk, a cut of meat. */
const SMALL = 1;

export const ITEMS: Record<ItemId, ItemDef> = {
  timber: { id: 'timber', name: 'Timber', volume: CRATE, color: '176, 128, 78', bulk: true },
  iron: { id: 'iron', name: 'Iron', volume: CRATE, color: '128, 138, 150', bulk: true },
  sailcloth: { id: 'sailcloth', name: 'Sailcloth', volume: CRATE, color: '236, 226, 200', bulk: true },
  gunpowder: { id: 'gunpowder', name: 'Gunpowder', volume: CRATE, color: '72, 72, 80', bulk: true },
  rum: { id: 'rum', name: 'Rum', volume: CRATE, color: '176, 84, 52', bulk: true },
  cutlass: { id: 'cutlass', name: 'Cutlass', volume: 6, color: '205, 212, 222', bulk: false, weapon: WEAPONS.cutlass },
  pistol: { id: 'pistol', name: 'Pistol', volume: 6, color: '112, 78, 48', bulk: false, weapon: WEAPONS.pistol },
  musket: { id: 'musket', name: 'Musket', volume: 9, color: '96, 66, 40', bulk: false, weapon: WEAPONS.musket },
  blunderbuss: { id: 'blunderbuss', name: 'Blunderbuss', volume: 8, color: '176, 140, 70', bulk: false, weapon: WEAPONS.blunderbuss },
  bow: { id: 'bow', name: 'Bow', volume: 6, color: '160, 116, 64', bulk: false, weapon: WEAPONS.bow },
  mace: { id: 'mace', name: 'Mace', volume: 7, color: '98, 104, 118', bulk: false, weapon: WEAPONS.mace },
  // Thrown, not wielded, so it is not a weapon as the others are: see grenades.ts.
  grenade: { id: 'grenade', name: 'Grenade', volume: SMALL / 3, color: '58, 62, 70', bulk: false },
  crabmeat: { id: 'crabmeat', name: 'Crab meat', volume: SMALL, color: '238, 150, 130', bulk: false },
  shell: { id: 'shell', name: 'Crab shell', volume: SMALL, color: '196, 84, 60', bulk: false },
  hide: { id: 'hide', name: 'Boar hide', volume: SMALL, color: '134, 98, 70', bulk: false },
  tusk: { id: 'tusk', name: 'Tusk', volume: SMALL, color: '240, 232, 208', bulk: false },
  feather: { id: 'feather', name: 'Feather', volume: SMALL, color: '244, 246, 250', bulk: false },
};

export const BULK_ITEMS: ItemId[] = (Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].bulk);

/** What a person can carry on them: one weapon and a few pocketfuls. Not a crate, and not two weapons. */
export const PACK_CAPACITY = 10;

export interface Storage {
  capacity: number;
  items: Partial<Record<ItemId, number>>;
}

export function createStorage(capacity: number): Storage {
  return { capacity, items: {} };
}

export function storageUsed(s: Storage): number {
  let used = 0;
  for (const id in s.items) used += (s.items[id as ItemId] ?? 0) * ITEMS[id as ItemId].volume;
  return used;
}

/** Put in as many as fit. Returns how many went in. */
export function addItem(s: Storage, id: ItemId, qty: number): number {
  const room = Math.floor((s.capacity - storageUsed(s)) / ITEMS[id].volume + 1e-9);
  const n = Math.max(0, Math.min(qty, room));
  if (n > 0) s.items[id] = (s.items[id] ?? 0) + n;
  return n;
}

/** Take out up to `qty`. Returns how many came out. */
export function removeItem(s: Storage, id: ItemId, qty: number): number {
  const n = Math.min(qty, s.items[id] ?? 0);
  if (n > 0) {
    s.items[id] = (s.items[id] ?? 0) - n;
    if (!s.items[id]) delete s.items[id];
  }
  return n;
}

/** Move up to `qty` of an item between containers. Returns how many moved (limited by stock and by room). */
export function transfer(from: Storage, to: Storage, id: ItemId, qty: number): number {
  const n = addItem(to, id, Math.min(qty, from.items[id] ?? 0));
  removeItem(from, id, n);
  return n;
}

/** The weapon someone carrying this would fight with: the hardest-hitting one in it. Null means fists. */
export function wieldedItem(s: Storage): ItemId | null {
  let best: ItemId | null = null;
  for (const id in s.items) {
    const w = ITEMS[id as ItemId].weapon;
    if (w && fullDamage(w) > fullDamage(best ? ITEMS[best].weapon! : WEAPONS.fists)) best = id as ItemId;
  }
  return best;
}

/** How someone carrying this fights: with their best weapon, or their fists. */
export function wielded(s: Storage): WeaponDef {
  const item = wieldedItem(s);
  return item ? ITEMS[item].weapon! : WEAPONS.fists;
}

/** Non-empty stacks, in a stable order. */
export function storageStacks(s: Storage): { id: ItemId; qty: number }[] {
  const out: { id: ItemId; qty: number }[] = [];
  for (const id of Object.keys(ITEMS) as ItemId[]) {
    const qty = s.items[id] ?? 0;
    if (qty > 0) out.push({ id, qty });
  }
  return out;
}
