// Items and storage. Everything a ship or a person carries is an item with a
// volume, and every container has a capacity in the same units. That one rule
// is what makes a ship's hold and a person's pack different: a crate of timber
// simply does not fit in a pack.

export type ItemId = 'timber' | 'iron' | 'sailcloth' | 'gunpowder' | 'rum' | 'cutlass';

export interface ItemDef {
  id: ItemId;
  name: string;
  /** Space one unit takes up. */
  volume: number;
  /** "r, g, b" for drawing. */
  color: string;
  /** Bulk cargo travels in crates; anything else is a single object a person could carry. */
  bulk: boolean;
}

/** One crate or barrel of cargo. */
const CRATE = 5;

export const ITEMS: Record<ItemId, ItemDef> = {
  timber: { id: 'timber', name: 'Timber', volume: CRATE, color: '176, 128, 78', bulk: true },
  iron: { id: 'iron', name: 'Iron', volume: CRATE, color: '128, 138, 150', bulk: true },
  sailcloth: { id: 'sailcloth', name: 'Sailcloth', volume: CRATE, color: '236, 226, 200', bulk: true },
  gunpowder: { id: 'gunpowder', name: 'Gunpowder', volume: CRATE, color: '72, 72, 80', bulk: true },
  rum: { id: 'rum', name: 'Rum', volume: CRATE, color: '176, 84, 52', bulk: true },
  cutlass: { id: 'cutlass', name: 'Cutlass', volume: 1, color: '205, 212, 222', bulk: false },
};

export const BULK_ITEMS: ItemId[] = (Object.keys(ITEMS) as ItemId[]).filter((id) => ITEMS[id].bulk);

/** What a person can carry on them: one sword's worth. */
export const PACK_CAPACITY = 1;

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

/** Non-empty stacks, in a stable order. */
export function storageStacks(s: Storage): { id: ItemId; qty: number }[] {
  const out: { id: ItemId; qty: number }[] = [];
  for (const id of Object.keys(ITEMS) as ItemId[]) {
    const qty = s.items[id] ?? 0;
    if (qty > 0) out.push({ id, qty });
  }
  return out;
}
