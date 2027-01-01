import { damageOf, gunChoices, hullChoices, lacking, partChoices } from './choices.ts';
import type { Choice } from './choices.ts';
import type { Command } from './sim/commands.ts';
import { isBroken, spotsOf } from './sim/components/breakage.ts';
import { sideOf } from './sim/components/guns.ts';
import type { MountType } from './sim/components/guns.ts';
import { shipApart } from './sim/components/hull.ts';
import type { Ship } from './sim/components/hull.ts';
import { def, kindDef } from './sim/kinds.ts';
import type { KindId } from './sim/kinds.ts';
import { GUNS } from './sim/kinds/guns.ts';
import type { GunDef, GunId } from './sim/kinds/guns.ts';
import { partDef, RUDDERS, SAILCLOTH } from './sim/kinds/parts.ts';
import type { PartSlot } from './sim/kinds/parts.ts';
import { SHIPS } from './sim/kinds/ships.ts';
import type { Picture } from './render3d/portraits.ts';
import { countOf, priceOf } from './sim/inventory.ts';
import type { Player } from './sim/game.ts';
import type { ItemSort } from './sim/inventory.ts';
import type { State } from './state.ts';

// What there is to see and to buy on the refit screen: a label for each part of a ship, the slots
// under it, and which of them is open. What could go in a slot is worked out in choices.ts. Nothing
// here draws: render/refit.ts writes the page and render3d/yard.ts shows the ship.

/** One of a ship's strengths beside that of the ship the player has now, each as a share of the best there is. */
export interface Bar {
  what: string;
  was: number;
  is: number;
}

/** Something the player can have with one press of a button. */
export interface Card {
  name: string;
  picture: Picture;
  /** For a ship, how she compares with the one the player has. */
  bars?: Bar[];
  /** What it costs in gold, which is nothing for what is owned already. */
  price: number;
  /** What pressing it sends to the server. */
  commands: Command[];
}

/** What a gun does to a hull in a second of steady firing. */
const harm = (id: GunId) => damageOf(GUNS[id]) / GUNS[id].reload;

/** A ship's strengths: her hull, what she can fire to one side, how fast she is and how quickly she turns. `guns` is what stands on each mount. */
function strengths(kind: KindId, guns: (GunId | null | undefined)[], speed = 1, turn = 1): Record<string, number> {
  const d = kindDef(kind);
  const toOneSide = d.guns!.mounts.map((m, i) => (sideOf(m) !== 0 && guns[i] ? harm(guns[i]) : 0));
  return { Hull: d.health!.max, Firepower: toOneSide.reduce((a, b) => a + b, 0), Speed: d.sails!.speed * speed, Turning: d.sails!.turn * turn };
}
const asBuilt = (kind: KindId) => strengths(kind, kindDef(kind).guns!.mounts.map((m) => m.standard));

/** How a new ship of a kind compares with the one the player has now, upgrades and all. Without a kind, the ship they have, as she is. */
export function barsFor(ship: Ship, to?: KindId): Bar[] {
  const { cloth, rudder } = ship.sails.fitted;
  const was = strengths(ship.kind, ship.guns.mounts.map((m) => m.gun), SAILCLOTH[cloth].speed, RUDDERS[rudder].turn);
  const is = to ? asBuilt(to) : was;
  const all = (Object.keys(SHIPS) as KindId[]).map(asBuilt);
  const best = (what: string) => Math.max(was[what], ...all.map((one) => one[what]));
  return Object.keys(is).map((what) => ({ what, was: was[what] / best(what), is: is[what] / best(what) }));
}

/** The card for buying a kind of ship, beside the one the player is sailing. */
function shipCard(ship: Ship, to: KindId): Card {
  return {
    name: kindDef(to).name,
    picture: to as Picture,
    bars: barsFor(ship, to),
    price: kindDef(to).hull!.price!,
    commands: [{ c: 'buy-ship', kind: to }],
  };
}

// --- The labels on a ship ------------------------------------------------------------------

/** Metres forward of midships, to starboard, and above the water. The last is left out for a gun, which is as high as the deck it stands on. */
export type Place = [x: number, y: number, high?: number];

/** One mount, for its tile in the tray: what stands on it, and where it is. */
export interface Slot {
  mount: number;
  /** What the mount is called: "Port gun 2". */
  name: string;
  /** Which of her mounts it is among: "Port". */
  group: string;
  gun: GunId | null;
  broken: boolean;
  at: Place;
}

export type TopicKey = MountType | PartSlot | 'hull';

/** One label on the ship, and what it opens. */
export interface Topic {
  key: TopicKey;
  title: string;
  picture: Picture;
  /** Where its line starts on a ship seen from starboard, and how far off the label stands, in pixels right and down. */
  at: Place;
  off: [number, number];
  /** For guns, every mount of the sort, from the bow. Empty for a part there is only one of. */
  slots: Slot[];
  /** The name of what she has, for a part there is only one of. */
  has: string;
  /** What the cheapest thing under it costs that is better than what she has, or Infinity if there is none. */
  upgrade: number;
}

