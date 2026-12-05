import type { Viewport } from './render/frame.ts';
import { playerById } from './sim/game.ts';
import type { GameEvent, World } from './sim/game.ts';
import { inspect } from './sim/inspect.ts';
import type { Ref } from './sim/inspect.ts';
import { clamp } from './sim/math.ts';
import { nearContainer } from './sim/components/storage.ts';
import type { KindId } from './sim/kinds.ts';
import type { Hand, HoldKey, State } from './state.ts';
import { MAX_TOASTS, TOAST_MS, textToast, toastFor } from './toasts.ts';
import type { Toast } from './toasts.ts';
import { dueHolds, handsFree, hasGrenade, mode } from './view.ts';
import { isAtHelm } from './sim/components/place.ts';

// Every change to the client's state is one of these. Each takes a state and returns the
// next one; none changes the state it is given, and none sends, plays or draws anything.
// Whatever handles a key, a click or a frame decides which to call.

// --- The world ------------------------------------------------------------------

/** A new frame: note the time and the size of the view. A long gap (the tab was hidden, say) counts as a tenth of a second, so nothing leaps. */
export function tick(s: State, now: number, viewport: Viewport): State {
  return { ...s, now, dt: Math.min(0.1, (now - s.now) / 1000), viewport };
}

/** Take the server's picture of the world for this moment, and find this client's player in it. */
export function takeWorld(s: State, world: World, you: number): State {
  return { ...s, world, me: playerById(world, you)! };
}

/**
 * What is open has to still be there: walk away from a container, or lose it, and it closes,
 * and something that no longer exists deselects itself. What is in hand is put
 * away when it can no longer be held.
 */
export function closeStale(s: State): State {
  const at = nearContainer(s.world, s.me);
  // At the wheel or in the water there is nothing in hand, and a grenade is only in hand while there is one.
  const hand = !handsFree(s) || (s.hand === 'grenade' && !hasGrenade(s)) ? 'weapon' : s.hand;
  return {
    ...s,
    container: s.container && at?.id === s.container.id ? at : null,
    selected: s.selected && inspect(s.world, s.selected, s.me) ? s.selected : null,
    hand,
    menu: s.menu && hand === 'hammer',
  };
}

/** Put up a message for each thing that has just happened and is worth one, and take down those that have had their time. */
export function news(s: State, events: GameEvent[]): State {
  let toasts = s.toasts;
  for (const e of events) {
    const found = toastFor(e, s.me.id, toasts, s.now);
    if (!found) continue;
    const { toast, replaces } = found;
    toasts = replaces ? toasts.map((t) => (t === replaces ? toast : t)) : shown(toasts, toast);
  }
  // They leave in the order they went up.
  let gone = 0;
  while (gone < toasts.length && s.now - toasts[gone].at > TOAST_MS) gone++;
  return { ...s, toasts: gone ? toasts.slice(gone) : toasts };
}

/** The messages with one more, and the oldest dropped if that is too many. */
function shown(toasts: readonly Toast[], toast: Toast): readonly Toast[] {
  return [...toasts, toast].slice(-MAX_TOASTS);
}

/** Put a line of plain text among the messages on screen. */
export function say(s: State, text: string): State {
  return { ...s, toasts: shown(s.toasts, textToast(text, s.now)) };
}

/** Turn sound off, or back on. */
export function setMuted(s: State, muted: boolean): State {
  return { ...s, muted };
}

// --- What is open ---------------------------------------------------------------

/** Open the chest or storehouse the player is standing at, if there is one. */
export function openContainer(s: State): State {
  return { ...s, container: nearContainer(s.world, s.me) };
}

export function closeContainer(s: State): State {
  return { ...s, container: null };
}

/** Open the detail view on something, or put it away. */
export function select(s: State, ref: Ref | null): State {
  return { ...s, selected: ref };
}

// --- Keys and buttons -----------------------------------------------------------

/** A key has gone down. */
export function keyDown(s: State, code: string): State {
  return { ...s, keys: new Set(s.keys).add(code) };
}

export function keyUp(s: State, code: string): State {
  const keys = new Set(s.keys);
  keys.delete(code);
  return { ...s, keys };
}

/** Start waiting to see whether a key is tapped or held. */
export function startHold(s: State, key: HoldKey): State {
  return { ...s, holds: new Map(s.holds).set(key, s.now) };
}

/** Stop waiting on a held key. */
export function endHold(s: State, key: HoldKey): State {
  const holds = new Map(s.holds);
  holds.delete(key);
  return { ...s, holds };
}

/** Stop waiting on every key that has now been held long enough (see dueHolds). */
export function completeHolds(s: State): State {
  const holds = new Map(s.holds);
  for (const key of dueHolds(s)) holds.delete(key);
  return { ...s, holds };
}

/** The left button came up: stop swinging. */
export function release(s: State): State {
  return { ...s, attacking: false };
}

/** Start swinging, to keep on until the button comes up. */
export function attack(s: State): State {
  return { ...s, attacking: true };
}

/** Take something in hand. Whatever was being done with the last thing stops. */
export function takeInHand(s: State, hand: Hand): State {
  return { ...s, hand, attacking: false, menu: false };
}

/** Choose what the hammer builds, which puts its list away. */
export function pickPiece(s: State, piece: KindId): State {
  return { ...s, piece, menu: false };
}

/** Open the hammer's list of pieces, or put it away. It only opens with the hammer in hand. */
export function showMenu(s: State, open: boolean): State {
  return { ...s, menu: open && s.hand === 'hammer' };
}

/** Forget everything half done, for when the keys and buttons can no longer be trusted to come back up. */
export function cancelGestures(s: State): State {
  return { ...s, holds: new Map(), attacking: false, keys: new Set() };
}

// --- The mouse and the view -------------------------------------------------------

/** The mouse is somewhere new, in CSS pixels from the canvas corner. */
export function moveMouse(s: State, x: number, y: number): State {
  return { ...s, mouse: { x, y } };
}

/** Hold the cursor at a world point whatever the mouse does (debug). */
export function pinPointer(s: State, x: number, y: number): State {
  return { ...s, pinned: { x, y } };
}

/**
 * Ease the view toward where it should be. It leads the ship slightly so you can see where you're going;
 * off the helm it follows the character instead, at a closer zoom.
 */
export function updateCamera(s: State): State {
  const c = s.me.person;
  const ship = s.me.ship;
  const focus = isAtHelm(c) ? { ...ship.pos, ...ship.motion } : { ...c.pos, ...c.motion };
  const lead = isAtHelm(c) ? 0.6 : 0.25;
  const k = 1 - Math.exp(-3 * s.dt);
  const { cam } = s;
  return {
    ...s,
    cam: {
      x: cam.x + (focus.x + focus.vx * lead - cam.x) * k,
      y: cam.y + (focus.y + focus.vy * lead - cam.y) * k,
      zoom: cam.zoom * Math.pow(s.zoom[mode(s.me)] / cam.zoom, 1 - Math.exp(-4 * s.dt)),
    },
  };
}

/** The scroll wheel: zoom in or out, for what the player is doing now. */
export function zoomBy(s: State, deltaY: number): State {
  const m = mode(s.me);
  return { ...s, zoom: { ...s.zoom, [m]: clamp(s.zoom[m] * Math.exp(-deltaY * 0.0015), 1.2, 24) } };
}

/** One zoom for everything, at once (debug). */
export function fixZoom(s: State, z: number): State {
  const zoom = clamp(z || s.zoom.ship, 0.5, 24);
  return { ...s, cam: { ...s.cam, zoom }, zoom: { ship: zoom, deck: zoom, foot: zoom } };
}
