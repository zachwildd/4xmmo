import { groundHeight } from './ground.ts';
import { sightThrough, toScreen, toWorld } from './camera.ts';
import { fleet } from './sim/game.ts';
import type { PlayerInput } from './sim/game.ts';
import { hasFitted, hasTurret } from './sim/components/guns.ts';
import type { Lot } from './sim/components/guns.ts';
import { canOrder } from './sim/components/orders.ts';
import type { Order, Unit } from './sim/components/orders.ts';
import { pointInHull, ships } from './sim/components/hull.ts';
import type { Ship } from './sim/components/hull.ts';
import { def } from './sim/kinds.ts';
import type { State } from './state.ts';

// Questions asked of the state. Nothing here changes anything.

/** The world point under the cursor. */
export function pointerWorld(s: State): { x: number; y: number } {
  // A ship stands up out of the water, so pointing at her side or her masts is pointing at her, and not at the sea behind.
  // The player's own ships are looked past, since their shot passes through them.
  const seen = shipInSight(s, (ship) => ship.owner !== s.me.id);
  if (seen) return seen.at;
  let p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  // Land stands up too, though not steeply: a few guesses at the height there come close enough.
  for (let i = 0; i < 4; i++) p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y, Math.max(0, groundHeight(p.x, p.y)));
  return p;
}

/** Above the height of a hull, this much of a ship's length counts as her too: her masts, or what stands on her deck. */
const STANDS = 0.35;

/** The ship that the line of sight through the mouse meets first, of those that are wanted and afloat, and the place it meets her. Null if it meets none. Her hull is taken as `grow` metres bigger all round. */
function shipInSight(s: State, wanted: (ship: Ship) => boolean, grow = 0): { ship: Ship; at: { x: number; y: number } } | null {
  const { eye, way } = sightThrough(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  if (way[2] >= 0) return null;
  let first: { ship: Ship; at: { x: number; y: number } } | null = null;
  let nearest = Infinity;
  for (const ship of ships(s.world)) {
    if (ship.hull.sinking > 0 || !wanted(ship)) continue;
    const { height, length } = def(ship, 'hull');
    const top = height + length * STANDS;
    // From the height of her masts down to the water, a few steps along the line.
    for (let i = 0; i <= 8; i++) {
      const t = (top * (1 - i / 8) - eye[2]) / way[2];
      if (t < 0 || t >= nearest) continue;
      const [x, y] = [eye[0] + way[0] * t, eye[1] + way[1] * t];
      if (!pointInHull(ship, x, y, grow)) continue;
      nearest = t;
      first = { ship, at: { x, y } };
      break;
    }
  }
  return first;
}

/** Every lot there is besides her guns, in the order the 2 key goes through them. */
const SECONDARIES: Lot[] = ['tube', 'rpg'];

/** Her secondary weapons: every lot besides her guns that she has one of that is not broken. */
export function secondaries(s: State): Lot[] {
  const { ship } = s.me;
  return ship ? SECONDARIES.filter((lot) => hasFitted(ship, lot)) : [];
}

/** The ship the refit screen is for: the one the player is sailing. None while she is sinking or they are at no helm, and then the screen cannot be open. */
export function refitting(s: State): Ship | null {
  return s.me.ship?.hull.sinking === 0 ? s.me.ship : null;
}

function axis(keys: ReadonlySet<string>, neg: string[], pos: string[]): number {
  return (pos.some((k) => keys.has(k)) ? 1 : 0) - (neg.some((k) => keys.has(k)) ? 1 : 0);
}

/** How far the view moves in a second while a key is held, as a share of the height of it. */
const PAN = 0.9;

/** How fast the keys held are moving the view over the world, in metres a second. They move it up, down and across the screen, whichever way it is turned, and faster the further out it is zoomed. Only for a player at no helm: at one the same keys sail her. */
export function panning(s: State): { x: number; y: number } {
  const across = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const up = axis(s.keys, ['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']);
  const fast = ((s.viewport.height / s.cam.zoom) * PAN) / (Math.hypot(across, up) || 1);
  const [fx, fy] = [Math.cos(s.cam.turn), Math.sin(s.cam.turn)];
  return { x: (fx * up - fy * across) * fast, y: (fy * up + fx * across) * fast };
}

/** The ships of theirs that are selected, and still afloat. */
export function selection(s: State): Ship[] {
  return fleet(s.world, s.me).filter((ship) => s.selected.includes(ship.id) && ship.hull.sinking === 0);
}

/** The mouse has to be dragged this far for it to be a box and not a click, in pixels. */
const DRAG = 5;

/** The box being dragged on the screen, in pixels, or null if none is. */
export function dragBox(s: State): { x: number; y: number; width: number; height: number } | null {
  const { pressed, mouse } = s;
  if (!pressed || Math.max(Math.abs(mouse.x - pressed.x), Math.abs(mouse.y - pressed.y)) < DRAG) return null;
  return { x: Math.min(mouse.x, pressed.x), y: Math.min(mouse.y, pressed.y), width: Math.abs(mouse.x - pressed.x), height: Math.abs(mouse.y - pressed.y) };
}

/** Pointing this near a ship is pointing at her, in pixels, so that one seen from far up is not hard to hit. */
const NEAR_ENOUGH = 8;

/** The ships of theirs, by id, that letting the button go now would select: those whose middle is in the box, or the one under the mouse if there is no box. */
export function underPress(s: State): number[] {
  const box = dragBox(s);
  if (!box) {
    const seen = shipInSight(s, (ship) => ship.owner === s.me.id, NEAR_ENOUGH / s.cam.zoom);
    return seen ? [seen.ship.id] : [];
  }
  return fleet(s.world, s.me).filter((ship) => {
    const { x, y } = toScreen(s.cam, s.viewport, ship.pos.x, ship.pos.y);
    return ship.hull.sinking === 0 && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
  }).map((ship) => ship.id);
}

/** What a right click where the mouse is would tell those selected to do: the first of these that any of them can. Null if none can do any. */
export function orderMeant(s: State): Order | null {
  const foe = shipInSight(s, (ship) => ship.owner !== s.me.id, NEAR_ENOUGH / s.cam.zoom);
  const meant: Order[] = [...(foe ? [{ do: 'attack', target: foe.ship.id } as const] : []), { do: 'move', ...pointerWorld(s) }];
  return meant.find((order) => selection(s).some((ship) => canOrder(s.world, ship as Ship & Unit, order))) ?? null;
}

/** The ship that the mouse is pointing at, whoever's she is. */
export function shipUnderMouse(s: State): Ship | null {
  return shipInSight(s, () => true, NEAR_ENOUGH / s.cam.zoom)?.ship ?? null;
}

/** The unit of theirs that the mouse is pointing at, before any other ship. */
export function ownUnderMouse(s: State): Ship | null {
  const seen = shipUnderMouse(s);
  return seen?.owner === s.me.id ? seen : null;
}

/** The unit whose menu is up, if it is still theirs and afloat. */
export function menuUnit(s: State): Ship | null {
  return fleet(s.world, s.me).find((ship) => ship.id === s.unitMenu?.unit && ship.hull.sinking === 0) ?? null;
}

/** The controls as they are held right now, and where the view is. Her turrets, if she has any, follow the cursor. */
export function readInput(s: State): PlayerInput {
  const lookAt = { x: s.cam.x, y: s.cam.y };
  if (!s.me.ship) return { turn: 0, lookAt };
  const turn = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  return hasTurret(s.me.ship) ? { turn, lookAt, aimAt: pointerWorld(s) } : { turn, lookAt };
}
