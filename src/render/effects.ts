import type { GameEvent } from '../sim/game.ts';
import { ITEMS } from '../sim/items.ts';
import { TAU } from '../sim/math.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  r0: number;
  r1: number;
  /** "r, g, b" */
  color: string;
  alpha: number;
  ring: boolean;
  drag: number;
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** Purely cosmetic particles, driven by sim events. */
export class Effects {
  private ps: Particle[] = [];

  clear(): void {
    this.ps.length = 0;
  }

  private add(p: Partial<Particle> & { x: number; y: number; life: number; color: string }): void {
    this.ps.push({ vx: 0, vy: 0, age: 0, r0: 1, r1: 1, alpha: 1, ring: false, drag: 0, ...p });
  }

  private burst(x: number, y: number, n: number, speed: [number, number], p: Omit<Partial<Particle>, 'x' | 'y'> & { life: number; color: string }): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = rand(speed[0], speed[1]);
      this.add({ ...p, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: p.life * rand(0.7, 1.3) });
    }
  }

  spawn(e: GameEvent): void {
    switch (e.type) {
      case 'fire': {
        const dx = Math.cos(e.dir);
        const dy = Math.sin(e.dir);
        this.add({ x: e.x + dx * 1.5, y: e.y + dy * 1.5, life: 0.09, r0: 1.2, r1: 2.4, color: '255, 205, 100', alpha: 0.95 });
        for (let i = 0; i < 3; i++) {
          const v = rand(6, 20);
          this.add({
            x: e.x + dx,
            y: e.y + dy,
            vx: dx * v + rand(-2, 2),
            vy: dy * v + rand(-2, 2),
            life: rand(2.2, 3.8),
            r0: 1,
            r1: rand(4, 7),
            color: '228, 228, 222',
            alpha: 0.5,
            drag: 2,
          });
        }
        break;
      }
      case 'splash':
        this.add({ x: e.x, y: e.y, life: 0.8, r0: 0.5, r1: 5, color: '240, 250, 255', alpha: 0.7, ring: true });
        this.add({ x: e.x, y: e.y, life: 0.35, r0: 1.3, r1: 0.3, color: '240, 250, 255', alpha: 0.9 });
        break;
      case 'hit':
        this.add({ x: e.x, y: e.y, life: 0.12, r0: 1.5, r1: 3, color: '255, 220, 150', alpha: 0.9 });
        this.burst(e.x, e.y, 7, [8, 22], { life: 0.7, r0: 0.5, r1: 0.2, color: '120, 80, 45', drag: 2 });
        this.add({ x: e.x, y: e.y, life: 1.6, r0: 1, r1: 4.5, color: '70, 60, 55', alpha: 0.45, drag: 2 });
        break;
      case 'explode':
        // A grenade going off: a flash, a ring out to about the edge of the blast, splinters and smoke.
        this.add({ x: e.x, y: e.y, life: 0.14, r0: 1, r1: 3.2, color: '255, 225, 150', alpha: 0.95 });
        this.add({ x: e.x, y: e.y, life: 0.35, r0: 0.8, r1: 4, color: '255, 240, 210', alpha: 0.7, ring: true });
        this.burst(e.x, e.y, 9, [5, 14], { life: 0.6, r0: 0.3, r1: 0.12, color: '70, 55, 40', drag: 3 });
        this.burst(e.x, e.y, 4, [0.5, 2], { life: 1.6, r0: 0.8, r1: 2.6, color: '70, 60, 55', alpha: 0.45, drag: 2 });
        break;
      case 'thud':
        this.burst(e.x, e.y, 4, [2, 7], { life: 0.9, r0: 0.8, r1: 2.6, color: '215, 195, 140', alpha: 0.7, drag: 3 });
        break;
      case 'shoot': {
        // A gun going off: a flash and a puff of powder smoke, more of both from a bigger gun. A bow makes neither.
        if (ITEMS[e.item].weapon?.style !== 'gun') break;
        const big = e.item === 'pistol' ? 1 : 1.6;
        const dx = Math.cos(e.dir);
        const dy = Math.sin(e.dir);
        this.add({ x: e.x + dx * 0.3, y: e.y + dy * 0.3, life: 0.07, r0: 0.3 * big, r1: 0.7 * big, color: '255, 215, 120', alpha: 0.95 });
        for (let i = 0; i < 3 * big; i++) {
          const v = rand(1.5, 5) * big;
          this.add({ x: e.x, y: e.y, vx: dx * v + rand(-0.6, 0.6) * big, vy: dy * v + rand(-0.6, 0.6) * big, life: rand(0.9, 1.6), r0: 0.2, r1: rand(0.7, 1.2) * big, color: '228, 228, 222', alpha: 0.5, drag: 3 });
        }
        break;
      }
      case 'shot-spent':
        this.burst(e.x, e.y, 3, [0.5, 2], { life: 0.4, r0: 0.12, r1: 0.35, color: '215, 195, 140', alpha: 0.6, drag: 4 });
        break;
      case 'creature-hit':
        this.add({ x: e.x, y: e.y, life: 0.1, r0: 0.5, r1: 1.1, color: '255, 255, 255', alpha: 0.8 });
        this.burst(e.x, e.y, 5, [2, 6], { life: 0.35, r0: 0.16, r1: 0.05, color: '255, 240, 220', drag: 4 });
        break;
      case 'creature-die':
        this.burst(e.x, e.y, 8, [1, 4], { life: 0.7, r0: 0.3, r1: 0.7, color: '235, 225, 205', alpha: 0.6, drag: 3 });
        break;
      case 'player-hit':
        this.add({ x: e.x, y: e.y, life: 0.25, r0: 0.6, r1: 1.6, color: '255, 70, 60', alpha: 0.7, ring: true });
        this.burst(e.x, e.y, 5, [2, 6], { life: 0.4, r0: 0.16, r1: 0.05, color: '220, 40, 40', drag: 4 });
        break;
      case 'player-die':
        this.add({ x: e.x, y: e.y, life: 1.2, r0: 0.6, r1: 4, color: '255, 70, 60', alpha: 0.7, ring: true });
        break;
      case 'supplied':
        this.burst(e.x, e.y, 2, [0.5, 2], { life: 0.5, r0: 0.25, r1: 0.6, color: '215, 195, 140', alpha: 0.6, drag: 3 });
        break;
      case 'built':
      case 'demolished':
        this.add({ x: e.x, y: e.y, life: 0.6, r0: 1, r1: 5, color: '235, 248, 252', alpha: 0.7, ring: true });
        this.burst(e.x, e.y, 10, [2, 7], { life: 0.9, r0: 0.5, r1: 1.4, color: '215, 195, 140', alpha: 0.6, drag: 3 });
        break;
      case 'sunk':
        this.add({ x: e.x, y: e.y, life: 2.8, r0: 4, r1: 30, color: '240, 250, 255', alpha: 0.6, ring: true });
        this.burst(e.x, e.y, 10, [2, 8], { life: 2.5, r0: 1.5, r1: 4, color: '240, 250, 255', alpha: 0.5, drag: 1.5 });
        break;
    }
  }

  update(dt: number): void {
    let n = 0;
    for (const p of this.ps) {
      p.age += dt;
      if (p.age >= p.life) continue;
      const k = Math.min(1, p.drag * dt);
      p.vx -= p.vx * k;
      p.vy -= p.vy * k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.ps[n++] = p;
    }
    this.ps.length = n;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    for (const p of this.ps) {
      // Rings scale with their size so small on-foot effects aren't drawn with ship-sized strokes.
      ctx.lineWidth = Math.min(0.5, Math.max(0.06, p.r1 * 0.1));
      const f = p.age / p.life;
      const style = `rgba(${p.color}, ${p.alpha * (1 - f)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r0 + (p.r1 - p.r0) * f, 0, TAU);
      if (p.ring) {
        ctx.strokeStyle = style;
        ctx.stroke();
      } else {
        ctx.fillStyle = style;
        ctx.fill();
      }
    }
  }
}
