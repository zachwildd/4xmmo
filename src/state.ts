import { Sound } from './audio/sound.ts';
import type { Tool } from './build.ts';
import type { Button } from './buttons.ts';
import type { Connection } from './net/client.ts';
import { Effects } from './render/effects.ts';
import type { Camera } from './render/frame.ts';
import type { Wake } from './render/wake.ts';
import type { Game } from './sim/game.ts';
import type { Ref } from './sim/inspect.ts';
import type { Structure } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import type { Toast } from './toasts.ts';
import { mode } from './view.ts';

// Everything the client holds, in one object. It is made once, when the world first arrives (see main.ts), and
// handed to whatever needs it. Nothing else in the client keeps state of its own,
// and only actions.ts changes this.

/** The keys that do one thing on a tap and another when held. */
/** What the player has in hand, which decides what a click on the world does: fight, build, or throw. */
export type Hand = 'weapon' | 'hammer' | 'grenade';

export type HoldKey = 'KeyF' | 'KeyB';

export interface State {
  dom: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; help: HTMLElement };
  /** The size of the view in CSS pixels, and how many device pixels each of them is. */
  viewport: { width: number; height: number; dpr: number };

  /** When this frame is, in milliseconds on the page's clock, and how many seconds it is since the last one. */
  now: number;
  dt: number;

  net: Connection;
  /** The server's latest picture of the world. */
  game: Game;

  // How the client answers what happens in the world.
  sound: Sound;
  effects: Effects;
  wakes: Map<number, Wake>;
  /** The messages on screen, oldest first. */
  toasts: Toast[];
  /** The HUD's buttons as they were last drawn, for the next click to land on. */
  buttons: Button[];

  cam: Camera;
  /** Sailing, walking the deck and walking ashore want different scales, so each remembers its own zoom. */
  zoom: { ship: number; deck: number; foot: number };
  /** The mouse, in CSS pixels from the canvas corner. */
  mouse: { x: number; y: number };
  /** A world point the cursor is held at whatever the mouse does (debug). */
  pinned: { x: number; y: number } | null;

  // What the player has open. None of it is in the world: the server never hears of it except through the commands it leads to.
  /** Build mode, while it is on: what is in hand, and how far the camera has been dragged from the character, in metres. */
  build: { tool: Tool | null; panX: number; panY: number } | null;
  /** The chest or storehouse whose contents are on screen. */
  container: Structure | null;
  /** The thing whose detail view is open. */
  selected: Ref | null;

  /** What is in hand. */
  hand: Hand;
  /** What the hammer builds: the piece last chosen for it. */
  piece: StructureKind;
  /** The hammer's list of pieces is open, to choose one from. */
  menu: boolean;

  // What the player is in the middle of doing.
  /** When each held key went down. */
  holds: Map<HoldKey, number>;
  /** The left button is down in build mode: a click if it comes up without moving, a camera drag if it moves. CSS pixels. */
  press: { x: number; y: number; dragged: boolean } | null;
  /** The left button is down on the world: keep swinging. */
  attacking: boolean;
  /** A grenade is in hand: the next click on the world throws it. */
  grenadeReady: boolean;
  /** Every key that is down. */
  keys: Set<string>;
}

/** The client's state at its first sight of the world: looking straight at the character, with nothing open. */
export function defaults(canvas: HTMLCanvasElement, help: HTMLElement, net: Connection, game: Game): State {
  const zoom = { ship: 2.6, deck: 9, foot: 14 };
  return {
    dom: { canvas, ctx: canvas.getContext('2d')!, help },
    viewport: { width: 0, height: 0, dpr: 1 },
    now: performance.now(),
    dt: 0,
    net,
    game,
    sound: new Sound(),
    effects: new Effects(),
    wakes: new Map(),
    toasts: [],
    buttons: [],
    cam: { x: game.character.x, y: game.character.y, zoom: zoom[mode(game)] },
    zoom,
    mouse: { x: 0, y: 0 },
    pinned: null,
    build: null,
    container: null,
    selected: null,
    holds: new Map(),
    press: null,
    hand: 'weapon',
    piece: 'chest',
    menu: false,
    attacking: false,
    grenadeReady: false,
    keys: new Set(),
  };
}
