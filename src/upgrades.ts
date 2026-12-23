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
import { partDef, partsFor, RUDDERS, SAILCLOTH } from './sim/kinds/parts.ts';
import type { ClothId, PartSlot, RudderId } from './sim/kinds/parts.ts';
import { SHIPS } from './sim/kinds/ships.ts';
import type { Picture } from './render3d/portraits.ts';
import { countOf, priceOf } from './sim/inventory.ts';
import type { Inventory, ItemSort } from './sim/inventory.ts';
import type { State } from './state.ts';

// What there is to see and to buy on the refit screen. She has a label for each thing about her
// that can be bettered, and a card says what the next better one is, what it changes and what it
// costs. Nothing here draws: render/refit.ts writes the page and render3d/yard.ts shows the ship.

/** One line of what an upgrade changes. `worse` marks a change for the worse. */
interface Change {
  what: string;
  to: string;
  worse?: boolean;
}

/** One of a ship's strengths beside that of the ship the player has now, each as a share of the best there is. */
export interface Bar {
  what: string;
  was: number;
  is: number;
}

export interface Card {
  /** What part of her it is for: "Guns". */
  title: string;
  name: string;
  picture: Picture;
  changes: Change[];
  /** For a ship, how she compares with the one the player has. */
  bars?: Bar[];
  /** What it costs in gold, or null if she has it already and there is nothing better. */
  price: number | null;
  /** What buying it sends to the server. */
  commands: Command[];
}

/** A card for a player with this inventory: whatever it fits that they have not got is bought first, and that is what it costs. */
function withBuying(card: Card, inventory: Inventory): Card {
  if (card.price === null) return card;
  const wanted = new Map<string, { sort: ItemSort; item: string; n: number }>();
  for (const c of card.commands) {
    if (c.c !== 'fit' && c.c !== 'fit-part') return card;
    const [sort, item] = c.c === 'fit' ? (['gun', c.gun] as const) : ([c.slot, c.part] as const);
    wanted.set(`${sort} ${item}`, { sort, item, n: (wanted.get(`${sort} ${item}`)?.n ?? 0) + 1 });
  }
  const missing = [...wanted.values()].map((w) => ({ ...w, n: w.n - countOf(inventory, w.sort, w.item) })).filter((w) => w.n > 0);
  return { ...card, price: missing.reduce((sum, w) => sum + priceOf(w.sort, w.item)! * w.n, 0), commands: [...missing.map((w) => ({ c: 'buy' as const, ...w })), ...card.commands] };
}

/** How much more or less one number is than another, as "+25%". */
function percent(was: number, is: number): string {
  const by = Math.round((is / was - 1) * 100);
  return `${by < 0 ? '−' : '+'}${Math.abs(by)}%`;
}

/** The change from one number to another, or nothing if they are the same. */
function change(what: string, was: number, is: number, text: string, lowerIsBetter = false): Change[] {
  return was === is ? [] : [{ what, to: text, worse: is > was === lowerIsBetter }];
}

const hits = (gun: GunDef) => gun.power * (gun.barrels ?? 1);
const GUN_TITLES: Record<MountType, string> = { gun: 'Guns', turret: 'Turrets', tube: 'Torpedoes', battery: 'Batteries', bow: 'Bow guns' };

/** Is this a gun that is neither the better of another nor has a better one, as an RPG is? It is bought in place of the gun on a mount, and not as an upgrade of it. */
const standsAlone = (id: GunId) => !(GUNS[id] as GunDef).upgradeTo && !Object.values(GUNS).some((g: GunDef) => g.upgradeTo === id);

