import { closeStale, fitCanvas, setClickTargets, takeWorld, tick, updateCamera, updateEffects } from './actions.ts';
import { debugJoin, debugStart } from './debug.ts';
import { bind, handleHeldKeys } from './events.ts';
import { showHelp } from './help.ts';
import { drawHud } from './render/hud.ts';
import { drawScene } from './render/scene.ts';
import { drawWaiting } from './render/waiting.ts';
import { connect } from './session.ts';
import { defaults } from './state.ts';
import type { State } from './state.ts';
import { buildView, drawDetailView, holdFraction, readInput } from './view.ts';

// The client: connects, makes its one state when the world first arrives, and
// says what happens to that state each frame, in what order.

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const help = document.getElementById('help')!;
const connection = connect(params);
debugStart(params);

/** The client's state. There is none until the server sends its first picture of the world. */
let s: State | null = null;

/** Make the state from the first picture of the world, if it has arrived, and start listening to the player. */
function startIfReady(now: number): State | null {
  const game = connection.view(now);
  if (connection.status !== 'playing' || !game) return null;
  const s = defaults(canvas, help, connection, game);
  bind(s);
  debugJoin(s, params);
  return s;
}

function frame(now: number): void {
  requestAnimationFrame(frame);

  // The server steps the world: take its latest picture of it. Until there is one, or once the connection is gone, wait.
  s ??= startIfReady(now);
  if (s) tick(s, now);
  if (!s || !takeWorld(s)) {
    const v = fitCanvas(canvas);
    return drawWaiting(canvas.getContext('2d')!, v.width, v.height, v.dpr, connection.status === 'closed' ? connection.reason : null);
  }
  const { ctx } = s.dom;
  const { width, height, dpr } = s.viewport;

  // Send it the controls, and answer what has happened.
  connection.input(readInput(s), s.now);
  updateEffects(s, connection.events.splice(0));

  // Bring this screen's own state up to date with the world.
  closeStale(s);
  handleHeldKeys(s);
  updateCamera(s);

  // Draw.
  const detail = drawDetailView(s);
  drawScene(s);
  setClickTargets(s, drawHud(ctx, width, height, dpr, s.game, s.cam, holdFraction(s, 'KeyF'), s.container, detail, s.toasts, s.now, buildView(s), s.menu));
  showHelp(s);
}
requestAnimationFrame(frame);
