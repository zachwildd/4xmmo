import { Sound } from './audio/sound.ts';
import { debugJoin, debugRefit, debugStart } from './debug.ts';
import { listen } from './events.ts';
import type { Press } from './events.ts';
import type { Output } from './outputs.ts';
import { fitCanvas } from './render/frame.ts';
import { showMessages } from './render/messages.ts';
import { listenForName, showNameBox } from './render/nameBox.ts';
import type { World3D } from './render3d/world.ts';
import type { Yard } from './render3d/yard.ts';
import { showStrip } from './render/strip.ts';
import { showUnitMenu } from './render/unitMenu.ts';
import { drawWaiting } from './render/waiting.ts';
import { connect, joinAs } from './session.ts';
import { speed } from './sim/components/motion.ts';
import type { GameEvent } from './sim/game.ts';
import { defaults } from './state.ts';
import type { State } from './state.ts';
import { update } from './update.ts';
import type { FrameInput } from './update.ts';
import { readInput } from './view.ts';

// The client's shell: the only code that reads the clock, the server and the page, and the only
// code that sends, plays or draws. Each frame it gathers what came in, has update.ts work out
// the next state, and carries out what that asked for.
//

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const strip = document.getElementById('strip')!;
const refit = document.getElementById('refit')!;
const unitMenu = document.getElementById('unit-menu')!;
const messages = document.getElementById('messages')!;
const nameBox = document.getElementById('name-box') as HTMLFormElement;
const connection = connect(params);
const sound = new Sound();
/** What the player has done since the last frame. */
const queue: Press[] = [];
debugStart(params);
/** The view of the world, once its code has been fetched: it is most of the download, so there is something to look at meanwhile. It draws under the canvas, which holds only the ring at the cursor and the marks of what is selected. ?hour=19 sets the time of day. */
let view: World3D | null = null;
void import('./render3d/world.ts').then((m) => { view = new m.World3D(canvas, Number(params.get('hour') ?? 10)); });
/** The ship on the refit screen. It is made when the screen is first opened. */
let yard: Yard | null = null;
let makeYard: (() => Yard) | null = null;
void import('./render3d/yard.ts').then((m) => { makeYard = () => new m.Yard(refit); });
listen(canvas, refit, unitMenu, queue, sound);
listenForName(nameBox, (name) => joinAs(connection, name, params));

/** The client's state. There is none until the server sends its first picture of the world. */
let state: State | null = null;

/** Carry out one output. */
function run(output: Output): void {
  if ('send' in output) connection.command(output.send);
  else if ('play' in output) sound.play(output.play);
  else if (sound.muted !== output.mute) sound.toggleMute();
}

/** Play what has just happened in the world, and the sea. You hear from the ship you are sailing, or from where you are looking if you are at no helm. */
function playSounds({ me, cam }: State, events: GameEvent[]): void {
  const ears = me.ship?.pos ?? cam;
  for (const e of events) sound.event(e, ears);
  sound.ambient(ears, me.ship ? speed(me.ship.motion) : 0);
}

function frame(now: number): void {
  requestAnimationFrame(frame);

  // In: everything from outside, read once. Until the server has sent a picture of the world, or once it has gone, wait.
  const viewport = fitCanvas(canvas);
  showNameBox(nameBox, connection.status === 'naming', connection.reason);
  const world = connection.status === 'playing' && view ? connection.view(now) : null;
  if (!world || !view) {
    queue.length = 0;
    // The next world is another one, with nothing in it that this state speaks of.
    state = null;
    return drawWaiting(ctx, viewport.width, viewport.height, viewport.dpr, connection.reason, connection.status === 'closed');
  }
  const input: FrameInput = { now, world, you: connection.you, events: connection.events.splice(0), keyPresses: queue.splice(0), viewport };

  // Pure: the next state, and what should be done about it.
  state ??= debugJoin(defaults(world, connection.you, viewport, now, sound.muted), params);
  const { state: next, outputs } = update(state, input);
  state = next;
  queue.push(...debugRefit(state, params));

  // Out: the only place anything is sent, played or drawn.
  for (const output of outputs) run(output);
  connection.input(readInput(state), now);
  playSounds(state, input.events);
  // The refit screen covers the world, so only one of them is drawn.
  if (state.refit) yard ??= makeYard?.() ?? null;
  yard?.show(state);
  if (!state.refit || !yard) view.draw(ctx, state, input.events);
  showMessages(messages, state);
  showStrip(strip, state);
  showUnitMenu(unitMenu, state);
}
requestAnimationFrame(frame);