/** The card for all her guns of one sort. They are changed as a set, for the next better gun than the first that has one. A gun that stands alone is left where it is. */
function gunCard(ship: Ship, type: MountType): Card[] {
  const mounts = def(ship, 'guns').mounts.flatMap((m, i) => (m.type === type ? [i] : []));
  const standing = mounts.map((i) => ship.guns.mounts[i].gun).filter((gun) => gun !== null);
  const first = standing.find((gun) => (GUNS[gun] as GunDef).upgradeTo) ?? standing[0];
  if (!first) return [];
  const was: GunDef = GUNS[first];
  // A sort of gun with nothing better to buy, as torpedo tubes are, has no card unless it was itself bought.
  if (!was.upgradeTo) return Object.values(GUNS).some((g: GunDef) => g.upgradeTo === first) ? [{ title: GUN_TITLES[type], name: was.name, picture: first, changes: [], price: null, commands: [] }] : [];
  const to = was.upgradeTo as GunId;
  const is: GunDef = GUNS[to];
  const changing = mounts.filter((mount) => {
    const { gun } = ship.guns.mounts[mount];
    return gun !== to && !(gun && standsAlone(gun));
  });
  return [{
    title: GUN_TITLES[type],
    name: is.name,
    picture: to,
    changes: [
      ...change('Damage', hits(was), hits(is), percent(hits(was), hits(is))),
      ...change('Reload', was.reload, is.reload, `${was.reload} → ${is.reload} s`, true),
      ...change('Range', was.range, is.range, `${was.range} → ${is.range} m`),
    ],
    price: changing.length * is.price,
    commands: changing.map((mount) => ({ c: 'fit', ship: ship.id, mount, gun: to })),
  }];
}

/** The cards for the guns that could stand on one mount in place of the one there: every gun that stands alone, and, where one of those stands now, the gun the mount had when she was new. */
function cardsInstead(ship: Ship, mount: number): Card[] {
  const m = def(ship, 'guns').mounts[mount];
  const has = ship.guns.mounts[mount].gun;
  if (!has) return [];
  const was: GunDef = GUNS[has];
  const hole = (gun: GunDef) => {
    const shot = kindDef(gun.shot as KindId);
    return shot.cannonball?.hole ?? shot.torpedo?.hole ?? 0;
  };
  return (Object.keys(GUNS) as GunId[])
    .filter((id) => id !== has && GUNS[id].type === m.type && GUNS[id].size <= m.takes && (standsAlone(id) || (standsAlone(has) && id === m.standard)))
    .map((id) => {
      const is: GunDef = GUNS[id];
      return {
        title: GUN_TITLES[m.type],
        name: is.name,
        picture: id,
        changes: [
          ...change('Damage', harmOf(was), harmOf(is), `${damageOf(was)} → ${damageOf(is)}`),
          ...change('Hole', hole(was), hole(is), `${hole(was)} → ${hole(is)} m`),
          ...change('Reload', was.reload, is.reload, `${was.reload} → ${is.reload} s`, true),
          ...change('Range', was.range, is.range, `${was.range} → ${is.range} m`),
        ],
        price: is.price,
        commands: [{ c: 'fit', ship: ship.id, mount, gun: id }],
      };
    });
}

/** The card for her sails or her rudder: the next dearer than what she has. A ship with no masts has engines where others have sails. */
function partCard(ship: Ship, slot: PartSlot): Card {
  const steam = slot === 'cloth' && def(ship, 'sails').masts.length === 0;
  const title = slot === 'rudder' ? 'Rudder' : steam ? 'Engines' : 'Sails';
  const picture = slot === 'rudder' ? 'wheel' : steam ? 'propeller' : 'sails';
  const called = (id: string) => (steam ? 'Tuned engines' : partDef(slot, id)!.name);
  const has = ship.sails.fitted[slot];
  const price = (id: string) => partDef(slot, id)!.price;
  const to = partsFor(slot).filter((id) => price(id) > price(has)).sort((a, b) => price(a) - price(b))[0];
  if (!to) return { title, name: called(has), picture, changes: [], price: null, commands: [] };
  const [cloth, rudder] = [SAILCLOTH[to as ClothId], RUDDERS[to as RudderId]];
  const [hasCloth, hasRudder] = [SAILCLOTH[ship.sails.fitted.cloth], RUDDERS[ship.sails.fitted.rudder]];
  const changes = slot === 'cloth'
    ? [...change('Speed', hasCloth.speed, cloth.speed, percent(hasCloth.speed, cloth.speed)), ...change('Acceleration', hasCloth.accel, cloth.accel, percent(hasCloth.accel, cloth.accel))]
    : change('Turning', hasRudder.turn, rudder.turn, percent(hasRudder.turn, rudder.turn));
  return { title, name: called(to), picture, changes, price: price(to), commands: [{ c: 'fit-part', ship: ship.id, slot, part: to }] };
}

/** What a gun does to a hull each time it fires. */
function harmOf(gun: GunDef): number {
  const shot = kindDef(gun.shot as KindId);
  return (shot.cannonball?.damage ?? shot.torpedo?.damage ?? 0) * hits(gun);
}

