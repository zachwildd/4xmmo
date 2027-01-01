import type { Lot, Mount, MountType } from '../components/guns.ts';
import type { KindDef } from '../kinds.ts';

// Guns, and what they fire: every number of a ship's guns, her torpedo tubes, their shot and
// their torpedoes is in this file. What a shot does to a hull is in its row in `AMMO`, and the
// rest is in the gun's row in `GUNS`. A gun is a row here, and a ship's guns name the row each stands
// on: how long it takes to load, how fast and how far it throws what it fires, how wide it
// strays, and which kind of shot it fires. Where a gun stands on the ship is for the ship's row.

/** Everything a ship's gun or tube fires, each a kind of entity. The `damage` of a row is what a hit takes off a hull, before the `power` of the gun it came from, and its `hole` is how big a hole it makes, in metres from the middle. */
export const AMMO = {
  /** What a cannon fires. */
  cannonball: {
    name: 'Cannonball',
    family: 'cannonball',
    cannonball: { damage: 8, hole: 0.7 },
  },
  /** What a light cannon fires. */
  'light-cannonball': {
    name: 'Light cannonball',
    family: 'cannonball',
    cannonball: { damage: 5, hole: 0.6 },
  },
  /** What a heavy cannon fires. */
  'heavy-cannonball': {
    name: 'Heavy cannonball',
    family: 'cannonball',
    cannonball: { damage: 12, hole: 0.9 },
  },
  /** What a deck gun fires. It flies as a cannonball does, and has a painter of its own. */
  shell: {
    name: 'Shell',
    family: 'shell',
    cannonball: { damage: 18, hole: 1.2 },
  },
  /** What an RPG fires. It takes less off a hull than a torpedo and wrecks far more of the ship: its hole is the biggest there is, and it breaks nearly anything within about twice that of where it strikes, on the side it hits. It flies as a cannonball does, and has a painter of its own. */
  rocket: {
    name: 'Rocket',
    family: 'rocket',
    cannonball: { damage: 45, hole: 3.6 },
  },
  /** What a torpedo tube launches. It runs through the water, where the others fly. */
  torpedo: {
    name: 'Torpedo',
    family: 'torpedo',
    torpedo: { damage: 120, hole: 3.2 },
  },
} satisfies Record<string, KindDef>;

/** How big a gun is, and how big a gun a mount has room for: 1 is small, 2 medium, 3 large. */
export type GunSize = 1 | 2 | 3;

export interface GunDef {
  /** What a player is shown it as. */
  name: string;
  /** Which sort of gun it is. It goes only on a mount of the same sort. */
  type: MountType;
  /** Which lot it is fired with. Left out for one that goes with the rest of its sort: a tube with her tubes, and anything else with her guns. */
  lot?: Lot;
  /** How big it is. It goes only on a mount that takes a gun this big or bigger. */
  size: GunSize;
  /** How long it is, in metres from the place it turns about on its mount to its muzzle. */
  length: number;
  /** How many barrels it has, side by side: one shot from each, and one loading for the lot. They fire all at once, but for a battery's, which go off one after another. 1 where left out. */
  barrels?: number;
  /** How far apart they are, in metres from the middle of one to the middle of the next. Close together where left out, as in a twin turret. */
  gap?: number;
  /** How many decks they are shared out over, as many on each, one deck above another. 1 where left out. */
  decks?: number;
  /** The radius of the curve they stand along, in metres, the middle one foremost. In a straight row where left out. */
  round?: number;
  /** What it costs to have one fitted, in gold, paid by the player whose ship it goes on. */
  price: number;
  /** How much it makes of its shot: what a hit takes off a hull is the shot's damage times this. 1 for a plain gun, more for a better one. */
  power: number;
  /** The id of the better gun of the same size that this one is changed for, if there is one. `checkKinds` sees that it is one. */
  upgradeTo?: string;
  /** Seconds to load it again after it has fired. */
  reload: number;
  /** How fast shot leaves it, in metres a second. */
  speed: number;
  /** How far shot flies before it comes down, in metres. A torpedo runs this far every time, wherever it was aimed. */
  range: number;
  /** How fast it swings about its mount, in radians a second, for a gun that swings to its aim and fires once it points there. Left out for one that is pointed as it fires, at once: a cannon or a tube. */
  swing?: number;
  /** Half-angle of the random scatter of each shot, in radians. */
  spread: number;
  /** What it fires: the id of a row in `AMMO`. */
  shot: keyof typeof AMMO;
}

/** How fast shot leaves any cannon, in metres a second. */
const SPEED = 120;

/** How fast a turret swings, in radians a second: about a second from dead ahead to her beam. */
const TURRET_SWING = 1.5;

/**
 * Every gun there is. The bigger the gun, the further it throws and the harder its shot hits,
 * and the longer it takes to load: each does about as much in a minute as the others. A gun
 * of bronze is the better gun of its size: it fires the same shot as the iron one, makes more
 * of it, throws it further and loads sooner, and it costs twice the gold.
 *
 * A torpedo tube goes only on a mount for a tube, and what it launches is slow, runs a long way
 * and hits very hard, and it is long in loading.
 *
 * A deck gun is a steel ship's gun, in a gunhouse that goes only on a mount for a turret. It
 * throws a shell faster, further and straighter than any cannon and loads in half the time. The
 * twin has two barrels and fires both at once, and takes a little longer to load.
 *
 * A battery is four cannons below deck, two over two, and goes only on a mount for one. Its shot
 * and its loading are those of the cannon it is made of, and it costs as much as four of them.
 *
 * A bow battery is five cannons abreast that look ahead, and goes only on a mount at a bow.
 *
 * An RPG stands on a mount for a cannon, and is fired by an order of its own. It is for crippling a ship and not for sinking her: one
 * rocket breaks most of what it lands near. It throws less far than any cannon and is long in loading.
 */
