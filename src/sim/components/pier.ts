import type { Entity, With } from '../entities.ts';
import { HOME, layoutHarbor, nearIsland } from '../islands.ts';
import type { Harbor, HarborTier } from '../islands.ts';
import { kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';

// Pier: a walkway run out from a shore into water deep enough to berth ships. Something
// built with one is a harbour. It is only numbers: where the pier lies follows from where
// the building stands and which way it faces.

export interface PierDef {
  /** How long the pier is and how many berths it has. */
  tier: HarborTier;
}

/** The harbour a kind would make if it stood at a point on a shore, running out the way `rot` points. None if it is no harbour, or not on a shore. */
export function harborAt(kind: KindId, x: number, y: number, rot: number, id = -1, name = ''): Harbor | null {
  const tier = kindDef(kind).pier?.tier;
  if (!tier) return null;
  const island = nearIsland(x - Math.cos(rot) * 4, y - Math.sin(rot) * 4, 0);
  if (!island) return null;
  return layoutHarbor(id, name, island, rot, tier);
}

/** The harbour a building is, or would be once built (or once improved into another kind). */
export function harborOf(e: With<'pos' | 'heading' | 'building'>, kind: KindId = e.kind): Harbor | null {
  return harborAt(kind, e.pos.x, e.pos.y, e.heading, e.id, e.building.fixed ? HOME.harbor.name : `Harbour ${e.id}`);
}

/** The harbours standing among these entities: the home harbour first, then every one that has been built. */
export function harborsOf(entities: Entity[]): Harbor[] {
  const list: Harbor[] = [HOME.harbor];
  for (const e of entities) {
    if (e.removed || !e.pos || e.heading === undefined || !e.building?.built || e.building.fixed) continue;
    const h = harborOf(e as With<'pos' | 'heading' | 'building'>);
    if (h) list.push(h);
  }
  return list;
}
