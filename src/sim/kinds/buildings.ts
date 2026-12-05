import type { KindDef } from '../kinds.ts';

// What players put up: places to keep goods, and harbours to keep ships.

/**
 * How far a storehouse reaches. Meant to cover a whole island of ordinary size
 * (and its harbours), but still a distance: an island the size of a continent
 * needs several.
 */
const STOREHOUSE_RANGE = 600;

/** What every storehouse has: it holds more with each improvement, and supplies building sites all around it. */
const STOREHOUSE = {
  family: 'building',
  footprint: { size: [7, 5], radius: 4 },
  supply: { range: STOREHOUSE_RANGE },
} satisfies Partial<KindDef>;

export const BUILDINGS = {
  chest: {
    name: 'Storage chest',
    family: 'building',
    building: { cost: { timber: 2 }, site: 'land' },
    footprint: { size: [1.2, 0.9], radius: 0.8 },
    storage: { capacity: 200, open: true },
  },
  storehouse: { ...STOREHOUSE, name: 'Storehouse', building: { cost: { timber: 10, iron: 2 }, site: 'land', upgradeTo: 'storehouse-2' }, storage: { capacity: 2500, open: true } },
  'storehouse-2': { ...STOREHOUSE, name: 'Large storehouse', building: { cost: { timber: 24, iron: 6 }, site: 'land', upgradeTo: 'storehouse-3' }, storage: { capacity: 8000, open: true } },
  'storehouse-3': { ...STOREHOUSE, name: 'Great storehouse', building: { cost: { timber: 50, iron: 16 }, site: 'land' }, storage: { capacity: 25000, open: true } },
  'harbor-small': {
    name: 'Small harbour',
    family: 'building',
    building: { cost: { timber: 8, iron: 2 }, site: 'shore', upgradeTo: 'harbor-large' },
    pier: { tier: 'small' },
  },
  'harbor-large': {
    name: 'Large harbour',
    family: 'building',
    building: { cost: { timber: 20, iron: 6 }, site: 'shore' },
    pier: { tier: 'large' },
  },
} satisfies Record<string, KindDef>;
