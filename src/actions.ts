import { eyeOf, TILT_MAX, TILT_MIN } from './camera.ts';
import type { Flags } from './flags.ts';
import { groundHeight } from './ground.ts';
import type { Viewport } from './render/frame.ts';
import { byId } from './sim/entities.ts';
import { fleet, playerById } from './sim/game.ts';
import type { GameEvent, World } from './sim/game.ts';
import { clamp, wrapAngle } from './sim/math.ts';
import { def, kindDef } from './sim/kinds.ts';
import type { KindId } from './sim/kinds.ts';
import type { Lot } from './sim/components/guns.ts';
import type { Refit, State } from './state.ts';
import { MAX_TOASTS, TOAST_MS, textToast, toastFor } from './toasts.ts';
import type { Toast } from './toasts.ts';
import { choicesShown, shipShown, topicOpen, topicsShown } from './upgrades.ts';
import type { Card, TopicKey } from './upgrades.ts';
import { menuUnit, panning, refitting, secondaries, selection } from './view.ts';

// Every change to the client's state is one of these. Each takes a state and returns the
// next one; none changes the state it is given, and none sends, plays or draws anything.
// Whatever handles a key, a click or a frame decides which to call.

// --- The world ------------------------------------------------------------------

/** A new frame: note the time and the size of the view. A long gap (the tab was hidden, say) counts as a tenth of a second, so nothing leaps. */
export function tick(s: State, now: number, viewport: Viewport): State {
  return { ...s, now, dt: Math.min(0.1, (now - s.now) / 1000), viewport };
}

/**
 * Take the server's picture of the world for this moment, and find this client's player in it. If
 * the gold one of their ships carries has changed, a message says so, unless she is on the refit screen, which shows it.
 * Gold gone while something is being bought means it is theirs: what was bought is shown.
 */
export function takeWorld(s: State, world: World, you: number): State {
  const me = playerById(world, you)!;
  let next: State = { ...s, world, me, refit: me.ship ? s.refit : null };
  for (const ship of fleet(world, me)) {
    const more = ship.gold - (byId(s.world, ship.id)?.gold ?? ship.gold);
    if (!more) continue;
    if (!next.refit || ship !== me.ship) next = say(next, `${more > 0 ? '+' : '−'}${Math.abs(more)} gold: your ${kindDef(ship.kind).name.toLowerCase()} carries ${ship.gold}`);
    else if (more < 0 && next.refit.buying) next = refit(next, { buying: null, prize: { card: next.refit.buying.card, at: s.now } });
  }
  return next;
}

/**
 * What is open has to still make sense: a ship that has lost the secondary weapon that was chosen goes back to firing her guns.
 * A ship that is going down is no longer selected and its menu shuts, and nothing is being selected and no menu is up once the player is at a helm.
 * The refit screen shuts when the ship begins to sink. When the player has bought the ship whose page
 * is open, it is the page for the one they are sailing, and no label or gun she has not got is open.
 */
export function closeStale(s: State): State {
  const next: State = {
    ...s,
    firing: secondaries(s).includes(s.firing) ? s.firing : 'gun',
    selected: selection(s).map((ship) => ship.id),
    pressed: s.me.ship ? null : s.pressed,
    unitMenu: s.me.ship || !menuUnit(s) ? null : s.unitMenu,
  };
  if (!s.refit || !refitting(s)) return { ...next, refit: null };
  const { looking, topic, gun } = s.refit;
  if (looking === s.me.ship?.kind) return lookAt(next, null);
  const open = topicOpen(s);
  if (topic && !open) return shutTopic(next);
  return typeof gun === 'number' && !open?.slots.some((slot) => slot.mount === gun) ? refit(next, { gun: null, picked: null }) : next;
}

