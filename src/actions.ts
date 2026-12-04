import type { Button } from './buttons.ts';
import { Wake } from './render/wake.ts';
import type { GameEvent } from './sim/game.ts';
import { inspect } from './sim/inspect.ts';
import type { Ref } from './sim/inspect.ts';
import { clamp } from './sim/math.ts';
import { nearContainer } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import type { Hand, HoldKey, State } from './state.ts';
import { MAX_TOASTS, TOAST_MS, textToast, toastFor } from './toasts.ts';
import type { Toast } from './toasts.ts';
import { handsFree, hasGrenade, HOLD_MS, mode } from './view.ts';

// Every change to the client's state is one of these. Whatever handles a key, a
// click or a frame decides which to call; it does not set fields itself.

// --- The world ------------------------------------------------------------------

/** A new frame: note the time. A long gap (the tab was hidden, say) counts as a tenth of a second, so nothing leaps. */
export function tick(s: State, now: number): void {
  s.dt = Math.min(0.1, (now - s.now) / 1000);
  s.now = now;
}

/** Take the server's picture of the world for this moment. False once the connection is gone. */
export function takeWorld(s: State): boolean {
  const view = s.connection.view(s.now);
  if (s.connection.status !== 'playing' || !view) return false;
  s.game = view;
  return true;
}

/**
 * What is open has to still be there: walk away from a container, or lose it, and it closes,
 * and something that no longer exists deselects itself. What is in hand is put
 * away when it can no longer be held.
 */
export function closeStale(s: State): void {
  const at = nearContainer(s.game);
  s.container = s.container && at?.id === s.container.id ? at : null;
  if (s.selected && !inspect(s.game, s.selected)) s.selected = null;
  // At the wheel or in the water there is nothing in hand, and a grenade is only in hand while there is one.
  if (!handsFree(s) || (s.hand === 'grenade' && !hasGrenade(s))) s.hand = 'weapon';
  if (s.hand !== 'hammer') s.menu = false;
}

/**
 * Answer what has just happened in the world with splashes and smoke, sounds and messages,
 * and move everything that is still playing out (and the wakes behind the ships) along by this frame's time.
 */
export function updateEffects(s: State, events: GameEvent[]): void {
  const game = s.game;
  // Where you hear from: your ship while aboard her, yourself otherwise.
  const ears = game.character.aboard ? game.player : game.character;
  for (const e of events) {
    s.effects.spawn(e);
    const news = toastFor(e, game.local.id, s.toasts, s.now);
    if (news?.replaces) Object.assign(news.replaces, news.toast);
    else if (news) show(s, news.toast);
    s.sound.event(e, ears);
  }
  s.effects.update(s.dt);
  for (const ship of game.ships) {
    let wake = s.wakes.get(ship.id);
    if (!wake) s.wakes.set(ship.id, (wake = new Wake()));
    wake.update(ship, s.dt);
  }
  for (const id of s.wakes.keys()) if (!game.ships.some((ship) => ship.id === id)) s.wakes.delete(id);
  s.sound.ambient(game);
  // Messages that have had their time come down. They leave in the order they went up.
  while (s.toasts.length && s.now - s.toasts[0].at > TOAST_MS) s.toasts.shift();
}

function show(s: State, toast: Toast): void {
  s.toasts.push(toast);
  while (s.toasts.length > MAX_TOASTS) s.toasts.shift();
}

/** Put a line of plain text among the messages on screen. */
export function say(s: State, text: string): void {
  show(s, textToast(text, s.now));
}

/** Remember where the HUD has just drawn its buttons. */
export function setClickTargets(s: State, buttons: Button[]): void {
  s.buttons = buttons;
}

// --- What is open ---------------------------------------------------------------

/** Open the chest or storehouse the player is standing at, if there is one. */
export function openContainer(s: State): void {
  s.container = nearContainer(s.game);
}

export function closeContainer(s: State): void {
  s.container = null;
}

/** Open the detail view on something, or put it away. */
export function select(s: State, ref: Ref | null): void {
  s.selected = ref;
}

// --- Keys and buttons -----------------------------------------------------------

