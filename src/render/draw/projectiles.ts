import type { Ball } from '../../sim/game.ts';
import { ITEMS } from '../../sim/items.ts';
import { TAU } from '../../sim/math.ts';
import type { Shot } from '../../sim/monsters.ts';
import type { Frame } from '../frame.ts';

/** Pistol balls and the like: a dark speck with a short streak behind it. */
export function drawShots(f: Frame, shots: Shot[]): void {
  const { ctx } = f;
  ctx.lineCap = 'round';
  for (const s of shots) {
    if (ITEMS[s.item].weapon?.style === 'bow') {
      // An arrow: a pale shaft with a dark head, as long as it has had room to become.
      const v = Math.hypot(s.vx, s.vy) || 1;
      const len = Math.min(1.0, s.age * v + 0.3);
      ctx.strokeStyle = '#4a321c';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - (s.vx / v) * len, s.y - (s.vy / v) * len);
      ctx.stroke();
      ctx.fillStyle = '#3c4048';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 0.09, 0, TAU);
      ctx.fill();
      continue;
    }
    const pellet = (ITEMS[s.item].weapon?.projectile?.count ?? 1) > 1;
    // The streak never reaches back past where the shot was loosed.
    const tail = Math.min(0.03, s.age);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(s.x - s.vx * tail, s.y - s.vy * tail);
    ctx.stroke();
    ctx.fillStyle = '#14181c';
    ctx.beginPath();
    ctx.arc(s.x, s.y, pellet ? 0.08 : 0.13, 0, TAU);
    ctx.fill();
  }
}

/** Cannonballs in flight. */
export function drawBalls(f: Frame, balls: Ball[]): void {
  const { ctx } = f;
  ctx.lineCap = 'round';
  for (const b of balls) {
    // Balls fly in an arc: bigger at the top of it.
    const height = Math.sin((Math.PI * b.age) / b.life);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.04, b.y - b.vy * 0.04);
    ctx.stroke();
    ctx.fillStyle = '#14181c';
    ctx.beginPath();
    ctx.arc(b.x, b.y, 0.7 + 0.5 * height, 0, TAU);
    ctx.fill();
  }
}