/** What an item costs a player: nothing if they have one that is not fitted. */
const costTo = (who: Player, sort: ItemSort, id: string) => (countOf(who.inventory, sort, id) ? 0 : priceOf(sort, id)!);

/** The label for her guns of one sort. */
function gunTopic(ship: Ship, type: MountType, who: Player): Topic[] {
  const { mounts } = def(ship, 'guns');
  const mine = mounts.flatMap((m, i) => (m.type === type ? [i] : [])).sort((a, b) => mounts[b].x - mounts[a].x);
  const standing = mine.map((i) => ship.guns.mounts[i].gun).filter((id) => id !== null);
  if (!standing.length) return [];
  const count = [0, 0, 0];
  const slots = mine.map((mount): Slot => {
    const { gun, wrecked } = ship.guns.mounts[mount];
    const side = type === 'turret' ? 2 : (sideOf(mounts[mount]) ?? 2);
    const nth = ++count[side];
    const group = type === 'bow' ? 'Bow' : type === 'turret' ? (nth === 1 ? 'Forward' : 'After') : side ? 'Starboard' : 'Port';
    return { mount, name: type === 'bow' ? 'Bow battery' : `${group} ${type}${type === 'gun' || type === 'battery' ? ` ${nth}` : ''}`, group, gun, broken: !!wrecked, at: [mounts[mount].x, mounts[mount].y, mounts[mount].high] };
  });
  const middle = slots.filter((d) => d.at[1] >= 0);
  const better = standing.flatMap((id) => (GUNS[id] as GunDef).upgradeTo ?? []);
  return [{
    key: type,
    title: { gun: 'Guns', turret: 'Turrets', tube: 'Torpedoes', battery: 'Batteries', bow: 'Bow guns' }[type],
    picture: standing[0],
    at: type === 'turret' ? slots[0].at : middle[middle.length >> 1].at,
    off: type === 'turret' ? [70, -95] : type === 'bow' ? [-40, -120] : [10, 105],
    slots,
    has: '',
    upgrade: Math.min(...better.map((id) => costTo(who, 'gun', id))),
  }];
}

/** The label for her sails or her rudder. */
function partTopic(ship: Ship, slot: PartSlot, at: Place, off: [number, number], who: Player): Topic {
  const all = partChoices(ship, slot, who);
  const { name, picture, sort } = all.find((c) => c.look === 'fitted')!;
  const price = (id: string) => partDef(slot, id)!.price;
  const better = all.filter((c) => price(c.id) > price(ship.sails.fitted[slot]));
  return { key: slot, title: sort, picture, at, off, slots: [], has: name, upgrade: Math.min(...better.map((c) => costTo(who, slot, c.id))) };
}

/** Every label on a ship, for the player who is looking at her. */
export function topicsOf(ship: Ship, who: Player): Topic[] {
  const { hull, sails } = kindDef(ship.kind) as Required<ReturnType<typeof kindDef>>;
  const main = [...sails.masts].sort((a, b) => b.yard - a.yard)[0];
  return [
    ...gunTopic(ship, 'gun', who),
    ...gunTopic(ship, 'battery', who),
    ...gunTopic(ship, 'bow', who),
    ...gunTopic(ship, 'turret', who),
    ...gunTopic(ship, 'tube', who),
    main ? partTopic(ship, 'cloth', [main.x + 0.6, 0, hull.height + main.yard * 1.75], [-265, -30], who) : partTopic(ship, 'cloth', [-7.8, 0, 8.2], [-60, -90], who),
    partTopic(ship, 'rudder', [-hull.length * 0.48, 0, 0.6], [-120, 62], who),
    { key: 'hull', title: 'Hull', picture: ship.kind as Picture, at: [hull.length * 0.42, 0, hull.height * 0.6], off: [135, 62], slots: [], has: `${kindDef(ship.kind).name} hull`, upgrade: Infinity },
  ];
}

/** What is broken on her, and where. */
export function brokenOn(ship: Ship): { name: string; at: Place }[] {
  const masts = def(ship, 'sails').masts.length;
  const names = { mast: masts > 1 ? ['Foremast', 'Mainmast', 'Mizzenmast'] : ['Mast'], funnel: ['Forward funnel', 'After funnel'], house: ['Bridge'], rudder: ['Rudder'], gun: [] as string[] };
  return spotsOf(ship.kind).filter((s) => isBroken(ship, s.sort, s.n)).map((s) => ({
    name: `${names[s.sort][s.n] ?? 'Gun'} ${s.sort === 'gun' ? 'knocked out' : 'broken'}`,
    at: [s.x, s.y, s.sort === 'mast' ? def(ship, 'hull').height + 1.5 : s.sort === 'rudder' ? 0.8 : Math.min(s.top, 6)],
  }));
}

