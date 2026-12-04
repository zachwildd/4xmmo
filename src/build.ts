import type { Placement, Structure, StructureKind } from './sim/structures.ts';

// Build mode, as the things that draw it and plan with it need to see it.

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