/** A key has gone down. True if it was up before: held keys repeat. */
export function keyDown(s: State, code: string): boolean {
  const first = !s.keys.has(code);
  s.keys.add(code);
  return first;
}

export function keyUp(s: State, code: string): void {
  s.keys.delete(code);
}

export function startHold(s: State, key: HoldKey, now: number): void {
  s.holds.set(key, now);
}

/** Stop waiting on a held key. True if it was still being waited on, so the press was only a tap. */
export function endHold(s: State, key: HoldKey): boolean {
  return s.holds.delete(key);
}

/** Stop waiting on every key that has now been held long enough, and say which they were. */
export function completeHolds(s: State): HoldKey[] {
  const done = [...s.holds].filter(([, since]) => s.now - since >= HOLD_MS).map(([key]) => key);
  for (const key of done) s.holds.delete(key);
  return done;
}

/** The left button came up: stop swinging. */
export function release(s: State): void {
  s.attacking = false;
}

/** Start swinging, to keep on until the button comes up. */
export function attack(s: State): void {
  s.attacking = true;
}

/** Take something in hand. Whatever was being done with the last thing stops. */
export function takeInHand(s: State, hand: Hand): void {
  s.hand = hand;
  s.attacking = false;
  s.menu = false;
}

/** Choose what the hammer builds, which puts its list away. */
export function pickPiece(s: State, piece: StructureKind): void {
  s.piece = piece;
  s.menu = false;
}

/** Open the hammer's list of pieces, or put it away. It only opens with the hammer in hand. */
export function showMenu(s: State, open: boolean): void {
  s.menu = open && s.hand === 'hammer';
}

/** Forget everything half done, for when the keys and buttons can no longer be trusted to come back up. */
export function cancelGestures(s: State): void {
  s.holds.clear();
  s.attacking = false;
  s.keys.clear();
}

// --- The mouse and the view -------------------------------------------------------

/** The mouse is somewhere new. */
export function moveMouse(s: State, e: MouseEvent): void {
  const rect = s.dom.canvas.getBoundingClientRect();
  s.mouse.x = e.clientX - rect.left;
  s.mouse.y = e.clientY - rect.top;
}

/** Hold the cursor at a world point whatever the mouse does (debug). */
export function pinPointer(s: State, x: number, y: number): void {
  s.pinned = { x, y };
}

/** Make a canvas fill the window, and say how big that is. */
export function fitCanvas(canvas: HTMLCanvasElement): State['viewport'] {
  const dpr = window.devicePixelRatio || 1;
  const width = window.innerWidth;
  const height = window.innerHeight;
  // Setting a canvas's size clears it, so only when it has changed.
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
  return { width, height, dpr };
}

/** The window has changed size: the canvas fills it. */
export function resize(s: State): void {
  s.viewport = fitCanvas(s.dom.canvas);
}

/**
 * Ease the view toward where it should be. It leads the ship slightly so you can see where you're going;
 * off the helm it follows the character instead, at a closer zoom.
 */
export function updateCamera(s: State): void {
  const c = s.game.character;
  const focus = c.atHelm ? s.game.player : c;
  const lead = c.atHelm ? 0.6 : 0.25;
  const k = 1 - Math.exp(-3 * s.dt);
  s.cam.x += (focus.x + focus.vx * lead - s.cam.x) * k;
  s.cam.y += (focus.y + focus.vy * lead - s.cam.y) * k;
  s.cam.zoom *= Math.pow(s.zoom[mode(s.game)] / s.cam.zoom, 1 - Math.exp(-4 * s.dt));
}

/** The scroll wheel: zoom in or out, for what the player is doing now. */
export function zoomBy(s: State, deltaY: number): void {
  const m = mode(s.game);
  s.zoom[m] = clamp(s.zoom[m] * Math.exp(-deltaY * 0.0015), 1.2, 24);
}

/** One zoom for everything, at once (debug). */
export function fixZoom(s: State, z: number): void {
  s.cam.zoom = s.zoom.ship = s.zoom.deck = s.zoom.foot = clamp(z || s.zoom.ship, 0.5, 24);
}
