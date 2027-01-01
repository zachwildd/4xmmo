import { NORTH } from './camera.ts';
import type { Camera } from './camera.ts';
import { readFlags } from './flags.ts';
import type { Flags } from './flags.ts';
import type { Viewport } from './render/frame.ts';
import type { Lot } from './sim/components/guns.ts';
import { fleet, playerById } from './sim/game.ts';
import type { Player, World } from './sim/game.ts';
import type { KindId } from './sim/kinds.ts';
import type { Toast } from './toasts.ts';
import type { Card, TopicKey } from './upgrades.ts';

// Everything the client holds, as one plain value. It is made when the world first arrives (see main.ts).
// It is never changed: each step of a frame returns a new one (see update.ts), built by actions.ts.
// It holds no connection, sound or canvas; those belong to main.ts.

/** What is open on the refit screen. */
export interface Refit {
  /** The menu of ships is up. Otherwise it is the page for one of them. */
  menu: boolean;
  /** The kind of ship whose page it is, or null for the one the player is sailing. */
  looking: KindId | null;
  /** The label on her that is open. */
  topic: TopicKey | null;
  /** The mount that is chosen in the tray, counted as her kind lists them, or all of them together. */
  gun: number | 'all' | null;
  /** What was picked from the list of what could go there, by its id. Until something is, it is what is fitted. */
  picked: string | null;
  /** Which way she is seen from: 0 is straight out to starboard, and more is toward her bow. */
  turn: number;
  /** What has been asked for and not yet heard of from the server, and when. */
  buying: { card: Card; at: number } | null;
  /** What was last bought, and when. */
  prize: { card: Card; at: number } | null;
}

export interface State {
  /** The size of the view in CSS pixels, and how many device pixels each of them is. */
  readonly viewport: Readonly<Viewport>;

  /** When this frame is, in milliseconds on the page's clock, and how many seconds it is since the last one. */
  readonly now: number;
  readonly dt: number;

  /** The server's latest picture of the world. The client only reads it. */
  readonly world: World;
  /** Who this client is in that world: their name, and the ship whose helm they are at. Found afresh in each picture. With no ship they are commanding from above, and that is the one place that says so. */
  readonly me: Player;

  /** Which way each thing we have not made up our minds about is done: see flags.ts. */
  readonly flags: Flags;
  /** The messages on screen, oldest first. */
  readonly toasts: readonly Toast[];
  /** Sound is off. */
  readonly muted: boolean;

  readonly cam: Readonly<Camera>;
  /** The zoom the player has asked for. The camera eases to it. */
  readonly zoom: number;
  /** The mouse, in CSS pixels from the canvas corner. */
  readonly mouse: Readonly<{ x: number; y: number }>;

  // None of the rest is in the world: the server never hears of it except through the commands it leads to.
  /** What the refit screen has open. Null while it is shut, as it always is when they are at no helm. */
  readonly refit: Readonly<Refit> | null;

  /** The ships of theirs that their next order is for, by id. Only the client knows of it. */
  readonly selected: readonly number[];
  /** Where on the screen the left button went down to select, and whether it is to add to what is selected already. Null while it is up. */
  readonly pressed: Readonly<{ x: number; y: number; add: boolean }> | null;

  /** The unit whose menu is up, by id, and where on the screen they clicked to bring it up. Null while it is shut. */
  readonly unitMenu: Readonly<{ unit: number; x: number; y: number }> | null;

  /** Which lot of her guns a click fires. */
  readonly firing: Lot;
  /** Every key that is down. */
  readonly keys: ReadonlySet<string>;
}

/** The client's state at its first sight of the world: looking straight at a ship of the player's, with nothing open. `you` is this client's player id, as the server gave it. */
export function defaults(world: World, you: number, viewport: Viewport, now: number, muted: boolean): State {
  const me = playerById(world, you)!;
  const { x, y } = (me.ship ?? fleet(world, me)[0]).pos;
  const zoom = 7;
  return {
    viewport,
    now,
    dt: 0,
    world,
    me,
    flags: readFlags(new URLSearchParams()).flags,
    toasts: [],
    muted,
    cam: { x, y, z: 0, zoom, turn: NORTH, tilt: 0.5 },
    zoom,
    mouse: { x: 0, y: 0 },
    refit: null,
    selected: [],
    pressed: null,
    unitMenu: null,
    firing: 'gun',
    keys: new Set(),
  };
}
