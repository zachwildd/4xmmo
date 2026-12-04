import type { Placement, StructureKind } from './sim/structures.ts';

// Building, as the things that draw it need to see it.

/** The hammer's piece where the cursor is, this frame. */
export interface BuildView {
  piece: StructureKind;
  /** The cursor, in world metres. */
  x: number;
  y: number;
  /** Where the piece would go and whether it may. */
  placement: Placement;
  /** Why a click would do nothing, when it would not. */
  note: string;
  ok: boolean;
}
