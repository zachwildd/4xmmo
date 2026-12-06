import { each } from '../entities.ts';
import { crewed, ownerOf } from '../game.ts';
import type { Game } from '../game.ts';
import { ships } from './hull.ts';
import { isAtHelm } from './place.ts';

// Intent: what an entity is trying to do this tick. Whoever is in charge of it writes it:
// a player's held controls, a patrol, and in time a unit's orders. The systems that move
// things and make them fight read it, and do not care who wrote it. It is the server's own,
// and is never sent.

export interface Intent {
  /** Where to hold the wheel: -1 to port, 1 to starboard. */
  turn: number;
  /** Lie where she is: take in sail and lose way. For a ship with nobody to sail her. */
  anchor: boolean;
  /** Take into her hold whatever loose goods she passes over. For a ship. */
  gather: boolean;
  /** Which way to walk or swim, in the world's axes (x east, y south). No longer than 1. */
  moveX: number;
  moveY: number;
  /** Swing, or shoot, at whatever is in front. */
  attack: boolean;
  /** The way to face to do it. Without one, a swing turns to the nearest creature in reach. */
  aim?: number;
}

/** Trying to do nothing. */
export function idle(): Intent {
  return { turn: 0, anchor: false, gather: false, moveX: 0, moveY: 0, attack: false };
}

/** What something with no intent of its own is taken to want. */
export const IDLE: Readonly<Intent> = idle();

/** Controls are whatever a client says they are, so they are held to what a hand can do. */
const clampUnit = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);

/** Nothing is trying to do anything, until the systems that decide have had their say. First of them in the tick. */
export function clearIntents(game: Game): void {
  for (const e of each(game, 'intent')) e.intent = idle();
}

/**
 * Each player's held controls become the intent of what they are in charge of: their own
 * body, the ship they are steering, and any ship of theirs with nobody aboard, which lies at anchor.
 * A ship with her owner aboard gathers what she passes over.
 */
export function stepPilots(game: Game): void {
  for (const p of game.players) {
    const { input } = p;
    const body = p.person.intent;
    if (body) {
      // A direction, not a speed: anything longer than a full push is cut back to one, keeping its heading.
      let moveX = Number.isFinite(input.moveX) ? input.moveX! : 0;
      let moveY = Number.isFinite(input.moveY) ? input.moveY! : 0;
      const len = Math.hypot(moveX, moveY);
      if (len > 1) {
        moveX /= len;
        moveY /= len;
      }
      body.moveX = moveX;
      body.moveY = moveY;
      body.attack = !!input.attack;
      body.aim = Number.isFinite(input.aim) ? input.aim : undefined;
    }
  }
  for (const s of ships(game)) {
    if (s.owner === undefined || !s.intent || s.hull.sinking > 0) continue;
    const owner = ownerOf(game, s);
    // Walking the deck, the wheel centres and she holds her course under the sail already set.
    if (!owner || !crewed(game, s)) {
      s.intent.anchor = true;
      continue;
    }
    // With her owner aboard she takes in what she passes over, whoever has the wheel.
    s.intent.gather = true;
    if (isAtHelm(owner.person)) s.intent.turn = clampUnit(owner.input.turn);
  }
}
