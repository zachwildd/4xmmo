import { dropItems } from './components/stack.ts';
import type { Game, Player, World } from './game.ts';
import { addItem, createStorage, removeItem, storageStacks } from './items.ts';
import type { ItemId, Storage } from './items.ts';
import { shipSpeed } from './ship.ts';
import type { Ship } from './ship.ts';
import { HOME, islandRadius, layoutHarbor, nearIsland, pierClosest } from './islands.ts';
import type { Harbor, HarborTier } from './islands.ts';

// Construction, modelled on Factorio's blueprints.
//
// Placing a structure costs nothing and builds nothing: it leaves a ghost, a
// plan drawn on the ground. Ghosts are then built for you, out of materials
// carried from your ship's hold while she lies stopped nearby. The same goes
// for upgrades and for taking things down: you mark the job, and the crew does
// it when a ship is there to supply or receive the materials.

export type StructureKind = 'chest' | 'storehouse' | 'storehouse-2' | 'storehouse-3' | 'harbor-small' | 'harbor-large';
export type Cost = Partial<Record<ItemId, number>>;

export interface StructureDef {
  kind: StructureKind;
  name: string;
  cost: Cost;
  /** Where it may stand: on an island, or running out to sea from a shoreline. */
  site: 'land' | 'shore';
  /** What it can be improved into. */
  upgradeTo?: StructureKind;
  /** Harbours only. */
  tier?: HarborTier;
  /** Storage structures only: capacity. */
  storage?: number;
  /** Land structures: footprint in metres, and the radius kept clear around the centre. */
  size?: [number, number];
  radius?: number;
  /** Storehouses: building sites within this distance are supplied from what is stored here. */
  supplyRange?: number;
}

/**
 * How far a storehouse reaches. Meant to cover a whole island of ordinary size
 * (and its harbours), but still a distance: an island the size of a continent
 * needs several.
 */
export const STOREHOUSE_RANGE = 600;

export const STRUCTURES: Record<StructureKind, StructureDef> = {
  chest: { kind: 'chest', name: 'Storage chest', cost: { timber: 2 }, site: 'land', storage: 200, size: [1.2, 0.9], radius: 0.8 },
  // Storehouses hold more with each improvement, and supply building sites all around them.
  storehouse: { kind: 'storehouse', name: 'Storehouse', cost: { timber: 10, iron: 2 }, site: 'land', storage: 2500, size: [7, 5], radius: 4, supplyRange: STOREHOUSE_RANGE, upgradeTo: 'storehouse-2' },
  'storehouse-2': { kind: 'storehouse-2', name: 'Large storehouse', cost: { timber: 24, iron: 6 }, site: 'land', storage: 8000, size: [7, 5], radius: 4, supplyRange: STOREHOUSE_RANGE, upgradeTo: 'storehouse-3' },
  'storehouse-3': { kind: 'storehouse-3', name: 'Great storehouse', cost: { timber: 50, iron: 16 }, site: 'land', storage: 25000, size: [7, 5], radius: 4, supplyRange: STOREHOUSE_RANGE },
  'harbor-small': { kind: 'harbor-small', name: 'Small harbour', cost: { timber: 8, iron: 2 }, site: 'shore', upgradeTo: 'harbor-large', tier: 'small' },
  'harbor-large': { kind: 'harbor-large', name: 'Large harbour', cost: { timber: 20, iron: 6 }, site: 'shore', tier: 'large' },
};

/** What the player can place from the build menu (bigger tiers are reached by upgrading). */
export const BUILDABLE: StructureKind[] = ['chest', 'storehouse', 'harbor-small'];

export interface Structure {
  id: number;
  kind: StructureKind;
  x: number;
  y: number;
  /** Chests: unused. Harbours: the direction the pier runs. */
  rot: number;
  /** A ghost is only a plan until its materials have been delivered. */
  built: boolean;
  /** Materials delivered so far toward the current job (building the ghost, or the upgrade). */
  delivered: Cost;
  /** Marked to be improved into this. */
  upgrade: StructureKind | null;
  /** Marked to be taken down. */
  demolish: boolean;
  /** The item the last delivery attempt could not find in the hold, for the HUD. */
  missing: ItemId | null;
  storage: Storage | null;
  /** Part of the world, not built by anyone: it cannot be removed. */
  fixed?: boolean;
}

/** The home harbour as a structure: already built, and permanent. */
export function homeStructure(): Structure {
  return { id: HOME.harbor.id, kind: 'harbor-large', x: HOME.pier.x0 + Math.cos(HOME.spawn.facing) * 8, y: HOME.pier.y0 + Math.sin(HOME.spawn.facing) * 8, rot: HOME.spawn.facing, built: true, delivered: {}, upgrade: null, demolish: false, missing: null, storage: null, fixed: true };
}