/** Put up a message for each thing that has just happened and is worth one, and take down those that have had their time. */
export function news(s: State, events: GameEvent[]): State {
  let toasts = s.toasts;
  for (const e of events) {
    const toast = toastFor(e, s.now);
    if (toast) toasts = shown(toasts, toast);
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

/** Open the refit screen on the menu of ships, or put it away. It does not open for a ship that is sinking. */
export function showRefit(s: State, open: boolean): State {
  return { ...s, refit: open && refitting(s) ? { menu: true, looking: null, topic: null, gun: null, picked: null, turn: 0.55, buying: null, prize: null } : null };
}

/** Change what is open on the refit screen, if it is up. */
function refit(s: State, change: Partial<Refit>): State {
  return s.refit ? { ...s, refit: { ...s.refit, ...change } } : s;
}

/** Go back to the menu of ships. */
export function openMenu(s: State): State {
  return refit(s, { menu: true, looking: null, topic: null, gun: null, picked: null });
}

/** Open the page for a kind of ship, or for the one the player is sailing. */
export function lookAt(s: State, looking: KindId | null): State {
  return refit(s, { menu: false, looking, topic: null, gun: null, picked: null });
}

/** Open a label on the ship that is shown, and turn her so that it can be seen. */
export function openTopic(s: State, topic: TopicKey): State {
  const next = refit(s, { topic, gun: null, picked: null });
  const open = topicOpen(next);
  return open ? refit(next, { turn: facing(next, open.at[0], 0) }) : s;
}

/** Choose one mount, which opens the label it is under, or all of those under the open label, and turn her to show it. One that was chosen already is let go of. */
export function chooseGun(s: State, mount: number | 'all'): State {
  const open = mount === 'all' ? topicOpen(s) : topicsShown(s).find((t) => t.slots.some((one) => one.mount === mount));
  const slot = open?.slots.find((one) => one.mount === mount);
  if (s.refit?.gun === mount || !open?.slots.length) return refit(s, { gun: null, picked: null });
  return refit(s, { topic: open.key, gun: mount, picked: null, ...(slot && { turn: facing(s, slot.at[0], slot.at[1]) }) });
}

/** Pick one of the things that could go in the slot that is chosen. */
export function pick(s: State, id: string): State {
  return choicesShown(s).some((c) => c.id === id) ? refit(s, { picked: id }) : s;
}

/** Go back one thing: from the list to the tray, and from that to the ship. */
export function goBack(s: State): State {
  return s.refit?.gun != null ? refit(s, { gun: null, picked: null }) : shutTopic(s);
}

/** Shut the label that is open. */
export function shutTopic(s: State): State {
  return refit(s, { topic: null, gun: null, picked: null });
}

/** How long the server is given to see to what was asked for, in milliseconds. */
const BUYING_MS = 1000;

/** Is something still being bought? Until it is seen to, a second press would buy another. */
export function isBuying(s: State): boolean {
  return !!s.refit?.buying && s.now - s.refit.buying.at < BUYING_MS;
}

/** Note what has been asked for, so that it can be shown when the server says it is hers. */
export function awaitPrize(s: State, card: Card): State {
  return refit(s, { buying: { card, at: s.now } });
}

/** Turn the ship on the refit screen, by how far the mouse was dragged. */
export function turnShip(s: State, dx: number): State {
  return s.refit ? refit(s, { turn: s.refit.turn - dx * 0.008 }) : s;
}

/** The way she must be seen from to show a place on her. What is on her middle line can be seen from either side, so she is not turned about for it. */
function facing(s: State, x: number, y: number): number {
  const from = x < -def(shipShown(s), 'hull').length * 0.4 ? -0.7 : 0.45;
  return y < 0 || (y === 0 && Math.cos(s.refit!.turn) < 0) ? Math.PI - from : from;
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

/** Choose which of her guns a click fires. */
export function chooseFiring(s: State, firing: Lot): State {
  return { ...s, firing };
}

/** Take every key, and the mouse, as let go, for when they can no longer be trusted to be seen coming back up. */
export function releaseKeys(s: State): State {
  return { ...s, keys: new Set(), pressed: null };
}

// --- Selecting ------------------------------------------------------------------

/** The left button has gone down where the mouse is, to select what is there or to drag a box. With `add`, what is selected already stays so. */
export function pressDown(s: State, add: boolean): State {
  return { ...s, pressed: { ...s.mouse, add } };
}

/** The button has come up: these ships are selected, with those that were if it was to add to them. */
export function select(s: State, ids: readonly number[]): State {
  return { ...s, pressed: null, selected: s.pressed?.add ? [...new Set([...s.selected, ...ids])] : ids };
}

/** Bring up the menu for a unit, where the mouse is. */
export function openUnitMenu(s: State, unit: number): State {
  return { ...s, unitMenu: { unit, ...s.mouse } };
}

export function shutUnitMenu(s: State): State {
  return { ...s, unitMenu: null };
}

// --- The mouse and the view -------------------------------------------------------

/** The mouse is somewhere new, in CSS pixels from the canvas corner. */
export function moveMouse(s: State, x: number, y: number): State {
  return { ...s, mouse: { x, y } };
}

/** Ease the view toward where it should be. At a helm it leads the ship slightly so you can see where you're going; at none it goes where the keys held move it. */
export function updateCamera(s: State): State {
  const { ship } = s.me;
  const { cam } = s;
  const lead = 0.6;
  const k = 1 - Math.exp(-3 * s.dt);
  // It looks at the height of her deck, or of the ground under it, and is kept from sinking into a hill.
  const { eye } = eyeOf(cam, s.viewport);
  const to = ship
    ? { x: ship.pos.x + ship.motion.vx * lead, y: ship.pos.y + ship.motion.vy * lead, z: def(ship, 'hull').height }
    : { ...cam, z: Math.max(0, groundHeight(cam.x, cam.y)) };
  // The keys move it at once, and not by easing, so that it stops when they are let go.
  const pan = ship ? { x: 0, y: 0 } : panning(s);
  const buried = eye[2] < groundHeight(eye[0], eye[1]) + 1.5;
  return {
    ...s,
    cam: {
      ...cam,
      z: cam.z + (to.z - cam.z) * k,
      tilt: buried ? Math.min(TILT_MAX, cam.tilt + s.dt) : cam.tilt,
      x: cam.x + (to.x - cam.x) * k + pan.x * s.dt,
      y: cam.y + (to.y - cam.y) * k + pan.y * s.dt,
      zoom: cam.zoom * Math.pow(s.zoom / cam.zoom, 1 - Math.exp(-4 * s.dt)),
    },
  };
}

/** The scroll wheel: zoom in or out. */
export function zoomBy(s: State, deltaY: number): State {
  return { ...s, zoom: clamp(s.zoom * Math.exp(-deltaY * 0.0015), 1.2, 60) };
}

/** Swing the camera round what it looks at, by how far the mouse was dragged. */
export function turnCamera(s: State, dx: number, dy: number): State {
  const { cam } = s;
  return { ...s, cam: { ...cam, turn: wrapAngle(cam.turn + dx * 0.006), tilt: clamp(cam.tilt + dy * 0.005, TILT_MIN, TILT_MAX) } };
}

/** These feature flags. */
export function setFlags(s: State, flags: Flags): State {
  return { ...s, flags };
}

/** This zoom, at once (debug). */
export function fixZoom(s: State, z: number): State {
  const zoom = clamp(z || s.zoom, 0.5, 60);
  return { ...s, cam: { ...s.cam, zoom }, zoom };
}
