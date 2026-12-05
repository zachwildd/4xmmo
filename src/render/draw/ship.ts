import { helmPosition } from '../../sim/components/place.ts';
import { GUN_RANGE, GUN_SPREAD } from '../../sim/components/guns.ts';
import { SINK_TIME } from '../../sim/components/hull.ts';
import { TAU } from '../../sim/math.ts';
import type { Ship } from '../../sim/components/hull.ts';
import type { Frame } from '../frame.ts';
import { def } from '../../sim/kinds.ts';

interface Palette {
  hull: string;
  deck: string;
  sail: string;
  pennant: string;
}
const PALETTES = {
  mine: { hull: '#5b3a21', deck: '#b98f5e', sail: '#f4ecd8', pennant: '#2f6fd6' },
  /** Another player. */
  other: { hull: '#4a3524', deck: '#a8835a', sail: '#efe6d0', pennant: '#3fa860' },
  enemy: { hull: '#33241f', deck: '#8f7358', sail: '#cdb99a', pennant: '#d6392e' },
} satisfies Record<string, Palette>;

function hullPath(ctx: CanvasRenderingContext2D, L: number, B: number): void {
  const hl = L / 2;
  const hb = B / 2;
  ctx.beginPath();
  ctx.moveTo(hl, 0);
  ctx.bezierCurveTo(hl * 0.7, hb * 0.75, hl * 0.35, hb, 0, hb);
  ctx.lineTo(-hl * 0.75, hb * 0.9);
  ctx.quadraticCurveTo(-hl, hb * 0.8, -hl, 0);
  ctx.quadraticCurveTo(-hl, -hb * 0.8, -hl * 0.75, -hb * 0.9);
  ctx.lineTo(0, -hb);
  ctx.bezierCurveTo(hl * 0.35, -hb, hl * 0.7, -hb * 0.75, hl, 0);
  ctx.closePath();
}

/** A ship from above. `whose` picks her colours: your own, another player's, or an enemy's. */
export function drawShip(f: Frame, ship: Ship, whose: keyof typeof PALETTES): void {
  const { ctx, t } = f;
  const pal = PALETTES[whose];
  const L = def(ship, 'hull').length;
  const B = def(ship, 'hull').beam;
  const masts = def(ship, 'sails').masts;
  // A sinking ship settles and fades beneath the surface.
  const sunk = Math.min(1, ship.hull.sinking / SINK_TIME);
  ctx.save();
  ctx.globalAlpha = 1 - sunk;

  // Shadow on the water.
  ctx.save();
  ctx.translate(ship.pos.x + 1.6, ship.pos.y + 2);
  ctx.rotate(ship.heading);
  hullPath(ctx, L, B);
  ctx.fillStyle = 'rgba(0, 20, 35, 0.25)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(ship.pos.x, ship.pos.y);
  ctx.rotate(ship.heading + sunk * 0.4);
  ctx.scale(1 - sunk * 0.2, 1 - sunk * 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rudder.
  ctx.save();
  ctx.translate(-L / 2, 0);
  ctx.rotate(-ship.sails.rudder * 0.6);
  ctx.strokeStyle = '#2e1c0f';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-2.6, 0);
  ctx.stroke();
  ctx.restore();

  // Bowsprit.
  ctx.strokeStyle = '#3a2616';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(L / 2 - 1, 0);
  ctx.lineTo(L / 2 + L * 0.18, 0);
  ctx.stroke();

  // Hull and deck.
  hullPath(ctx, L, B);
  ctx.fillStyle = pal.hull;
  ctx.fill();
  ctx.strokeStyle = '#2e1c0f';
  ctx.lineWidth = 0.5;
  ctx.stroke();
  hullPath(ctx, L * 0.9, B * 0.74);
  ctx.fillStyle = pal.deck;
  ctx.fill();
  ctx.strokeStyle = 'rgba(70, 45, 20, 0.35)';
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  for (const y of [-B * 0.18, 0, B * 0.18]) {
    ctx.moveTo(-L * 0.4, y);
    ctx.lineTo(L * 0.36, y);
  }
  ctx.stroke();

  // The wheel, so there is something to walk back to.
  const helm = helmPosition(ship);
  ctx.strokeStyle = '#3a2616';
  ctx.lineWidth = 0.18;
  ctx.beginPath();
  ctx.arc(helm.x, helm.y, 0.7, 0, TAU);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    ctx.moveTo(helm.x - Math.cos(a) * 0.95, helm.y - Math.sin(a) * 0.95);
    ctx.lineTo(helm.x + Math.cos(a) * 0.95, helm.y + Math.sin(a) * 0.95);
  }
  ctx.stroke();

  // Masts, yards and sails.
  for (let i = 0; i < masts.length; i++) {
    const m = masts[i];
    ctx.save();
    ctx.translate(m.x, 0);
    if (ship.sails.set > 0.02) {
      // Seen from above a square sail is a crescent bellying forward of its yard.
      const half = m.yard * 0.94;
      const belly = ship.sails.set * 4 + Math.sin(t * 2.3 + i) * 0.15;
      ctx.beginPath();
      ctx.moveTo(0, -half);
      ctx.quadraticCurveTo(belly * 2, 0, 0, half);
      ctx.quadraticCurveTo(belly * 0.5, 0, 0, -half);
      ctx.closePath();
      ctx.fillStyle = pal.sail;
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 100, 70, 0.7)';
      ctx.lineWidth = 0.2;
      ctx.stroke();
    }
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(0, -m.yard);
    ctx.lineTo(0, m.yard);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#2e1c0f';
    ctx.beginPath();
    ctx.arc(m.x, 0, 0.75, 0, TAU);
    ctx.fill();
  }

  // Pennant on the mainmast streams aft, swinging out a little in a turn.
  const rel = Math.PI + ship.sails.turning * 0.9;
  ctx.save();
  const main = masts.reduce((a, b) => (b.yard > a.yard ? b : a));
  ctx.translate(main.x, 0);
  ctx.rotate(rel);
  ctx.strokeStyle = pal.pennant;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let i = 1; i <= 6; i++) {
    ctx.lineTo(i * 0.9, Math.sin(t * 7 - i * 0.9) * 0.1 * i);
  }
  ctx.stroke();
  ctx.restore();

  ctx.restore();
  ctx.restore();
}

/** Faint fans showing where each loaded broadside will land. */
export function drawFiringArcs(f: Frame, ship: Ship): void {
  const { ctx } = f;
  if (ship.hull.sinking > 0) return;
  const fan = Math.tan(GUN_SPREAD) * GUN_RANGE;
  const bow = def(ship, 'guns').at[0];
  const stern = def(ship, 'guns').at[def(ship, 'guns').at.length - 1];
  const halfBeam = def(ship, 'hull').beam / 2;
  ctx.save();
  ctx.translate(ship.pos.x, ship.pos.y);
  ctx.rotate(ship.heading);
  for (let side = 0; side < 2; side++) {
    const b = ship.guns[side];
    if (b.reload > 0 || b.next >= 0) continue;
    const s = side === 0 ? -1 : 1;
    const near = s * halfBeam;
    const far = s * (halfBeam + GUN_RANGE);
    ctx.beginPath();
    ctx.moveTo(bow, near);
    ctx.lineTo(bow + fan, far);
    ctx.lineTo(stern - fan, far);
    ctx.lineTo(stern, near);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(bow + fan, far);
    ctx.lineTo(stern - fan, far);
    ctx.stroke();
  }
  ctx.restore();
}
