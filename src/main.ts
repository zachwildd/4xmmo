import { fitCanvas, follow, react, reconcile, takeWorld } from './actions.ts';
import { debugJoin, debugStart } from './debug.ts';
import { bind, detailView, holds } from './events.ts';
import { showHelp } from './help.ts';
import { drawHud } from './render/hud.ts';
import { drawScene } from './render/scene.ts';
import { drawWaiting } from './render/waiting.ts';
import { connect } from './session.ts';
import { defaults } from './state.ts';
import type { State } from './state.ts';
import { buildView, readInput } from './view.ts';

// The client: connects, makes its one state when the world first arrives, and
// says what happens to that state each frame, in what order.

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game') as HTMLCanvasElement;
const help = document.getElementById('help')!;
const net = connect(params);
debugStart(params);

/** The client's state. There is none until the server sends its first picture of the world. */
let s: State | null = null;
let last = performance.now();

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
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  requestAnimationFrame(frame);

  // The server steps the world: take its latest picture of it. Until there is one, or once the connection is gone, wait.
  s ??= join(now);
  if (!s || !takeWorld(s, now)) {
    const v = fitCanvas(canvas);
    return drawWaiting(canvas.getContext('2d')!, v.width, v.height, v.dpr, net.status === 'closed' ? net.reason : null);
  }
  const { ctx } = s.dom;
  const { width, height, dpr } = s.viewport;

  // Send it the controls, and answer what has happened.
  net.input(readInput(s), now);
  react(s, net.events.splice(0), dt);

  // Bring this screen's own state up to date with the world.
  reconcile(s);
  const hold = holds(s, now);
  follow(s, dt);

  // Draw.
  const build = buildView(s);
  const detail = detailView(s);
  drawScene(ctx, width, height, dpr, s.cam, s.game, s.wakes, s.effects, build, detail && { x: detail.info.x, y: detail.info.y, r: Math.max(detail.info.r, 10 / s.cam.zoom) });
  drawHud(ctx, width, height, dpr, s.game, s.cam, hold.f, build, hold.b, s.container, detail, (cmd) => net.command(cmd));
  showHelp(s);
}
requestAnimationFrame(frame);