/** What a gun does to a hull in a second of steady firing. */
const harm = (id: GunId) => harmOf(GUNS[id]) / GUNS[id].reload;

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
    title: 'New ship',
    name: kindDef(to).name,
    picture: to as Picture,
    changes: [],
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
  /** The name of what she has. */
  has: string;
  /** The same, and after an arrow what it can be changed for. */
  heading: string;
  text: string;
  facts: string[];
  /** For guns, every mount of the sort, from the bow. Empty for a part there is only one of. */
  slots: Slot[];
  /** The best there is to buy, and for guns the same for one gun by itself. */
  card: Card | null;
  one: (mount: number) => Card | null;
}

/** What a shot from a gun does, as "18 × 2" for one with two barrels. */
function damageOf(gun: GunDef): string {
  const shot = kindDef(gun.shot as KindId);
  return `${+((shot.cannonball?.damage ?? shot.torpedo?.damage ?? 0) * gun.power).toFixed(1)}${gun.barrels ? ` × ${gun.barrels}` : ''}`;
}

const fact = (what: string, value: string | number) => `<span>${what} <b>${value}</b></span>`;
/** What a card would change, as HTML. */
export const changesOf = (card: Card) => card.changes.map((c) => `<span class="${c.worse ? 'worse' : 'better'}">${c.what} <b>${c.to}</b></span>`);

const forSale = (card: Card) => (card.price === null ? null : card);
const arrow = (has: string, next: string) => `${has} <span>→</span> ${next}`;

/** The label for her guns of one sort. It tells of the one on the mount `picked`, or of the first that can be bettered. */
function gunTopic(ship: Ship, type: MountType, own: boolean, picked: number | null): Topic[] {
  const { mounts } = def(ship, 'guns');
  const mine = mounts.flatMap((m, i) => (m.type === type ? [i] : [])).sort((a, b) => mounts[b].x - mounts[a].x);
  const [all] = gunCard(ship, type);
  const standing = mine.map((i) => ship.guns.mounts[i].gun).filter((id) => id !== null);
  if (!standing.length) return [];
  const one = picked !== null && mine.includes(picked) ? ship.guns.mounts[picked].gun : null;
  const has = one ?? standing.find((id) => (GUNS[id] as GunDef).upgradeTo) ?? standing[0];
  const row: GunDef = GUNS[has];
  const next = own ? (row.upgradeTo as GunId | undefined) : undefined;
  const count = [0, 0, 0];
  const slots = mine.map((mount): Slot => {
    const { gun: id, wrecked } = ship.guns.mounts[mount];
    const side = type === 'turret' ? 2 : (sideOf(mounts[mount]) ?? 2);
    const nth = ++count[side];
    const name = type === 'bow' ? 'Bow battery' : type === 'turret' ? (nth === 1 ? 'Forward turret' : 'After turret') : `${side ? 'Starboard' : 'Port'} ${type === 'tube' ? 'tube' : `${type} ${nth}`}`;
    return { mount, name: `${name}: ${wrecked ? 'knocked out' : id ? GUNS[id].name.toLowerCase() : 'empty'}`, group: type === 'bow' ? 'Bow' : type === 'turret' ? (nth === 1 ? 'Forward' : 'After') : side ? 'Starboard' : 'Port', gun: id, broken: !!wrecked, at: [mounts[mount].x, mounts[mount].y, mounts[mount].high] };
  });
  const middle = slots.filter((d) => d.at[1] >= 0);
  return [{
    key: type,
    title: GUN_TITLES[type],
    picture: has,
    at: type === 'turret' ? slots[0].at : middle[middle.length >> 1].at,
    off: type === 'turret' ? [70, -95] : type === 'bow' ? [-40, -120] : [10, 105],
    has: row.name,
    heading: next ? arrow(row.name, GUNS[next].name) : row.name,
    text: '',
    facts: ([['Damage', damageOf], ['Reload', (g) => `${g.reload} s`], ['Range', (g) => `${g.range} m`]] as [string, (g: GunDef) => string][]).map(([what, of]) => {
      const better = next ? of(GUNS[next]) : of(row);
      return better === of(row) ? fact(what, better) : `<span class="${what === 'Reload' && GUNS[next!].reload > row.reload ? 'worse' : 'better'}">${what} <b>${of(row)} → ${better}</b></span>`;
    }),
    slots,
    card: own && all ? forSale(all) : null,
    one: (mount) => {
      const id = ship.guns.mounts[mount].gun;
      const to = id && ((GUNS[id] as GunDef).upgradeTo as GunId | undefined);
      return own && all && to ? { ...all, name: GUNS[to].name, price: GUNS[to].price, commands: [{ c: 'fit', ship: ship.id, mount, gun: to }] } : null;
    },
  }];
}