/** A ship supplies building sites within this distance while she is stopped. */
export const SUPPLY_RANGE = 90;
/** Seconds per unit of material carried to a site, or per structure taken down. */
export const WORK_TIME = 0.35;
const HARBOR_SPACING = 70;
const SHORE_SNAP = 30;

export function costEntries(cost: Cost): [ItemId, number][] {
  return (Object.entries(cost) as [ItemId, number][]).filter(([, n]) => n > 0);
}

/** What the structure's current job needs in total: the build cost for a ghost, the difference for an upgrade. */
export function jobCost(s: Structure): Cost {
  if (!s.built) return STRUCTURES[s.kind].cost;
  if (!s.upgrade) return {};
  const from = STRUCTURES[s.kind].cost;
  const out: Cost = {};
  for (const [item, n] of costEntries(STRUCTURES[s.upgrade].cost)) out[item] = Math.max(0, n - (from[item] ?? 0));
  return out;
}

/** 0..1: how much of the current job's material has arrived. */
export function jobProgress(s: Structure): number {
  let need = 0;
  let have = 0;
  for (const [item, n] of costEntries(jobCost(s))) {
    need += n;
    have += Math.min(n, s.delivered[item] ?? 0);
  }
  return need ? have / need : 1;
}

export function hasJob(s: Structure): boolean {
  return !s.built || s.upgrade !== null || s.demolish;
}

/** The harbour a harbour structure is, or would be once built (optionally as another kind). */
export function harborOf(s: Structure, kind: StructureKind = s.kind): Harbor | null {
  const tier = STRUCTURES[kind].tier;
  if (!tier) return null;
  const island = nearIsland(s.x - Math.cos(s.rot) * 4, s.y - Math.sin(s.rot) * 4, 0);
  if (!island) return null;
  return layoutHarbor(s.id, s.fixed ? HOME.harbor.name : `Harbour ${s.id}`, island, s.rot, tier);
}

/** The harbours standing among these structures: the home harbour first, then every one that has been built. */
export function harborsOf(structures: Structure[]): Harbor[] {
  const list: Harbor[] = [HOME.harbor];
  for (const s of structures) {
    const h = s.built && !s.fixed ? harborOf(s) : null;
    if (h) list.push(h);
  }
  return list;
}

// --- Placement ---------------------------------------------------------------------

export interface Placement {
  ok: boolean;
  /** Why not, when it is not. */
  reason: string;
  /** Where the structure would actually go: snapped to the grid, or to the shoreline. */
  x: number;
  y: number;
  rot: number;
}

/** How far from themselves a person can set something out to be built, in metres. */
export const BUILD_REACH = 6;

/**
 * Where a structure would go if placed at a point, and whether it may. `by` is whoever is
 * placing it: it has to go within their reach. Without one, only the ground is considered.
 */
export function checkPlacement(world: World, kind: StructureKind, x: number, y: number, by?: { x: number; y: number }): Placement {
  const p = fits(world, kind, x, y);
  // For a harbour, where the pier meets the shore is what has to be in reach.
  if (p.ok && by && Math.hypot(p.x - by.x, p.y - by.y) > BUILD_REACH) return { ...p, ok: false, reason: 'Too far away' };
  return p;
}

/** Whether the ground will take a structure at a point, whoever is asking. */
function fits(world: World, kind: StructureKind, x: number, y: number): Placement {
  const def = STRUCTURES[kind];
  if (def.site === 'land') {
    // Whole-metre grid.
    const p = { x: Math.round(x), y: Math.round(y), rot: 0 };
    const r = def.radius ?? 1;
    if (!nearIsland(p.x, p.y, -r - 0.7)) return { ok: false, reason: 'Must stand on dry land', ...p };
    for (const s of world.structures) {
      if (STRUCTURES[s.kind].site === 'land' && Math.hypot(s.x - p.x, s.y - p.y) < r + (STRUCTURES[s.kind].radius ?? 1)) return { ok: false, reason: 'Something is already there', ...p };
    }
    return { ok: true, reason: '', ...p };
  }

  // A harbour snaps to the nearest shoreline and runs straight out to sea.
  const island = nearIsland(x, y, SHORE_SNAP);
  if (!island) return { ok: false, reason: 'Place it on a shoreline', x, y, rot: 0 };
  const rot = Math.atan2(y - island.y, x - island.x);
  const shore = islandRadius(island, rot);
  if (Math.abs(Math.hypot(x - island.x, y - island.y) - shore) > SHORE_SNAP) return { ok: false, reason: 'Place it on a shoreline', x, y, rot };
  const p = { x: island.x + Math.cos(rot) * shore, y: island.y + Math.sin(rot) * shore, rot };
  const feet = [...world.harbors.map((h) => ({ x: h.pier.x0, y: h.pier.y0 })), ...world.structures.filter((s) => !s.built && STRUCTURES[s.kind].site === 'shore')];
  for (const f of feet) {
    if (Math.hypot(f.x - p.x, f.y - p.y) < HARBOR_SPACING) return { ok: false, reason: 'Too close to another harbour', ...p };
  }
  // The largest pier this could grow into must reach open water.
  for (const out of [40, 80, 110]) {
    if (nearIsland(p.x + Math.cos(rot) * out, p.y + Math.sin(rot) * out, 15)) return { ok: false, reason: 'Not enough open water', ...p };
  }
  return { ok: true, reason: '', ...p };
}