export const GUNS = {
  'light-cannon': { name: 'Iron light cannon', type: 'gun', size: 1, length: 1.5, price: 50, upgradeTo: 'bronze-light-cannon', power: 1, reload: 4, speed: SPEED, range: 170, spread: 0.035, shot: 'light-cannonball' },
  cannon: { name: 'Iron cannon', type: 'gun', size: 2, length: 2, price: 100, upgradeTo: 'bronze-cannon', power: 1, reload: 6, speed: SPEED, range: 228, spread: 0.035, shot: 'cannonball' },
  'heavy-cannon': { name: 'Iron heavy cannon', type: 'gun', size: 3, length: 2.5, price: 200, upgradeTo: 'bronze-heavy-cannon', power: 1, reload: 9, speed: SPEED, range: 260, spread: 0.035, shot: 'heavy-cannonball' },
  'bronze-light-cannon': { name: 'Bronze light cannon', type: 'gun', size: 1, length: 1.5, price: 100, power: 1.25, reload: 3.4, speed: SPEED, range: 185, spread: 0.035, shot: 'light-cannonball' },
  'bronze-cannon': { name: 'Bronze cannon', type: 'gun', size: 2, length: 2, price: 200, power: 1.25, reload: 5, speed: SPEED, range: 250, spread: 0.035, shot: 'cannonball' },
  'bronze-heavy-cannon': { name: 'Bronze heavy cannon', type: 'gun', size: 3, length: 2.5, price: 400, power: 1.25, reload: 7.6, speed: SPEED, range: 285, spread: 0.035, shot: 'heavy-cannonball' },
  'deck-gun': { name: '4-inch gun', type: 'turret', size: 2, length: 3, price: 300, upgradeTo: 'twin-deck-gun', power: 1, reload: 3, speed: 260, range: 320, swing: TURRET_SWING, spread: 0.02, shot: 'shell' },
  'twin-deck-gun': { name: 'Twin 4-inch gun', type: 'turret', size: 2, length: 3, barrels: 2, price: 700, power: 1, reload: 3.5, speed: 260, range: 320, swing: TURRET_SWING, spread: 0.02, shot: 'shell' },
  battery: { name: 'Iron battery', type: 'battery', size: 2, length: 2, barrels: 4, gap: 2.2, decks: 2, price: 400, upgradeTo: 'bronze-battery', power: 1, reload: 6, speed: SPEED, range: 228, spread: 0.035, shot: 'cannonball' },
  'bronze-battery': { name: 'Bronze battery', type: 'battery', size: 2, length: 2, barrels: 4, gap: 2.2, decks: 2, price: 800, power: 1.25, reload: 5, speed: SPEED, range: 250, spread: 0.035, shot: 'cannonball' },
  'bow-battery': { name: 'Iron bow battery', type: 'bow', size: 2, length: 2, barrels: 5, gap: 2.6, round: 6.9, price: 500, upgradeTo: 'bronze-bow-battery', power: 1, reload: 6, speed: SPEED, range: 228, spread: 0.035, shot: 'cannonball' },
  'bronze-bow-battery': { name: 'Bronze bow battery', type: 'bow', size: 2, length: 2, barrels: 5, gap: 2.6, round: 6.9, price: 1000, power: 1.25, reload: 5, speed: SPEED, range: 250, spread: 0.035, shot: 'cannonball' },
  rpg: { name: 'RPG', type: 'gun', lot: 'rpg', size: 2, length: 2, price: 500, power: 1, reload: 16, speed: 90, range: 150, spread: 0.02, shot: 'rocket' },
  'torpedo-tube': { name: 'Torpedo tube', type: 'tube', size: 2, length: 3, price: 300, power: 1, reload: 20, speed: 25, range: 400, spread: 0.01, shot: 'torpedo' },
} satisfies Record<string, GunDef>;

export type GunId = keyof typeof GUNS;

/**
 * A broadside: one mount at each place along the ship, on each side, facing straight out and
 * able to swing about 35 degrees either way. `at` is how far forward of midships each stands,
 * and `beam` is how wide the ship is where they stand. Each mount is as far in from the rail
 * as the gun named is long, so that the muzzle of that gun is at the rail. Each has room for
 * the gun named and for any smaller, and for none bigger.
 *
 * She carries the gun named on every mount as standard, unless `filled` is given: it is then
 * the places in `at`, counting from 0, that start with the gun on each side, and the mounts at
 * the other places start empty.
 */
export function broadside(gun: GunId, at: number[], beam: number, filled?: number[]): Mount[] {
  const y = beam / 2 - GUNS[gun].length;
  return at.flatMap((x, place) => {
    const standard = !filled || filled.includes(place) ? { standard: gun } : {};
    return [
      { x, y: -y, face: -Math.PI / 2, arc: 0.6, type: 'gun' as const, takes: GUNS[gun].size, ...standard },
      { x, y, face: Math.PI / 2, arc: 0.6, type: 'gun' as const, takes: GUNS[gun].size, ...standard },
    ];
  });
}
