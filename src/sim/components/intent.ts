import { each } from '../entities.ts';
import type { Game } from '../game.ts';

// Intent: what a ship is trying to do this tick. Whoever is in charge of her writes it: a
// player's held controls, her orders, or a patrol. The systems that sail her and turn her guns read it, and
// do not care who wrote it. It is the server's own, and is never sent.

export interface Intent {
  /** Where to hold the wheel: -1 to port, 1 to starboard. */
  turn: number;
  /** The point in the world her turrets are to be kept pointing at. Without one they stay as they are. */
  aimAt?: { x: number; y: number };
}

/** Trying to do nothing. */
export function idle(): Intent {
  return { turn: 0 };
}

/** What something with no intent of its own is taken to want. */
export const IDLE: Readonly<Intent> = idle();

/** Controls are whatever a client says they are, so they are held to what a hand can do. */
const clampUnit = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Nothing is trying to do anything, until the systems that decide have had their say. First of them in the tick. */
export function clearIntents(game: Game): void {
  for (const e of each(game, 'intent')) e.intent = idle();
}

/** The held controls of each player at a helm become the intent of that ship, while she floats. */
export function stepPilots(game: Game): void {
  for (const { ship, input } of game.players) {
    if (!ship?.intent || ship.hull.sinking > 0) continue;
    ship.intent.turn = clampUnit(input.turn);
    const { aimAt } = input;
    if (aimAt && Number.isFinite(aimAt.x) && Number.isFinite(aimAt.y)) ship.intent.aimAt = { x: aimAt.x, y: aimAt.y };
  }
}