/** Every label on a ship. What is for sale is only offered for the player's own, and what is in their `inventory` they need not buy. */
export function topicsOf(ship: Ship, own: boolean, picked: number | null, inventory: Inventory): Topic[] {
  const priced = (card: Card | null) => card && withBuying(card, inventory);
  const { hull, sails, health } = kindDef(ship.kind) as Required<ReturnType<typeof kindDef>>;
  const nothing = { slots: [], one: () => null };
  const main = [...sails.masts].sort((a, b) => b.yard - a.yard)[0];
  const part = (slot: 'cloth' | 'rudder', plain: string, at: Place, off: [number, number], text: string): Topic => {
    const card = partCard(ship, slot);
    const buying = own ? forSale(card) : null;
    const has = card.price === null ? card.name : plain;
    return { ...nothing, key: slot, title: card.title, picture: card.picture, at, off, card: buying, has, heading: buying ? arrow(has, card.name) : has, facts: buying ? changesOf(card) : [], text: buying ? '' : text };
  };
  const topics: Topic[] = [
    ...gunTopic(ship, 'gun', own, picked),
    ...gunTopic(ship, 'battery', own, picked),
    ...gunTopic(ship, 'bow', own, picked),
    ...gunTopic(ship, 'turret', own, picked),
    ...gunTopic(ship, 'tube', own, picked),
    main
      ? part('cloth', 'Canvas sails', [main.x + 0.6, 0, hull.height + main.yard * 1.75], [-265, -30], 'They drive her. Shoot away a mast and she slows.')
      : part('cloth', 'Standard engines', [-7.8, 0, 8.2], [-60, -90], 'They drive her. Lose a funnel and she slows.'),
    part('rudder', 'Plain rudder', [-hull.length * 0.48, 0, 0.6], [-120, 62], 'It turns her. Broken, she answers slowly.'),
    {
      ...nothing, key: 'hull', title: 'Hull', picture: ship.kind as Picture, at: [hull.length * 0.42, 0, hull.height * 0.6], off: [135, 62], card: null, has: `${kindDef(ship.kind).name} hull`,
      heading: `Hull <span>${Math.round(ship.health.hp)} of ${health.max}</span>`, facts: [fact('Length', `${hull.length} m`), fact('Beam', `${hull.beam} m`)],
      text: '',
    },
  ];
  return topics.map((t) => ({ ...t, card: priced(t.card), one: (mount) => priced(t.one(mount)) }));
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

/** The player's ship of a kind, if they own one: the one they are sailing, or one that is laid up. */
export function ownShip(s: State, kind: KindId): Ship | undefined {
  return [s.me.ship, ...s.me.laidUp].find((ship) => ship.kind === kind);
}

const forShow = new Map<KindId, Ship>();
/** The ship the refit screen shows: one of the player's, or a new one of a kind they might buy. */
export function shipShown(s: State): Ship {
  const kind = s.refit?.looking;
  if (!kind) return s.me.ship;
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
  return topicsOf(shipShown(s), !isForSale(s), s.refit?.gun ?? null, s.me.inventory);
}

/** What the cheapest thing costs that would better a ship, or Infinity if she has the best of everything. */
export function cheapest(topics: Topic[]): number {
  return Math.min(...topics.flatMap((t) => [t.card, ...t.slots.map((slot) => t.one(slot.mount))]).map((card) => card?.price ?? Infinity));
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

/** What the button on the refit screen would buy now: the ship that is looked at, or the better guns or part of the open label. Null if there is nothing to buy. */
export function offered(s: State): Card | null {
  if (!s.refit) return null;
  const topic = topicOpen(s);
  if (!topic) return isForSale(s) ? shipCard(s.me.ship, s.refit.looking!) : null;
  return s.refit.gun === null ? topic.card : topic.one(s.refit.gun);
}

/** What else the gun that is chosen could be changed for, besides its upgrade. Nothing with no gun chosen, or on a ship that is not the player's. */
export function offeredInstead(s: State): Card[] {
  const gun = s.refit?.gun ?? null;
  return gun === null || !topicOpen(s) || isForSale(s) ? [] : cardsInstead(shipShown(s), gun).map((card) => withBuying(card, s.me.inventory));
}
