import type { Command } from './sim/commands.ts';
import { purse } from './sim/components/gold.ts';
import { isBattery } from './sim/components/guns.ts';
import type { Ship } from './sim/components/hull.ts';
import type { Player } from './sim/game.ts';
import { countOf } from './sim/inventory.ts';
import type { ItemSort } from './sim/inventory.ts';
import { def, kindDef } from './sim/kinds.ts';
import type { KindId } from './sim/kinds.ts';
import { GUNS } from './sim/kinds/guns.ts';
import type { GunDef, GunId } from './sim/kinds/guns.ts';
import { partDef, partsFor, RUDDERS, SAILCLOTH } from './sim/kinds/parts.ts';
import type { ClothId, PartSlot, RudderId } from './sim/kinds/parts.ts';
import { SHIPS } from './sim/kinds/ships.ts';
import type { Picture } from './render3d/portraits.ts';

// What could go in a slot of a ship: everything there is of its sort, with what each is, what it
// does, what it needs and what it costs. Whatever the slot, a choice gives the same facts, and
// render/refit.ts lays them all out in the same way. A new gun or part needs nothing added here
// unless it does something that no number tells.

/** A number on a card. */
export interface Figure {
  label: string;
  is: number;
  /** What it is for the one that is fitted, or null if there is no one thing to compare with. */
  was: number | null;
  unit?: string;
  /** Less of it is better, as with the seconds a gun takes to load. */
  lowIsGood?: boolean;
}

/** One thing that could be in a slot. */
export interface Choice {
  id: string;
  name: string;
  picture: Picture;
  /** How it stands with the player: it is on her now, in their inventory, theirs for gold the ship they are sailing has or has not got, or too big for her. */
  look: 'fitted' | 'owned' | 'buying' | 'dear' | 'locked';
  /** What has to be paid to have it on her, in gold. */
  price: number;
  /** What sort of thing it is. */
  sort: string;
  /** The same ones in the same order for everything of its sort. */
  figures: Figure[];
  /** What it does that no number tells. */
  effects: string[];
  /** What it needs, and whether that is met. */
  needs: { what: string; met: boolean }[];
  /** How many the player has, or what each costs. */
  owned: string;
  /** What having it put on her sends to the server: whatever is missing is bought, and then all of it is fitted. */
  commands: Command[];
}

// --- Guns ------------------------------------------------------------------------------------

/** The word for each size of gun, and for the mount it needs. */
const SIZES = { 1: 'light', 2: 'medium', 3: 'heavy' } as const;
const row = (id: GunId): GunDef => GUNS[id];
const shotOf = (gun: GunDef) => kindDef(gun.shot as KindId).cannonball ?? kindDef(gun.shot as KindId).torpedo!;
/** What a gun takes off a hull each time it fires, from all its barrels. */
export const damageOf = (gun: GunDef): number => shotOf(gun).damage * gun.power * (gun.barrels ?? 1);
const sortOf = (gun: GunDef) => (gun.type === 'turret' ? 'Turret' : gun.type === 'tube' ? 'Torpedo tube' : gun.type === 'battery' ? 'Battery' : gun.type === 'bow' ? 'Bow battery' : `${gun.lot === 'rpg' ? 'Launcher' : 'Cannon'} · ${SIZES[gun.size]}`);
const mountFor = (gun: GunDef) => (gun.type === 'gun' ? `${SIZES[gun.size]} mount` : `${gun.type} mount`);
/** A hole this big, in metres, breaks what stands near it. */
const BREAKS = 3;

function effectsOf(gun: GunDef): string[] {
  return [
    ...(shotOf(gun).hole >= BREAKS ? ['Breaks masts and guns nearby'] : []),
    ...(gun.swing ? ['Turns to follow your aim'] : []),
    ...((gun.barrels ?? 1) > 1 ? [`Fires ${gun.barrels} ${isBattery(gun.type) ? 'cannons' : 'barrels'} at once`] : []),
    ...(gun.type === 'tube' ? ['Runs through the water'] : []),
    ...(gun.type === 'tube' || gun.lot ? ['Fired with Space'] : []),
  ];
}

/** The cheapest kind of ship for sale that has room for a gun. */
function roomFor(gun: GunDef): string | undefined {
  const price = (kind: KindId) => kindDef(kind).hull!.price ?? Infinity;
  const kinds = (Object.keys(SHIPS) as KindId[]).filter((kind) => price(kind) < Infinity && kindDef(kind).guns!.mounts.some((m) => m.type === gun.type && m.takes >= gun.size));
  return kinds.sort((a, b) => price(a) - price(b)).map((kind) => kindDef(kind).name)[0];
}

/** The mounts of these that a gun would have to be put on for all of them to have it. */
export const lacking = (ship: Ship, mounts: number[], id: string) => mounts.filter((i) => ship.guns.mounts[i].gun !== id || ship.guns.mounts[i].wrecked);

