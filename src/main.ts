import { fitCanvas, follow, react, reconcile, setButtons, takeWorld, tick } from './actions.ts';
import { debugJoin, debugStart } from './debug.ts';
import { bind, finishHolds } from './events.ts';
import { showHelp } from './help.ts';
import { drawHud } from './render/hud.ts';
import { drawScene } from './render/scene.ts';
import { drawWaiting } from './render/waiting.ts';
import { connect } from './session.ts';
import { defaults } from './state.ts';
import type { State } from './state.ts';
import { buildView, detailView, holdFraction, readInput } from './view.ts';

// The client: connects, makes its one state when the world first arrives, and
// says what happens to that state each frame, in what order.

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const help = document.getElementById('help')!;
const net = connect(params);
debugStart(params);

/** The client's state. There is none until the server sends its first picture of the world. */
let s: State | null = null;

/** Make the state from the first picture of the world, if it has arrived, and start listening to the player. */
function join(now: number): State | null {
  const game = net.view(now);
  if (net.status !== 'playing' || !game) return null;
  const s = defaults(canvas, help, net, game);
  bind(s);
  debugJoin(s, params);
  return s;
}

function frame(now: number): void {
  requestAnimationFrame(frame);

  // The server steps the world: take its latest picture of it. Until there is one, or once the connection is gone, wait.
  s ??= join(now);
  if (s) tick(s, now);
  if (!s || !takeWorld(s)) {
    const v = fitCanvas(canvas);
    return drawWaiting(canvas.getContext('2d')!, v.width, v.height, v.dpr, net.status === 'closed' ? net.reason : null);
  }
  const { ctx } = s.dom;
  const { width, height, dpr } = s.viewport;

  // Send it the controls, and answer what has happened.
  net.input(readInput(s), s.now);
  react(s, net.events.splice(0));

  // Bring this screen's own state up to date with the world.
  reconcile(s);
  finishHolds(s);
  follow(s);

  // Draw.
  // The HUD's banner and tool bar are build mode's alone; the hammer has its own note and list.
  const plan = buildView(s);
  const build = s.build ? plan : null;
  const detail = detailView(s);
  drawScene(s);
  setButtons(s, drawHud(ctx, width, height, dpr, s.game, s.cam, holdFraction(s, 'KeyF'), build, holdFraction(s, 'KeyB'), s.container, detail, s.toasts, s.now, s.build ? null : plan, s.menu));
  showHelp(s);
}
requestAnimationFrame(frame);