/** Leave a ghost. Costs nothing; it is built when materials arrive. `by` is whoever is placing it, who must be within reach. */
export function placeGhost(game: Game, kind: StructureKind, x: number, y: number, by?: { x: number; y: number }): Structure | null {
  const p = checkPlacement(game, kind, x, y, by);
  if (!p.ok) return null;
  const s: Structure = { id: game.nextId++, kind, x: p.x, y: p.y, rot: p.rot, built: false, delivered: {}, upgrade: null, demolish: false, missing: null, storage: null };
  game.structures.push(s);
  return s;
}

/** The structure or ghost under a point, if any. */
export function structureAt(world: World, x: number, y: number): Structure | null {
  for (let i = world.structures.length - 1; i >= 0; i--) {
    const s = world.structures[i];
    if (STRUCTURES[s.kind].site === 'land') {
      if (Math.hypot(s.x - x, s.y - y) < (STRUCTURES[s.kind].radius ?? 1) + 0.3) return s;
    } else {
      const h = harborOf(s);
      if (h && pierClosest(h.pier, x, y).d < 4) return s;
    }
  }
  return null;
}

// --- Marking jobs -------------------------------------------------------------------

/** Mark a built structure to be improved. Returns why not, or '' on success. */
export function upgradeBlock(s: Structure): string {
  if (!s.built) return 'Not built yet';
  if (!STRUCTURES[s.kind].upgradeTo) return 'Nothing to upgrade to';
  if (s.demolish) return 'Marked for removal';
  if (s.upgrade) return 'Already marked for upgrade';
  return '';
}

export function markUpgrade(s: Structure): string {
  const block = upgradeBlock(s);
  if (block) return block;
  s.upgrade = STRUCTURES[s.kind].upgradeTo!;
  s.delivered = {};
  return '';
}

export function demolishBlock(world: World, s: Structure): string {
  if (s.fixed) return 'It is part of the island';
  if (s.built && s.demolish) return 'Already marked for removal';
  if (s.built && world.ships.some((ship) => ship.mooring?.harbor === s.id && ship.sinking === 0)) return 'A ship is moored there';
  return '';
}

/** Mark a structure to be taken down; a ghost is simply cancelled. Returns why not, or ''. */
export function markDemolish(game: Game, s: Structure): string {
  if (!s.built) {
    cancelJob(game, s);
    return '';
  }
  const block = demolishBlock(game, s);
  if (block) return block;
  if (s.upgrade) cancelJob(game, s);
  s.demolish = true;
  return '';
}

/**
 * Call off whatever is planned for a structure: cancel a ghost, an upgrade or a
 * removal. Materials already delivered go back to the ship if she is in reach,
 * and are otherwise left on the ground.
 */
export function cancelJob(game: Game, s: Structure): void {
  if (s.demolish) {
    s.demolish = false;
    return;
  }
  if (s.built && !s.upgrade) return;
  giveBack(game, s, s.delivered);
  s.delivered = {};
  s.upgrade = null;
  if (!s.built) game.structures.splice(game.structures.indexOf(s), 1);
}

// --- The work ------------------------------------------------------------------------

/** The ship that can serve a site right now: the player's, stopped within range. */
export function supplier(world: World, s: { x: number; y: number }): Ship | null {
  for (const ship of world.ships) {
    if (ship.owner !== null && ship.sinking === 0 && shipSpeed(ship) <= 1 && Math.hypot(ship.x - s.x, ship.y - s.y) <= SUPPLY_RANGE) return ship;
  }
  return null;
}

/** A built storehouse and what it holds, if this structure is one. */
function storehouseStore(s: Structure): Storage | null {
  return s.built && STRUCTURES[s.kind].supplyRange ? s.storage : null;
}

/**
 * Every store that can serve a site right now, nearest kind first: the ship
 * lying close by, then any storehouse whose area covers the site.
 */
