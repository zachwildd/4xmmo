import { toScreen } from '../camera.ts';
import { groundHeight } from '../ground.ts';
import { orderedTo } from '../sim/components/orders.ts';
import type { OrderSort } from '../sim/components/orders.ts';
import { def } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { dragBox, selection } from '../view.ts';

// Marks for a player who is commanding from above: a ring round each ship that is selected, a line
// through the places she has been told to go, and the box being dragged. They are lines on the sheet the HUD is drawn on, laid where the camera
// sees them, so nothing in the world hides them and they are as thick from any height.

const SELECTED = '#8fe38a';
/** How far out the ring round a ship is, as a share of her length. */
const ROUND = 0.6;
/** What marks the place of each sort of order: its colour, and how far out the ring there is, in metres. */
const PLACES: { [S in OrderSort]: { colour: string; r: number } } = {
  move: { colour: 'rgba(143, 227, 138, 0.85)', r: 4 },
  attack: { colour: 'rgba(255, 122, 107, 0.95)', r: 22 },
};
const LINE = 'rgba(143, 227, 138, 0.5)';
const BOX = 'rgba(143, 227, 138, 0.9)';
const WITHIN_BOX = 'rgba(143, 227, 138, 0.12)';

/** Draw the marks over the world. There are none for a player at a helm. */
export function drawMarks(ctx: CanvasRenderingContext2D, s: State): void {
  if (s.me.ship) return;
  for (const ship of selection(s)) {
    ring(ctx, s, ship.pos, def(ship, 'hull').length * ROUND, SELECTED);
    let from = ship.pos;
    for (const order of ship.orders ?? []) {
      const to = orderedTo(s.world, order);
      if (!to) continue;
      const { colour, r } = PLACES[order.do];
      trace(ctx, s, [from, to], LINE, 1.5);
      ring(ctx, s, to, r, colour);
      from = to;
    }
  }
  const box = dragBox(s);
  if (!box) return;
  ctx.fillStyle = WITHIN_BOX;
  ctx.fillRect(box.x, box.y, box.width, box.height);
  ctx.strokeStyle = BOX;
  ctx.lineWidth = 1;
  ctx.strokeRect(box.x, box.y, box.width, box.height);
}

/** A line through places in the world, lying on the sea or the ground. It breaks where it goes behind the camera. */
function trace(ctx: CanvasRenderingContext2D, s: State, places: { x: number; y: number }[], colour: string, width: number): void {
  ctx.beginPath();
  let down = false;
  for (const { x, y } of places) {
    const at = toScreen(s.cam, s.viewport, x, y, Math.max(0, groundHeight(x, y)));
    if (at.scale === 0) down = false;
    else if (down) ctx.lineTo(at.x, at.y);
    else {
      ctx.moveTo(at.x, at.y);
      down = true;
    }
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** A ring `r` metres out from a place in the world. */
function ring(ctx: CanvasRenderingContext2D, s: State, at: { x: number; y: number }, r: number, colour: string): void {
  const round = Array.from({ length: 49 }, (_, i) => (i / 48) * Math.PI * 2);
  trace(ctx, s, round.map((a) => ({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r })), colour, 2);
}
