import { groundHeight } from './ground.ts';
import { sightThrough, toWorld } from './camera.ts';
import type { PlayerInput } from './sim/game.ts';
import { hasFitted, hasTurret } from './sim/components/guns.ts';
import type { Lot } from './sim/components/guns.ts';
import { pointInHull, ships } from './sim/components/hull.ts';
import type { Ship } from './sim/components/hull.ts';
import { def } from './sim/kinds.ts';
import type { State } from './state.ts';

// Questions asked of the state. Nothing here changes anything.

/** The world point under the cursor. */
export function pointerWorld(s: State): { x: number; y: number } {
  // A ship stands up out of the water, so pointing at her side or her masts is pointing at her, and not at the sea behind.
  const at = shipInSight(s);
  if (at) return at;
  let p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  // Land stands up too, though not steeply: a few guesses at the height there come close enough.
  for (let i = 0; i < 4; i++) p = toWorld(s.cam, s.viewport, s.mouse.x, s.mouse.y, Math.max(0, groundHeight(p.x, p.y)));
  return p;
}

/** Above the height of a hull, this much of a ship's length counts as her too: her masts, or what stands on her deck. */
const STANDS = 0.35;

/** The place where the line of sight through the mouse first meets a ship, or null if it meets none. The player's own ships are looked past, since their shot passes through them. */
function shipInSight(s: State): { x: number; y: number } | null {
  const { eye, way } = sightThrough(s.cam, s.viewport, s.mouse.x, s.mouse.y);
  if (way[2] >= 0) return null;
  let first: { x: number; y: number } | null = null;
  let nearest = Infinity;
  for (const ship of ships(s.world)) {
    if (ship.owner === s.me.id || ship.hull.sinking > 0) continue;
    const { height, length } = def(ship, 'hull');
    const top = height + length * STANDS;
    // From the height of her masts down to the water, a few steps along the line.
    for (let i = 0; i <= 8; i++) {
      const t = (top * (1 - i / 8) - eye[2]) / way[2];
      if (t < 0 || t >= nearest) continue;
      const [x, y] = [eye[0] + way[0] * t, eye[1] + way[1] * t];
      if (!pointInHull(ship, x, y, 0)) continue;
      nearest = t;
      first = { x, y };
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

/** The controls as they are held right now, and where the view is. Her turrets, if she has any, follow the cursor. */
export function readInput(s: State): PlayerInput {
  const turn = axis(s.keys, ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
  const lookAt = { x: s.cam.x, y: s.cam.y };
  return s.me.ship && hasTurret(s.me.ship) ? { turn, lookAt, aimAt: pointerWorld(s) } : { turn, lookAt };
}
