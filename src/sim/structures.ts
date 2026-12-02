import { dropItems } from './game.ts';
import type { Game } from './game.ts';
import { addItem, createStorage, removeItem, storageStacks } from './items.ts';
import type { ItemId, Storage } from './items.ts';
import { shipSpeed } from './ship.ts';
import type { Ship } from './ship.ts';
import { HARBORS, islandRadius, layoutHarbor, nearIsland, pierClosest, setBuiltHarbors } from './world.ts';
import type { Harbor, HarborTier } from './world.ts';

// Construction, modelled on Factorio's blueprints.
//
// Placing a structure costs nothing and builds nothing: it leaves a ghost, a
// plan drawn on the ground. Ghosts are then built for you, out of materials
// carried from your ship's hold while she lies stopped nearby. The same goes
// for upgrades and for taking things down: you mark the job, and the crew does
// it when a ship is there to supply or receive the materials.

export type StructureKind = 'chest' | 'harbor-small' | 'harbor-large';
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
}

export const STRUCTURES: Record<StructureKind, StructureDef> = {
  chest: { kind: 'chest', name: 'Storage chest', cost: { timber: 2 }, site: 'land', storage: 200 },
  'harbor-small': { kind: 'harbor-small', name: 'Small harbour', cost: { timber: 8, iron: 2 }, site: 'shore', upgradeTo: 'harbor-large', tier: 'small' },
  'harbor-large': { kind: 'harbor-large', name: 'Large harbour', cost: { timber: 20, iron: 6 }, site: 'shore', tier: 'large' },
};

/** What the player can place from the build menu (bigger tiers are reached by upgrading). */
export const BUILDABLE: StructureKind[] = ['chest', 'harbor-small'];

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
}

/** A ship supplies building sites within this distance while she is stopped. */
export const SUPPLY_RANGE = 90;
/** Seconds per unit of material carried to a site, or per structure taken down. */
export const WORK_TIME = 0.35;
const CHEST_SPACING = 1.6;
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
  return layoutHarbor(s.id, `Harbour ${s.id}`, island, s.rot, tier);
}

/** Bring the world's piers and harbours in step with the built structures. */
export function syncWorld(game: Game): void {
  const list: Harbor[] = [];
  for (const s of game.structures) {
    const h = s.built ? harborOf(s) : null;
    if (h) list.push(h);
  }
  setBuiltHarbors(list);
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

export function checkPlacement(game: Game, kind: StructureKind, x: number, y: number): Placement {
  const def = STRUCTURES[kind];
  if (def.site === 'land') {
    // Whole-metre grid.
    const p = { x: Math.round(x), y: Math.round(y), rot: 0 };
    if (!nearIsland(p.x, p.y, -1.5)) return { ok: false, reason: 'Must stand on dry land', ...p };
    for (const s of game.structures) {
      if (STRUCTURES[s.kind].site === 'land' && Math.hypot(s.x - p.x, s.y - p.y) < CHEST_SPACING) return { ok: false, reason: 'Something is already there', ...p };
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
  const feet = [...HARBORS.map((h) => ({ x: h.pier.x0, y: h.pier.y0 })), ...game.structures.filter((s) => !s.built && STRUCTURES[s.kind].site === 'shore')];
  for (const f of feet) {
    if (Math.hypot(f.x - p.x, f.y - p.y) < HARBOR_SPACING) return { ok: false, reason: 'Too close to another harbour', ...p };
  }
  // The largest pier this could grow into must reach open water.
  for (const out of [40, 80, 110]) {
    if (nearIsland(p.x + Math.cos(rot) * out, p.y + Math.sin(rot) * out, 15)) return { ok: false, reason: 'Not enough open water', ...p };
  }
  return { ok: true, reason: '', ...p };
}

/** Leave a ghost. Costs nothing; it is built when materials arrive. */
export function placeGhost(game: Game, kind: StructureKind, x: number, y: number): Structure | null {
  const p = checkPlacement(game, kind, x, y);
  if (!p.ok) return null;
  const s: Structure = { id: game.nextId++, kind, x: p.x, y: p.y, rot: p.rot, built: false, delivered: {}, upgrade: null, demolish: false, missing: null, storage: null };
  game.structures.push(s);
  return s;
}

/** The structure or ghost under a point, if any. */
export function structureAt(game: Game, x: number, y: number): Structure | null {
  for (let i = game.structures.length - 1; i >= 0; i--) {
    const s = game.structures[i];
    if (STRUCTURES[s.kind].site === 'land') {
      if (Math.hypot(s.x - x, s.y - y) < 1.1) return s;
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

export function demolishBlock(game: Game, s: Structure): string {
  if (s.built && s.demolish) return 'Already marked for removal';
  if (s.built && game.ships.some((ship) => ship.mooring?.harbor === s.id && ship.sinking === 0)) return 'A ship is moored there';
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
export function supplier(game: Game, s: { x: number; y: number }): Ship | null {
  const ship = game.player;
  if (ship.sinking > 0 || shipSpeed(ship) > 1) return null;
  return Math.hypot(ship.x - s.x, ship.y - s.y) <= SUPPLY_RANGE ? ship : null;
}

function giveBack(game: Game, s: Structure, items: Cost): void {
  const ship = supplier(game, s);
  for (const [item, n] of costEntries(items)) {
    const stowed = ship ? addItem(ship.hold, item, n) : 0;
    if (n > stowed) dropItems(game, s.x, s.y, item, n - stowed, 2);
  }
}

function finish(game: Game, s: Structure): void {
  if (!s.built) {
    s.built = true;
    const cap = STRUCTURES[s.kind].storage;
    if (cap) s.storage = createStorage(cap);
  } else if (s.upgrade) {
    s.kind = s.upgrade;
    s.upgrade = null;
  }
  s.delivered = {};
  s.missing = null;
  syncWorld(game);
  game.events.push({ type: 'built', name: STRUCTURES[s.kind].name, x: s.x, y: s.y });
}

function takeDown(game: Game, s: Structure): void {
  giveBack(game, s, STRUCTURES[s.kind].cost);
  if (s.storage) for (const { id, qty } of storageStacks(s.storage)) dropItems(game, s.x, s.y, id, qty, 2);
  game.structures.splice(game.structures.indexOf(s), 1);
  syncWorld(game);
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
    const ship = supplier(game, s);
    if (!ship) continue;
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
      if (removeItem(ship.hold, item, 1) === 0) {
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