// --- What the refit screen has open ----------------------------------------------------------

// The screen is only ever open while the player is at a helm (see takeWorld in actions.ts), so for everything below there is a ship they are sailing.

/** The player's ship of a kind, if they own one: the one they are sailing, or one that is laid up. */
export function ownShip(s: State, kind: KindId): Ship | undefined {
  return [s.me.ship!, ...s.me.laidUp].find((ship) => ship.kind === kind);
}

const forShow = new Map<KindId, Ship>();
/** The ship the refit screen shows: one of the player's, or a new one of a kind they might buy. */
export function shipShown(s: State): Ship {
  const kind = s.refit?.looking;
  if (!kind) return s.me.ship!;
  const own = ownShip(s, kind);
  if (own) return own;
  let ship = forShow.get(kind);
  if (!ship) forShow.set(kind, (ship = shipApart(kind)));
  return ship;
}

/** Is the ship that is shown one the player might buy, and not one of their own? */
export function isForSale(s: State): boolean {
  const kind = s.refit?.looking;
  return !!kind && !ownShip(s, kind);
}

/** The labels on the ship that is shown. */
export function topicsShown(s: State): Topic[] {
  return topicsOf(shipShown(s), s.me);
}

/** Every kind of ship there is to have, the cheapest first, and before them any the player owns that is not for sale. They are always in this order. */
export function fleetOf(s: State): KindId[] {
  const price = (k: KindId) => kindDef(k).hull!.price ?? 0;
  return (Object.keys(SHIPS) as KindId[]).filter((k) => price(k) || ownShip(s, k)).sort((a, b) => price(a) - price(b));
}

/** The label that is open, if one is. */
export function topicOpen(s: State): Topic | undefined {
  return s.refit?.topic ? topicsShown(s).find((t) => t.key === s.refit!.topic) : undefined;
}

/** The mounts that are chosen: one, or all there are under the open label. None for a part that has no mounts. */
function mountsChosen(s: State): number[] {
  const gun = s.refit?.gun ?? null;
  if (gun === null) return [];
  return gun === 'all' ? (topicOpen(s)?.slots ?? []).map((slot) => slot.mount) : [gun];
}

/** Everything that could go in the slot that is chosen, or nothing if none is. A part there is only one of is chosen as soon as its label is open. On a ship that is not the player's it is only what she comes with. */
export function choicesShown(s: State): Choice[] {
  const topic = topicOpen(s);
  if (!topic) return [];
  const ship = shipShown(s);
  const mounts = mountsChosen(s);
  if (topic.slots.length && !mounts.length) return [];
  const all = topic.slots.length ? gunChoices(ship, mounts, s.me) : topic.key === 'hull' ? hullChoices(ship) : partChoices(ship, topic.key as PartSlot, s.me);
  if (!isForSale(s)) return all;
  const comes = (c: Choice) => (topic.slots.length ? mounts.some((i) => ship.guns.mounts[i].gun === c.id) : c.look === 'fitted');
  return all.filter(comes).map((c) => ({ ...c, look: 'fitted', price: 0, owned: '', commands: [] }));
}

/** The choice whose card is up: the one that was picked, or else what is fitted. */
export function choiceShown(s: State, all: Choice[] = choicesShown(s)): Choice | undefined {
  return all.find((c) => c.id === s.refit?.picked) ?? all.find((c) => c.look === 'fitted') ?? all[0];
}

/** What the button on the refit screen would do now: buy the ship that is looked at, or fit what is picked. Null if there is nothing to be done. */
export function offered(s: State): Card | null {
  if (!s.refit || s.refit.menu) return null;
  if (!s.refit.topic) return isForSale(s) ? shipCard(s.me.ship!, s.refit.looking!) : null;
  const choice = choiceShown(s);
  return choice && choice.look !== 'fitted' && choice.look !== 'locked' ? choice : null;
}

/** The ship that is shown, as she would be with what is picked. */
export function shipTried(s: State): Ship {
  const ship = shipShown(s);
  const choice = offered(s) && s.refit!.topic ? choiceShown(s) : undefined;
  if (!choice || choice.id !== s.refit!.picked) return ship;
  const { topic } = s.refit!;
  if (topic === 'cloth' || topic === 'rudder') return { ...ship, sails: { ...ship.sails, fitted: { ...ship.sails.fitted, [topic]: choice.id } } };
  const on = lacking(ship, mountsChosen(s), choice.id);
  return { ...ship, guns: { ...ship.guns, mounts: ship.guns.mounts.map((g, i) => (on.includes(i) ? { ...g, gun: choice.id as GunId, wrecked: undefined } : g)) } };
}
