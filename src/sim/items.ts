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

/** How a blow is struck: by a fist, with an edge that slashes across, with a weight brought down, by shot from a barrel, or by an arrow. */
export type WeaponStyle = 'fist' | 'blade' | 'blunt' | 'gun' | 'bow';

export interface WeaponDef {
  style: WeaponStyle;
  /** Damage of one blow. For a weapon that looses several shots at once, of each shot. */
  damage: number;
  /** How far a blow reaches from the middle of the person, in metres. For a ranged weapon, how far its shot flies. */
  reach: number;
  /** Seconds from one swing to the next. For a ranged weapon, the time to reload. */
  swingTime: number;
  /** Half-angle of the swing: what lies within this of where they face is hit. Not used by a ranged weapon. */
  arc: number;
  /** Metres a struck creature is shoved back. */
  knockback: number;
  /** Seconds a struck creature is left reeling, unable to act. Whatever blow it was winding up is lost. */
  stagger: number;
  /**
   * Present on a ranged weapon. Instead of hitting what is in reach at once, it
   * looses a shot that flies straight and stops at the first creature in its way.
   */
  projectile?: {
    /** Metres per second. */
    speed: number;
    /** The most a shot may stray to either side of the aim, in radians. */
    spread: number;
    /** How many shots are loosed at once. One, unless given. */
    count?: number;
  };
}

const DEG = Math.PI / 180;

/** What everyone has when they carry nothing better. */
export const FISTS: WeaponDef = { style: 'fist', damage: 6, reach: 1.5, swingTime: 0.45, arc: 70 * DEG, knockback: 0.2, stagger: 0 };
/** Quick, and wide enough to catch several things at once. A hit is felt but does not stop the creature fighting back. */
const CUTLASS: WeaponDef = { style: 'blade', damage: 20, reach: 2.3, swingTime: 0.45, arc: 70 * DEG, knockback: 0.2, stagger: 0 };
/**
 * Half the pace of a cutlass, shorter, and it comes straight down on one spot. In
 * exchange each blow is heavier, throws the creature back and leaves it reeling.
 */
const MACE: WeaponDef = { style: 'blunt', damage: 30, reach: 2.0, swingTime: 0.9, arc: 35 * DEG, knockback: 1, stagger: 0.7 };

/** One crate or barrel of cargo. */
const CRATE = 50;
/** Something that fits in a pocket: a claw, a tusk, a cut of meat. */
const SMALL = 1;

/**
 * One ball, a long way, then a long reload with nothing to fight with in the
 * meantime. It opens a fight well and is a poor thing to be holding in the middle of one.
 */
const PISTOL: WeaponDef = { style: 'gun', damage: 40, reach: 16, swingTime: 3, arc: 0, knockback: 0.4, stagger: 0, projectile: { speed: 45, spread: 1.5 * DEG } };

/**
 * A pistol's big sister: nearly twice the range, a ball that fells a boar, and
 * five seconds to load the next. It fills the pack.
 */
const MUSKET: WeaponDef = { style: 'gun', damage: 55, reach: 30, swingTime: 5, arc: 0, knockback: 0.6, stagger: 0, projectile: { speed: 60, spread: 0.5 * DEG } };
/**
 * Six pellets in a wide fan that is spent within a few steps. Murderous at arm's
 * length, where all six land and shove the creature back; a waste of powder at ten paces.
 */
const BLUNDERBUSS: WeaponDef = { style: 'gun', damage: 9, reach: 7, swingTime: 4, arc: 0, knockback: 0.25, stagger: 0, projectile: { speed: 40, spread: 16 * DEG, count: 6 } };
/** Quiet and quick: an arrow most seconds, each doing little. It wears a creature down where a gun ends it. */
const BOW: WeaponDef = { style: 'bow', damage: 12, reach: 20, swingTime: 0.8, arc: 0, knockback: 0.1, stagger: 0, projectile: { speed: 30, spread: 2 * DEG } };

export const ITEMS: Record<ItemId, ItemDef> = {
  timber: { id: 'timber', name: 'Timber', volume: CRATE, color: '176, 128, 78', bulk: true },
  iron: { id: 'iron', name: 'Iron', volume: CRATE, color: '128, 138, 150', bulk: true },
  sailcloth: { id: 'sailcloth', name: 'Sailcloth', volume: CRATE, color: '236, 226, 200', bulk: true },
  gunpowder: { id: 'gunpowder', name: 'Gunpowder', volume: CRATE, color: '72, 72, 80', bulk: true },
  rum: { id: 'rum', name: 'Rum', volume: CRATE, color: '176, 84, 52', bulk: true },
  cutlass: { id: 'cutlass', name: 'Cutlass', volume: 6, color: '205, 212, 222', bulk: false, weapon: CUTLASS },
  pistol: { id: 'pistol', name: 'Pistol', volume: 6, color: '112, 78, 48', bulk: false, weapon: PISTOL },
  musket: { id: 'musket', name: 'Musket', volume: 9, color: '96, 66, 40', bulk: false, weapon: MUSKET },
  blunderbuss: { id: 'blunderbuss', name: 'Blunderbuss', volume: 8, color: '176, 140, 70', bulk: false, weapon: BLUNDERBUSS },
  bow: { id: 'bow', name: 'Bow', volume: 6, color: '160, 116, 64', bulk: false, weapon: BOW },
  mace: { id: 'mace', name: 'Mace', volume: 7, color: '98, 104, 118', bulk: false, weapon: MACE },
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

/** The most one attack with a weapon can do: its damage, times however many shots it looses at once. */
export function fullDamage(w: WeaponDef): number {
  return w.damage * (w.projectile?.count ?? 1);
}

/** The weapon someone carrying this would fight with: the hardest-hitting one in it. Null means fists. */
export function wieldedItem(s: Storage): ItemId | null {
  let best: ItemId | null = null;
  for (const id in s.items) {
    const w = ITEMS[id as ItemId].weapon;
    if (w && fullDamage(w) > fullDamage(best ? ITEMS[best].weapon! : FISTS)) best = id as ItemId;
  }
  return best;
}

/** How someone carrying this fights: with their best weapon, or their fists. */
export function wielded(s: Storage): WeaponDef {
  const item = wieldedItem(s);
  return item ? ITEMS[item].weapon! : FISTS;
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
