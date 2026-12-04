import type { BuildView, Tool } from './build.ts';
import type { Game, PlayerInput } from './sim/game.ts';
import { BLAST_RADIUS, canThrow, landing, THROW_RANGE } from './sim/grenades.ts';
import { inspect, pickAt } from './sim/inspect.ts';
import type { ActionDef, Info, Ref } from './sim/inspect.ts';
import { checkPlacement, demolishBlock, hasJob, STRUCTURES, structureAt, upgradeBlock } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import type { HoldKey, State } from './state.ts';

// Questions asked of the state. Nothing here changes anything.

/** What the player is doing, as far as the view and the keys are concerned. */
export function mode(game: Game): 'ship' | 'deck' | 'foot' {
  const c = game.character;
  return c.atHelm ? 'ship' : c.aboard ? 'deck' : 'foot';
}

/** The world point under the cursor. */
export function pointerWorld(s: State): { x: number; y: number } {
  if (s.pinned) return s.pinned;
  const rect = s.dom.canvas.getBoundingClientRect();
  return { x: s.cam.x + (s.mouse.x - rect.width / 2) / s.cam.zoom, y: s.cam.y + (s.mouse.y - rect.height / 2) / s.cam.zoom };
}

/** Whatever is under a world point. Small things get a few pixels of grace so they stay clickable zoomed out. */
export function pick(s: State, x: number, y: number): Ref | null {
  return pickAt(s.game, x, y, 4 / s.cam.zoom);
}

export function isStructure(tool: Tool | null): tool is StructureKind {
  return tool !== null && tool !== 'upgrade' && tool !== 'demolish';
}

/** What a tool would do at a world point, and whether the rules will let it. The ghost and the click both go by this. */
export function planAt(game: Game, tool: Tool | null, x: number, y: number): BuildView {
  const view: BuildView = { tool, x, y, placement: null, target: null, note: '', ok: true };
  if (isStructure(tool)) {
    view.placement = checkPlacement(game, tool, x, y, game.character);
    view.ok = view.placement.ok;
    view.note = view.placement.reason;
    return view;
  }
  view.target = structureAt(game, x, y);
  if (tool === null) {
    view.note = view.target && hasJob(view.target) ? 'Right click to cancel this plan' : '';
    return view;
  }
  if (!view.target) return view;
  const block = tool === 'upgrade' ? upgradeBlock(view.target) : demolishBlock(game, view.target);
  view.ok = !block;
  if (block) view.note = block;
  else if (tool === 'upgrade') {
    const to = STRUCTURES[STRUCTURES[view.target.kind].upgradeTo!];
    view.note = `Upgrade to ${to.name}`;
  } else view.note = view.target.built ? `Remove ${STRUCTURES[view.target.kind].name}` : 'Cancel this plan';
  return view;
}

/** What to show of building this frame: in build mode what its tool would do, and with the hammer in hand its piece where it would go. */
export function buildView(s: State): BuildView | null {
  const { x, y } = pointerWorld(s);
  if (s.build) return planAt(s.game, s.build.tool, x, y);
  return s.hand === 'hammer' ? planAt(s.game, s.piece, x, y) : null;
}

/** The detail view, as the HUD needs it: what is selected, what to say about it, and what can be done to it. */
export interface DetailView {
  ref: Ref;
  info: Info;
  actions: ActionDef[];
}

/** The detail view to draw, or none if nothing is selected. */
export function detailView(s: State): DetailView | null {
  const ref = s.selected;
  const found = ref && inspect(s.game, ref);
  return ref && found ? { ref, ...found } : null;
}

/** Where to ring whatever has its detail view open: around it, and never too small to see. None if nothing is selected. */
export function selectionRing(s: State): { x: number; y: number; r: number } | null {
  const found = s.selected && inspect(s.game, s.selected);
  if (!found) return null;
  return { x: found.info.x, y: found.info.y, r: Math.max(found.info.r, 10 / s.cam.zoom) };
}

/** Are the player's hands their own? Not at the wheel, and not swimming. */
export function handsFree(s: State): boolean {
  const c = s.game.character;
  return !c.atHelm && !c.swimming;
}

/** Could the player take a grenade in hand now? They need one, and to be somewhere they can throw from. */
export function hasGrenade(s: State): boolean {
  const c = s.game.character;
  return canThrow(c) && (c.pack.items.grenade ?? 0) > 0;
}

/** What to show while a grenade is in hand: how far it can be thrown, and where it would land and reach. */
export interface ThrowView {
  /** The thrower, and how far round them a grenade can go. */
  x: number;
  y: number;
  range: number;
  /** Where a throw at the mouse would come down, and how far the blast would reach from there. */
  at: { x: number; y: number };
  blast: number;
}

/** The marks to draw for the grenade in hand, or none if there is not one. */
export function throwView(s: State): ThrowView | null {
  if (s.hand !== 'grenade') return null;
  const c = s.game.character;
  const mouse = pointerWorld(s);
  return { x: c.x, y: c.y, range: THROW_RANGE, at: landing(c, mouse.x, mouse.y), blast: BLAST_RADIUS };
}

/** How long a key must be held for its hold to count, in milliseconds. */
export const HOLD_MS = 450;

/** How far through its hold a key is, 0..1, for the HUD to show filling up. 0 if it is not being held. */
export function holdFraction(s: State, key: HoldKey): number {
  const since = s.holds.get(key);
  return since === undefined ? 0 : Math.min(1, (s.now - since) / HOLD_MS);
}

function axis(keys: Set<string>, neg: string[], pos: string[]): number {
  return (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);
}

/** The controls as they are held right now. The same keys steer the ship at the helm and move the character off it. */
export function readInput(s: State): PlayerInput {
  const x = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const y = axis(s.keys, ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  const c = s.game.character;
  if (c.atHelm) return { turn: x };
  // Aim from the character toward the cursor, in world terms.
  const at = pointerWorld(s);
  return { turn: 0, moveX: x, moveY: y, attack: s.attacking, aim: s.attacking ? Math.atan2(at.y - c.y, at.x - c.x) : undefined };
}
