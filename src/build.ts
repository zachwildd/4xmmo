import type { Drop } from './sim/game.ts';
import type { Ship } from './sim/ship.ts';
import type { Placement, Structure, StructureKind } from './sim/structures.ts';

/**
 * What the detail view is open on. Anything in the world can be clicked: a
 * structure or ghost, the home harbour (which nobody built), a ship, or floating loot.
 */
export type Selection = Structure | 'home' | Ship | Drop;

export function isShip(s: Selection): s is Ship {
  return s !== 'home' && 'cls' in s;
}
export function isDrop(s: Selection): s is Drop {
  return s !== 'home' && 'item' in s;
}
export function isStructureSel(s: Selection): s is Structure {
  return s !== 'home' && 'built' in s;
}

/** The detail view, as the HUD needs it: what is selected and what its buttons may do outside the sim. */
export interface DetailView {
  selected: Selection;
  /** Open the selected container's contents. */
  open: () => void;
  close: () => void;
}

/** What the player holds in build mode: a structure to place, or a tool to mark existing ones. */
export type Tool = StructureKind | 'upgrade' | 'demolish';

/** Build mode as the renderer needs to see it this frame. */
export interface BuildView {
  tool: Tool | null;
  /** The cursor, in world metres. */
  x: number;
  y: number;
  /** Where the held structure would go and whether it may, when one is held. */
  placement: Placement | null;
  /** The structure or ghost under the cursor. */
  target: Structure | null;
  /** What a click would do, or why it would do nothing. */
  note: string;
  ok: boolean;
}