export function sources(world: World, at: { x: number; y: number }, except: Structure | null = null): Storage[] {
  const out: Storage[] = [];
  const ship = supplier(world, at);
  if (ship) out.push(ship.hold);
  for (const s of world.structures) {
    const store = s === except ? null : storehouseStore(s);
    if (store && Math.hypot(s.x - at.x, s.y - at.y) <= STRUCTURES[s.kind].supplyRange!) out.push(store);
  }
  return out;
}

function giveBack(game: Game, s: Structure, items: Cost): void {
  // A structure being taken down cannot receive its own materials.
  const stores = sources(game, s, s.demolish ? s : null);
  for (const [item, n] of costEntries(items)) {
    let left = n;
    for (const store of stores) left -= addItem(store, item, left);
    if (left > 0) dropItems(game, s.x, s.y, item, left, 2);
  }
}

// --- Using storage ------------------------------------------------------------------

/** The built chest or storehouse the player is standing at, if any. */
export function nearContainer(world: World, who: Player): Structure | null {
  const c = who.character;
  if (c.aboard || c.swimming) return null;
  let best: Structure | null = null;
  let bestD = Infinity;
  for (const s of world.structures) {
    if (!s.built || !s.storage) continue;
    const d = Math.hypot(s.x - c.x, s.y - c.y) - (STRUCTURES[s.kind].radius ?? 1);
    if (d < 1.8 && d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/**
 * What a container trades with when the player opens it. A storehouse serves
 * its whole area, so it loads and unloads the player's ship when she lies
 * stopped anywhere in it; otherwise, and for a chest, it is the player's pack.
 */
export function counterpart(world: World, s: Structure, who: Player): { storage: Storage; name: string } {
  const range = STRUCTURES[s.kind].supplyRange;
  // The ship they sail if she is in reach, otherwise any other of theirs that is.
  const theirs = [who.ship, ...world.ships.filter((o) => o.owner === who.id && o !== who.ship)];
  for (const ship of theirs) {
    if (range && ship.sinking === 0 && shipSpeed(ship) <= 1 && Math.hypot(ship.x - s.x, ship.y - s.y) <= range) return { storage: ship.hold, name: `${ship.cls.name}'s hold` };
  }
  return { storage: who.character.pack, name: 'On you' };
}

function finish(game: Game, s: Structure): void {
  if (!s.built) {
    s.built = true;
    const cap = STRUCTURES[s.kind].storage;
    if (cap) s.storage = createStorage(cap);
  } else if (s.upgrade) {
    s.kind = s.upgrade;
    s.upgrade = null;
    // A bigger store keeps what it held.
    const cap = STRUCTURES[s.kind].storage;
    if (cap && s.storage) s.storage.capacity = cap;
  }
  s.delivered = {};
  s.missing = null;
  game.harbors = harborsOf(game.structures);
  game.events.push({ type: 'built', name: STRUCTURES[s.kind].name, x: s.x, y: s.y });
}

function takeDown(game: Game, s: Structure): void {
  giveBack(game, s, STRUCTURES[s.kind].cost);
  if (s.storage) for (const { id, qty } of storageStacks(s.storage)) dropItems(game, s.x, s.y, id, qty, 2);
  game.structures.splice(game.structures.indexOf(s), 1);
  game.harbors = harborsOf(game.structures);
  game.events.push({ type: 'demolished', name: STRUCTURES[s.kind].name, x: s.x, y: s.y });
}

/**
 * One piece of work every WORK_TIME: the oldest job a ship can serve gets one
 * unit of material carried to it, or is taken down.
 */
export function stepStructures(game: Game, dt: number): void {
  game.workTimer = Math.max(0, game.workTimer - dt);
  if (game.workTimer > 0) return;
  for (const s of game.structures) {
    if (!hasJob(s)) continue;
    // A storehouse cannot build or improve itself out of its own stock while it is only a plan,
    // but a built one may pay for its own upgrade.
    const stores = sources(game, s, s.demolish ? s : null);
    if (!stores.length) continue;
    if (s.demolish) {
      takeDown(game, s);
      game.workTimer = WORK_TIME;
      return;
    }
    s.missing = null;
    let waiting = false;
    for (const [item, n] of costEntries(jobCost(s))) {
      if ((s.delivered[item] ?? 0) >= n) continue;
      waiting = true;
      if (!stores.some((store) => removeItem(store, item, 1) === 1)) {
        s.missing ??= item;
        continue;
      }
      s.delivered[item] = (s.delivered[item] ?? 0) + 1;
      game.events.push({ type: 'supplied', item, x: s.x, y: s.y });
      game.workTimer = WORK_TIME;
      if (jobProgress(s) >= 1) finish(game, s);
      return;
    }
    if (!waiting) {
      finish(game, s);
      return;
    }
  }
}
