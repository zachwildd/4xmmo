import type { OrderSort } from '../components/orders.ts';
import type { KindDef } from '../kinds.ts';
import { broadside, GUNS } from './guns.ts';

// What sails. Add a ship by adding a row. A row's hull says what a player pays in gold to change
// their ship for one of this kind, and which kinds one of this kind may be changed for.

/** Where the Reaver's gun bastions stand: how far forward of midships, how far out from her middle line the bastion is, and how far out the muzzle of the cannon she carries there as standard. */
const REAVER_BASTIONS = [
  [9, 3.5, 4.5],
  [4.5, 3.7, 4.8],
  [0, 3.8, 4.85],
  [-4.5, 3.8, 4.8],
  [-9, 3.55, 4.6],
];

/** Where the Galleass's batteries are: how far forward of midships the middle of each is, and half her breadth there, which is where its muzzles are. */
const GALLEASS_BATTERIES = [[21, 6.9], [16.6, 7.24], [12.2, 7.37], [7.8, 7.5], [3.4, 7.5], [-1, 7.49], [-5.4, 7.43], [-9.8, 7.27], [-14.2, 6.98], [-18.6, 6.5]];

/** What any ship can be told to do. */
const SHIP_ORDERS: OrderSort[] = ['move', 'attack'];

export const SHIPS = {
  /** Small, quick and nimble, but fragile. Runs when you get close. */
  sloop: {
    name: 'Sloop',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: { length: 20, beam: 6, height: 3, price: 300 },
    sails: { speed: 1.25, accel: 1.4, turn: 1.5, masts: [{ x: 1.5, yard: 6 }] },
    health: { max: 50 },
    guns: { mounts: broadside('light-cannon', [3, -3], 6) },
    patrol: { behaviour: 'flee', faction: 'pirates', weight: 4 },
  },
  /** A small ship with room to grow: three mounts a side, and a gun on only the foremost of each when she is new. Nobody sails one but a player, and she has no price, since she is not for sale. */
  cutter: {
    name: 'Cutter',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: { length: 20, beam: 6, height: 3 },
    sails: { speed: 1.25, accel: 1.4, turn: 1.5, masts: [{ x: 1.5, yard: 6 }] },
    health: { max: 50 },
    guns: { mounts: broadside('light-cannon', [4, 0, -4], 6, [0]) },
  },
  /** The all-rounder. Also what a player starts with. */
  brig: {
    name: 'Brig',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: { length: 28, beam: 8, height: 3.6, price: 600 },
    sails: {
      speed: 1,
      accel: 1,
      turn: 1,
      masts: [
        { x: 6.5, yard: 6.8 },
        { x: -4.5, yard: 8 },
      ],
    },
    health: { max: 100 },
    guns: { mounts: broadside('cannon', [5.5, 1, -3.5, -8], 8) },
    patrol: { behaviour: 'wander', faction: 'navy', weight: 4 },
  },
  /** Huge, slow and very hard to sink. Holds its course. */
  galleon: {
    name: 'Galleon',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: { length: 42, beam: 12, height: 4.6, price: 1500 },
    sails: {
      speed: 0.7,
      accel: 0.6,
      turn: 0.55,
      masts: [
        { x: 12, yard: 8.5 },
        { x: 1, yard: 11.5 },
        { x: -11, yard: 9 },
      ],
    },
    health: { max: 240 },
    guns: { mounts: broadside('heavy-cannon', [14, 9.5, 5, 0.5, -4, -8.5, -13], 12) },
    patrol: { behaviour: 'steady', faction: 'traders', weight: 2 },
  },
  /** A corsair of no period: a gun bastion swelling from her side at every gun, an iron ram and two horns astern. Her guns swing wide. Nobody sails one but a player, for now. */
  reaver: {
    name: 'Reaver',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: {
      length: 30,
      beam: 7.4,
      height: 3.4,
      price: 1000,
      // Her body, a bastion on each side for every gun, and her ram. Her horns are for show.
      circles: [
        [11, 0, 2.8],
        [5.5, 0, 3.6],
        [0, 0, 3.7],
        [-5.5, 0, 3.6],
        [-11, 0, 3.3],
        ...REAVER_BASTIONS.flatMap(([x, y]): [number, number, number][] => [[x, -y, 1.3], [x, y, 1.3]]),
        [17, 0, 1.6],
      ],
    },
    sails: {
      speed: 1.1,
      accel: 1.1,
      turn: 0.95,
      masts: [
        { x: 7, yard: 6.6 },
        { x: -4.5, yard: 7.6 },
      ],
    },
    health: { max: 120 },
    guns: {
      // Each gun turns about a place as far in from its muzzle as a cannon is long.
      mounts: REAVER_BASTIONS.flatMap(([x, , muzzle]) => [
        { x, y: -(muzzle - GUNS.cannon.length), face: -Math.PI / 2, arc: 0.9, type: 'gun' as const, takes: 2 as const, standard: 'cannon' as const },
        { x, y: muzzle - GUNS.cannon.length, face: Math.PI / 2, arc: 0.9, type: 'gun' as const, takes: 2 as const, standard: 'cannon' as const },
      ]),
    },
  },
  /**
   * The great ship of the Iron Reavers, and the longest afloat: ten batteries a side below her deck
   * and one at her bow, three slanting sails, and as slow to turn as she is to sink. She is a
   * capital ship, and is meant to be far stronger than any other. Nobody sails one but a player.
   */
  galleass: {
    name: 'Galleass',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: {
      length: 68,
      beam: 15,
      height: 4.6,
      price: 5000,
      // Too long for an oval: these follow her sides, bow first.
      circles: [
        [30, 0, 3], [25.5, 0, 5.7], [21, 0, 6.8], [16.5, 0, 7.2], [12, 0, 7.4], [7.5, 0, 7.5], [3, 0, 7.5], [-1.5, 0, 7.5],
        [-6, 0, 7.4], [-10.5, 0, 7.2], [-14.5, 0, 6.9], [-18.5, 0, 6.5], [-22.5, 0, 5.8], [-26.5, 0, 4.9], [-30, 0, 3.8], [-32.5, 0, 2],
      ],
    },
    sails: {
      speed: 0.6,
      accel: 0.4,
      turn: 0.4,
      masts: [
        { x: 25.2, yard: 7.6 },
        { x: 3.1, yard: 9.1 },
        { x: -16.1, yard: 6 },
      ],
    },
    health: { max: 400 },
    guns: {
      mounts: [
        ...GALLEASS_BATTERIES.flatMap(([x, half]) => [-1, 1].map((side) => ({ x, y: side * (half - GUNS.battery.length), face: (side * Math.PI) / 2, arc: 0.6, type: 'battery' as const, takes: 2 as const, standard: 'battery' as const }))),
        // Under the front of her forecastle.
        { x: 29.75, y: 0, face: 0, arc: 0.6, type: 'bow', takes: 2, high: 6.8, standard: 'bow-battery' },
      ],
    },
  },
  /**
   * A steel ship of the 1900s, and the first with no masts: long, narrow and fast, and slow to turn.
   * A gun turret stands on her middle line forward and another aft, each swinging well round on
   * either side, and a torpedo tube looks out of each side amidships. Her engine is her `sails` row
   * for now: how much sail she has set is how hard she is steaming. Nobody sails one but a player.
   */
  destroyer: {
    name: 'Destroyer',
    family: 'ship',
    orders: SHIP_ORDERS,
    hull: {
      length: 56,
      beam: 7,
      height: 3.4,
      price: 3000,
      // She is eight times as long as she is wide, which the oval of a hull left to itself would leave gaps in: these follow her sides, bow first.
      circles: [
        [27, 0, 0.8],
        [25.4, 0, 1.1],
        [23.3, 0, 1.5],
        [20.6, 0, 2],
        [17.3, 0, 2.6],
        [13.5, 0, 3.1],
        [9.5, 0, 3.4],
        [5.5, 0, 3.5],
        [1.5, 0, 3.5],
        [-2.5, 0, 3.5],
        [-6.5, 0, 3.5],
        [-10.5, 0, 3.5],
        [-14.5, 0, 3.4],
        [-18.5, 0, 3.2],
        [-22.5, 0, 2.8],
        [-25.8, 0, 2.1],
      ],
    },
    sails: { speed: 1.5, accel: 1.3, turn: 0.75, masts: [] },
    breakage: {
      also: [
        { sort: 'funnel', n: 0, x: 3.4, y: 0, r: 1.3, top: 8.5, health: 40 },
        { sort: 'funnel', n: 1, x: -7.8, y: 0, r: 1.3, top: 8.5, health: 40 },
        { sort: 'house', n: 0, x: 10.2, y: 0, r: 2.4, top: 7.4, health: 90 },
      ],
    },
    health: { max: 180 },
    guns: {
      mounts: [
        { x: 17, y: 0, face: 0, arc: 2.3, type: 'turret', takes: 2, standard: 'deck-gun' },
        // Each tube turns about a place near her middle line, so that the mouth of a tube three metres long is at her rail. One stands ahead of the other, each with the breadth of her deck to itself.
        { x: -0.5, y: -0.5, face: -Math.PI / 2, arc: 0.5, type: 'tube', takes: 2, standard: 'torpedo-tube' },
        { x: -3.5, y: 0.5, face: Math.PI / 2, arc: 0.5, type: 'tube', takes: 2, standard: 'torpedo-tube' },
        { x: -17, y: 0, face: Math.PI, arc: 2.3, type: 'turret', takes: 2, standard: 'deck-gun' },
      ],
    },
  },
} satisfies Record<string, KindDef>;
