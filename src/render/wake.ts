import { clamp } from '../sim/math.ts';
import type { Ship } from '../sim/components/hull.ts';
import { speed } from '../sim/components/motion.ts';
import { def } from '../sim/kinds.ts';

interface WakePoint {
  x: number;
  y: number;
  rx: number;
  ry: number;
  age: number;
  speed: number;
  /** Hull beam, so bigger ships leave wider wakes. */
  beam: number;
}

const LIFE = 7;
const INTERVAL = 0.08;

export class Wake {
  private pts: WakePoint[] = [];
  private timer = 0;

  clear(): void {
    this.pts.length = 0;
  }

  update(ship: Ship, dt: number): void {
    for (const p of this.pts) p.age += dt;
    while (this.pts.length && this.pts[0].age > LIFE) this.pts.shift();

    this.timer += dt;
    if (this.timer < INTERVAL) return;
    this.timer = 0;
    const fx = Math.cos(ship.heading);
    const fy = Math.sin(ship.heading);
    this.pts.push({
      x: ship.pos.x - fx * def(ship, 'hull').length * 0.42,
      y: ship.pos.y - fy * def(ship, 'hull').length * 0.42,
      rx: -fy,
      ry: fx,
      age: 0,
      speed: speed(ship.motion),
      beam: def(ship, 'hull').beam,
    });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    for (let i = 0; i < this.pts.length - 1; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const life = 1 - a.age / LIFE;
      const alpha = life * clamp(a.speed / 8, 0, 1) * 0.45;
      if (alpha < 0.01) continue;

      // Churned foam straight astern.
      ctx.strokeStyle = `rgba(235, 248, 252, ${alpha * 0.5 * life})`;
      ctx.lineWidth = 1 + a.beam * 0.5 * life;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // The spreading V.
      const sa = a.beam * 0.3 + a.age * 1.8;
      const sb = b.beam * 0.3 + b.age * 1.8;
      ctx.strokeStyle = `rgba(235, 248, 252, ${alpha})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(a.x + a.rx * sa, a.y + a.ry * sa);
      ctx.lineTo(b.x + b.rx * sb, b.y + b.ry * sb);
      ctx.moveTo(a.x - a.rx * sa, a.y - a.ry * sa);
      ctx.lineTo(b.x - b.rx * sb, b.y - b.ry * sb);
      ctx.stroke();
    }
  }
}
