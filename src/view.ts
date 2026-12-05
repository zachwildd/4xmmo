import type { BuildView } from './build.ts';
import { crewed } from './sim/game.ts';
import type { Player, PlayerInput, World } from './sim/game.ts';
import { ships } from './sim/components/hull.ts';
import type { Ship } from './sim/components/hull.ts';
import { BLAST_RADIUS, canThrow, landing, THROW_RANGE } from './sim/components/thrower.ts';
import { inspect, pickAt } from './sim/inspect.ts';
import type { ActionDef, Info, Ref } from './sim/inspect.ts';
import { checkPlacement } from './sim/components/building.ts';
import type { KindId } from './sim/kinds.ts';
import type { HoldKey, State } from './state.ts';
import { isAboard, isAtHelm, isSwimming } from './sim/components/place.ts';

// Questions asked of the state. Nothing here changes anything.

/** What the player is doing, as far as the view and the keys are concerned. */
export function mode(me: Player): 'ship' | 'deck' | 'foot' {
  const c = me.person;
  return isAtHelm(c) ? 'ship' : isAboard(c) ? 'deck' : 'foot';
}

/** The world point under the cursor. */
export function pointerWorld(s: State): { x: number; y: number } {
  if (s.pinned) return s.pinned;
  // The canvas fills the view, and the camera looks at its middle.
  return { x: s.cam.x + (s.mouse.x - s.viewport.width / 2) / s.cam.zoom, y: s.cam.y + (s.mouse.y - s.viewport.height / 2) / s.cam.zoom };
}

/** Whatever is under a world point. Small things get a few pixels of grace so they stay clickable zoomed out. */
export function pick(s: State, x: number, y: number): Ref | null {
  return pickAt(s.world, x, y, 4 / s.cam.zoom);
}

/** Where a piece would go if set out at a world point, and whether the rules will let it. The ghost and the click both go by this. */
export function planAt(world: World, me: Player, piece: KindId, x: number, y: number): BuildView {
  const placement = checkPlacement(world, piece, x, y, me.person.pos);
  return { piece, x, y, placement, note: placement.reason, ok: placement.ok };
}

/** What to show of building this frame: with the hammer in hand, its piece where the cursor is. */
export function buildView(s: State): BuildView | null {
  if (s.hand !== 'hammer') return null;
  const { x, y } = pointerWorld(s);
  return planAt(s.world, s.me, s.piece, x, y);
}

/** The detail view, as the HUD needs it: what is selected, what to say about it, and what can be done to it. */
export interface DetailView {
  ref: Ref;
  info: Info;
  actions: ActionDef[];
}

/** The detail view to draw, or none if nothing is selected. */
export function drawDetailView(s: State): DetailView | null {
  const ref = s.selected;
  const found = ref && inspect(s.world, ref, s.me);
  return ref && found ? { ref, ...found } : null;
}

/** Where to ring whatever has its detail view open: around it, and never too small to see. None if nothing is selected. */
export function selectionRing(s: State): { x: number; y: number; r: number } | null {
  const found = s.selected && inspect(s.world, s.selected, s.me);
  if (!found) return null;
  return { x: found.info.x, y: found.info.y, r: Math.max(found.info.r, 10 / s.cam.zoom) };
}

/**
 * The unit a right click would give an order to: the ship of the player's own whose detail view
 * is open, unless they are aboard her. None if nothing of the kind is selected.
 */
export function orderable(s: State): Ship | null {
  if (s.selected?.kind !== 'ship') return null;
  const ship = ships(s.world).find((o) => o.id === s.selected!.id);
  if (!ship || ship.owner !== s.me.id || ship.hull.sinking > 0 || crewed(s.world, ship)) return null;
  return ship;
}

/** Are the player's hands their own? Not at the wheel, and not swimming. */
export function handsFree(s: State): boolean {
  const c = s.me.person;
  return !isAtHelm(c) && !isSwimming(c);
}

/** Could the player take a grenade in hand now? They need one, and to be somewhere they can throw from. */
export function hasGrenade(s: State): boolean {
  const c = s.me.person;
  return canThrow(c) && (c.storage.items.grenade ?? 0) > 0;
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
  const c = s.me.person;
  const mouse = pointerWorld(s);
  return { x: c.pos.x, y: c.pos.y, range: THROW_RANGE, at: landing(c, mouse.x, mouse.y), blast: BLAST_RADIUS };
}

/** How long a key must be held for its hold to count, in milliseconds. */
export const HOLD_MS = 450;

/** How far through its hold a key is, 0..1, for the HUD to show filling up. 0 if it is not being held. */
export function holdFraction(s: State, key: HoldKey): number {
  const since = s.holds.get(key);
  return since === undefined ? 0 : Math.min(1, (s.now - since) / HOLD_MS);
}

/** The held keys that have now been held long enough for their hold to count. */
export function dueHolds(s: State): HoldKey[] {
  return [...s.holds].filter(([, since]) => s.now - since >= HOLD_MS).map(([key]) => key);
}

function axis(keys: ReadonlySet<string>, neg: string[], pos: string[]): number {
  return (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);
}

/** The controls as they are held right now. The same keys steer the ship at the helm and move the character off it. */
export function readInput(s: State): PlayerInput {
  const x = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const y = axis(s.keys, ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
  const c = s.me.person;
  if (isAtHelm(c)) return { turn: x };
  // Aim from the character toward the cursor, in world terms.
  const at = pointerWorld(s);
  return { turn: 0, moveX: x, moveY: y, attack: s.attacking, aim: s.attacking ? Math.atan2(at.y - c.pos.y, at.x - c.pos.x) : undefined };
}
