import type { Camera, Viewport } from './render/frame.ts';
import { playerById } from './sim/game.ts';
import type { Player, World } from './sim/game.ts';
import type { Ref } from './sim/inspect.ts';
import type { Structure } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import type { Toast } from './toasts.ts';
import { mode } from './view.ts';

// Everything the client holds, as one plain value. It is made when the world first arrives (see main.ts).
// It is never changed: each step of a frame returns a new one (see update.ts), built by actions.ts.
// It holds no connection, sound or canvas; those belong to main.ts.

/** What the player has in hand, which decides what a click on the world does: fight, build, or throw. */
export type Hand = 'weapon' | 'hammer' | 'grenade';

/** The keys that do one thing on a tap and another when held. */
export type HoldKey = 'KeyF';

export interface State {
  /** The size of the view in CSS pixels, and how many device pixels each of them is. */
  readonly viewport: Readonly<Viewport>;

  /** When this frame is, in milliseconds on the page's clock, and how many seconds it is since the last one. */
  readonly now: number;
  readonly dt: number;

  /** The server's latest picture of the world. The client only reads it. */
  readonly world: World;
  /** Who this client is in that world: their ship, their body, their name. Found afresh in each picture. */
  readonly me: Player;

  /** The messages on screen, oldest first. */
  readonly toasts: readonly Toast[];
  /** Sound is off. */
  readonly muted: boolean;

  readonly cam: Readonly<Camera>;
  /** Sailing, walking the deck and walking ashore want different scales, so each remembers its own zoom. */
  readonly zoom: Readonly<{ ship: number; deck: number; foot: number }>;
  /** The mouse, in CSS pixels from the canvas corner. */
  readonly mouse: Readonly<{ x: number; y: number }>;
  /** A world point the cursor is held at whatever the mouse does (debug). */
  readonly pinned: Readonly<{ x: number; y: number }> | null;

  // What the player has open. None of it is in the world: the server never hears of it except through the commands it leads to.
  /** The chest or storehouse whose contents are on screen. */
  readonly container: Structure | null;
  /** The thing whose detail view is open. */
  readonly selected: Ref | null;

  /** What is in hand. */
  readonly hand: Hand;
  /** What the hammer builds: the piece last chosen for it. */
  readonly piece: StructureKind;
  /** The hammer's list of pieces is open, to choose one from. */
  readonly menu: boolean;

  // What the player is in the middle of doing.
  /** When each held key went down. */
  readonly holds: ReadonlyMap<HoldKey, number>;
  /** The left button is down on the world: keep swinging. */
  readonly attacking: boolean;
  /** Every key that is down. */
  readonly keys: ReadonlySet<string>;
}

/** The client's state at its first sight of the world: looking straight at the character, with nothing open. */
/** `you` is this client's player id, as the server gave it. */
export function defaults(world: World, you: number, viewport: Viewport, now: number, muted: boolean): State {
  const me = playerById(world, you)!;
  const zoom = { ship: 2.6, deck: 9, foot: 14 };
  return {
    viewport,
    now,
    dt: 0,
    world,
    me,
    toasts: [],
    muted,
    cam: { x: me.character.x, y: me.character.y, zoom: zoom[mode(me)] },
    zoom,
    mouse: { x: 0, y: 0 },
    pinned: null,
    container: null,
    selected: null,
    holds: new Map(),
    hand: 'weapon',
    piece: 'chest',
    menu: false,
    attacking: false,
    keys: new Set(),
  };
}
