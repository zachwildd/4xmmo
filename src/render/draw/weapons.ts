import { ITEMS } from '../../sim/items.ts';
import type { ItemId } from '../../sim/items.ts';
import { TAU } from '../../sim/math.ts';

// Weapons as they look in a hand (and, for some, lying where they were dropped).
// These are parts of other drawings, so they take the canvas as their caller has set it up.
/** A cutlass held in a fist at (x, y), pointing along `angle`. */
export function drawBlade(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#cdd4de';
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.moveTo(fist, 0);
  ctx.lineTo(fist + 1.15, 0);
  ctx.stroke();
  ctx.strokeStyle = '#d8a93a';
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(fist, -0.22);
  ctx.lineTo(fist, 0.22);
  ctx.stroke();
  ctx.restore();
}

/** How each gun is drawn: how far the barrel runs beyond the fist, how thick, and whether it takes both hands. */
export const GUNS: Partial<Record<ItemId, { barrel: number; bore: number; twoHanded: boolean; flare?: boolean }>> = {
  pistol: { barrel: 0.7, bore: 0.11, twoHanded: false },
  musket: { barrel: 1.6, bore: 0.11, twoHanded: true },
  blunderbuss: { barrel: 1.0, bore: 0.16, twoHanded: true, flare: true },
};

/** A gun held in a fist at (x, y), pointing along `angle`. */
export function drawGun(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number, item: ItemId): void {
  const g = GUNS[item]!;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  // The wood: a short grip on a pistol, a butt back to the shoulder and a stock under the barrel on a long gun.
  ctx.strokeStyle = `rgb(${ITEMS[item].color})`;
  if (item === 'blunderbuss') ctx.strokeStyle = '#6b4a2c'; // its colour is its brass, not its stock
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(g.twoHanded ? -0.45 : 0, 0);
  ctx.lineTo(fist + (g.twoHanded ? g.barrel * 0.55 : 0.25), 0);
  ctx.stroke();
  ctx.strokeStyle = g.flare ? `rgb(${ITEMS[item].color})` : '#3c4048';
  ctx.lineWidth = g.bore;
  ctx.beginPath();
  ctx.moveTo(fist * 0.6, 0);
  ctx.lineTo(fist + g.barrel, 0);
  ctx.stroke();
  if (g.flare) {
    // The bell of the muzzle.
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(fist + g.barrel - 0.3, -g.bore / 2);
    ctx.lineTo(fist + g.barrel + 0.08, -g.bore * 1.4);
    ctx.lineTo(fist + g.barrel + 0.08, g.bore * 1.4);
    ctx.lineTo(fist + g.barrel - 0.3, g.bore / 2);
    ctx.fill();
  }
  ctx.restore();
}

/** How far back a full draw brings the string. */
export const BOW_DRAW = 0.75;

/** A bow whose grip is at (x, y), bent away from the archer (who is toward -x). `drawn` is 0 slack to 1 full. */
export function drawBow(ctx: CanvasRenderingContext2D, x: number, y: number, drawn: number): void {
  const half = 0.95; // from the grip to each tip, across
  const belly = 0.32 + 0.12 * drawn; // how far the tips sit behind the grip: further as it bends
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(70, 52, 34, 0.85)';
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  ctx.moveTo(-belly, -half);
  ctx.lineTo(-belly - (BOW_DRAW - belly) * drawn, 0);
  ctx.lineTo(-belly, half);
  ctx.stroke();
  ctx.strokeStyle = `rgb(${ITEMS.bow.color})`;
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(-belly, -half);
  ctx.quadraticCurveTo(belly * 0.9, 0, -belly, half);
  ctx.stroke();
  ctx.restore();
}

/** From the fist to the middle of a mace's head. */
export const MACE_LENGTH = 0.8;

/** A mace held in a fist at (x, y), pointing along `angle`. `length` foreshortens it while it is raised. */
export function drawMace(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number, length = 1): void {
  const head = fist + MACE_LENGTH * length;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#6b4a2c';
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(fist, 0);
  ctx.lineTo(head, 0);
  ctx.stroke();
  // Flanges round the head, then the head itself.
  ctx.strokeStyle = '#2a2d34';
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 + TAU / 8;
    ctx.moveTo(head, 0);
    ctx.lineTo(head + Math.cos(a) * 0.3, Math.sin(a) * 0.3);
  }
  ctx.stroke();
  ctx.fillStyle = `rgb(${ITEMS.mace.color})`;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(head, 0, 0.2, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
