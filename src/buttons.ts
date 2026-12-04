import type { Ref } from './sim/inspect.ts';
import type { ItemId } from './sim/items.ts';
import type { StructureKind } from './sim/structures.ts';

// Buttons: the parts of the HUD that take a click. The HUD says where each one is and
// what pressing it means as it draws them; main.ts keeps them from one frame to the next, and
// handle.ts decides what a press does.

export interface Button {
  /** Where it is on screen, in CSS pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  press: Press;
}

/** What pressing a button means. */
export type Press =
  /** A panel's backing: takes the click so it does not reach the world behind. */
  | { do: 'nothing' }
  /** A piece in the hammer's list: the hammer builds that from now on. */
  | { do: 'pick-piece'; piece: StructureKind }
  /** The detail view's close button. */
  | { do: 'deselect' }
  /** One of the detail view's actions on the thing selected. */
  | { do: 'act'; ref: Ref; id: string }
  /** A row in an open container: moves one across, or the whole stack (`qty`) on a shift-click. `in` puts them into the container. */
  | { do: 'move'; structure: number; dir: 'in' | 'out'; item: ItemId; qty: number }
  /** "Store everything" or "Take everything": moves every stack that was listed when it was drawn. */
  | { do: 'move-all'; structure: number; dir: 'in' | 'out'; stacks: { item: ItemId; qty: number }[] };

/** The button at a point on screen, if there is one. Later ones are drawn on top, so they come first. */
export function buttonAt(buttons: readonly Button[], x: number, y: number): Button | null {
  for (let i = buttons.length - 1; i >= 0; i--) {
    const b = buttons[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}
