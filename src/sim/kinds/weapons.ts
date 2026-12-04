// Weapons: what a blow or a shot does. A weapon is a row here, and whatever fights with
// it names the row: an item that is a weapon, and bare hands for anyone carrying none.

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

export type WeaponId = 'fists' | 'cutlass' | 'mace' | 'pistol' | 'musket' | 'blunderbuss' | 'bow';

/** Every weapon there is. */
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  /** What everyone has when they carry nothing better. */
  fists: { style: 'fist', damage: 6, reach: 1.5, swingTime: 0.45, arc: 70 * DEG, knockback: 0.2, stagger: 0 },
  /** Quick, and wide enough to catch several things at once. A hit is felt but does not stop the creature fighting back. */
  cutlass: { style: 'blade', damage: 20, reach: 2.3, swingTime: 0.45, arc: 70 * DEG, knockback: 0.2, stagger: 0 },
  /**
   * Half the pace of a cutlass, shorter, and it comes straight down on one spot. In
   * exchange each blow is heavier, throws the creature back and leaves it reeling.
   */
  mace: { style: 'blunt', damage: 30, reach: 2.0, swingTime: 0.9, arc: 35 * DEG, knockback: 1, stagger: 0.7 },

  /**
   * One ball, a long way, then a long reload with nothing to fight with in the
   * meantime. It opens a fight well and is a poor thing to be holding in the middle of one.
   */
  pistol: { style: 'gun', damage: 40, reach: 16, swingTime: 3, arc: 0, knockback: 0.4, stagger: 0, projectile: { speed: 45, spread: 1.5 * DEG } },

  /**
   * A pistol's big sister: nearly twice the range, a ball that fells a boar, and
   * five seconds to load the next. It fills the pack.
   */
  musket: { style: 'gun', damage: 55, reach: 30, swingTime: 5, arc: 0, knockback: 0.6, stagger: 0, projectile: { speed: 60, spread: 0.5 * DEG } },
  /**
   * Six pellets in a wide fan that is spent within a few steps. Murderous at arm's
   * length, where all six land and shove the creature back; a waste of powder at ten paces.
   */
  blunderbuss: { style: 'gun', damage: 9, reach: 7, swingTime: 4, arc: 0, knockback: 0.25, stagger: 0, projectile: { speed: 40, spread: 16 * DEG, count: 6 } },
  /** Quiet and quick: an arrow most seconds, each doing little. It wears a creature down where a gun ends it. */
  bow: { style: 'bow', damage: 12, reach: 20, swingTime: 0.8, arc: 0, knockback: 0.1, stagger: 0, projectile: { speed: 30, spread: 2 * DEG } },
};

/** The most one attack with a weapon can do: its damage, times however many shots it looses at once. */
export function fullDamage(w: WeaponDef): number {
  return w.damage * (w.projectile?.count ?? 1);
}