/** What could stand on these mounts, which are all of one sort. */
export function gunChoices(ship: Ship, mounts: number[], who: Player): Choice[] {
  const { type, takes } = def(ship, 'guns').mounts[mounts[0]];
  const standing = new Set(mounts.map((i) => ship.guns.mounts[i].gun));
  // Guns that are not all the same are no one thing to compare with, and nor is an empty mount.
  const [only] = standing;
  const was = standing.size === 1 && only ? row(only) : null;
  const has = (id: GunId) => countOf(who.inventory, 'gun', id);
  return (Object.keys(GUNS) as GunId[])
    // Every gun of the size of the mount, and the next size up to show what is to come. One fired apart
    // from the cannons, as an RPG is, whatever its size. Any other that is smaller only if it is owned.
    .filter((id) => row(id).type === type && (standing.has(id) || has(id) > 0 || row(id).size === takes || row(id).size === takes + 1 || row(id).lot !== undefined))
    // What fits comes first, and the cannons before the rest.
    .sort((a, b) => Number(row(a).size > takes) - Number(row(b).size > takes) || Number(!!row(a).lot) - Number(!!row(b).lot) || row(a).size - row(b).size || row(a).price - row(b).price)
    .map((id): Choice => {
      const is = row(id);
      const wanting = lacking(ship, mounts, id);
      const missing = Math.max(0, wanting.length - has(id));
      const locked = is.size > takes;
      const room = locked && roomFor(is);
      return {
        id, name: is.name, picture: id, sort: sortOf(is),
        ...terms(missing, missing * is.price, !wanting.length, locked, who),
        figures: [
          { label: 'Damage', is: damageOf(is), was: was && damageOf(was) },
          { label: 'Hole', is: shotOf(is).hole, was: was && shotOf(was).hole, unit: ' m' },
          { label: 'Reload', is: is.reload, was: was && was.reload, unit: ' s', lowIsGood: true },
          { label: 'Range', is: is.range, was: was && was.range, unit: ' m' },
        ],
        effects: effectsOf(is),
        needs: [{ what: `Needs a ${mountFor(is)}`, met: !locked }, ...(room ? [{ what: `The ${room} has one`, met: true }] : [])],
        owned: missing > 1 && !locked ? `${missing} at ${is.price} each` : `${has(id)} in inventory`,
        commands: [...buying('gun', id, missing), ...wanting.map((mount): Command => ({ c: 'fit', ship: ship.id, mount, gun: id }))],
      };
    });
}

// --- Sails, engines, rudder and hull -----------------------------------------------------------

/** What could be her sails, or her rudder. A ship with no masts has engines where others have sails. */
export function partChoices(ship: Ship, slot: PartSlot, who: Player): Choice[] {
  const steam = slot === 'cloth' && !def(ship, 'sails').masts.length;
  const fitted = ship.sails.fitted[slot];
  const [cloth, rudder] = [SAILCLOTH[ship.sails.fitted.cloth], RUDDERS[ship.sails.fitted.rudder]];
  const has = (id: string) => countOf(who.inventory, slot, id);
  const percent = (label: string, is: number, was: number): Figure => ({ label, is: is * 100, was: was * 100, unit: '%' });
  return partsFor(slot)
    // One that is not sold is only there if it is owned.
    .filter((id) => id === fitted || has(id) > 0 || partDef(slot, id)!.price > 0)
    .map((id): Choice => {
      const { name, price } = partDef(slot, id)!;
      const missing = id === fitted || has(id) ? 0 : 1;
      return {
        id,
        name: steam ? (price ? 'Tuned engines' : 'Standard engines') : name,
        picture: slot === 'rudder' ? 'wheel' : steam ? 'propeller' : 'sails',
        sort: slot === 'rudder' ? 'Rudder' : steam ? 'Engines' : 'Sails',
        ...terms(missing, missing * price, id === fitted, false, who),
        figures: slot === 'cloth'
          ? [percent('Top speed', SAILCLOTH[id as ClothId].speed, cloth.speed), percent('Pick-up', SAILCLOTH[id as ClothId].accel, cloth.accel)]
          : [percent('Turning', RUDDERS[id as RudderId].turn, rudder.turn)],
        effects: [],
        needs: [{ what: slot === 'rudder' ? 'Fits any ship' : steam ? 'Fits any steamship' : 'Fits any sailing ship', met: true }],
        owned: `${has(id)} in inventory`,
        commands: [...buying(slot, id, missing), { c: 'fit-part', ship: ship.id, slot, part: id }],
      };
    });
}

/** Her hull, which is the only one she can have. */
export function hullChoices(ship: Ship): Choice[] {
  const { name, hull, health } = kindDef(ship.kind);
  const figure = (label: string, is: number, unit: string): Figure => ({ label, is, was: is, unit });
  return [{
    id: 'hull', name: `${name} hull`, picture: ship.kind as Picture, look: 'fitted', price: 0, sort: 'Hull',
    figures: [figure('Health', Math.round(ship.health.hp), ` of ${health!.max}`), figure('Length', hull!.length, ' m'), figure('Beam', hull!.beam, ' m')],
    effects: [], needs: [], owned: '', commands: [],
  }];
}

// --- What it takes to have one -------------------------------------------------------------------

function terms(missing: number, price: number, fitted: boolean, locked: boolean, who: Player): Pick<Choice, 'look' | 'price'> {
  return { price, look: locked ? 'locked' : fitted ? 'fitted' : !missing ? 'owned' : price > purse(who) ? 'dear' : 'buying' };
}

const buying = (sort: ItemSort, item: string, n: number): Command[] => (n ? [{ c: 'buy', sort, item, n }] : []);
