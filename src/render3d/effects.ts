import { groundHeight } from '../ground.ts';
import type { GameEvent, Surface } from '../sim/game.ts';
import type { KindId } from '../sim/kinds.ts';
import { colour } from './batches.ts';
import { BALL, CUBE, matrix, near, RING } from './brush.ts';
import type { Brush } from './brush.ts';

// Smoke, flashes, splinters and spray, thrown up by what happens in the world. Nothing reads
// them but the eye. They belong to the view, which moves them along each frame.

interface Bit {
  x: number;
  y: number;
  /** How high it is, in metres. */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  /** Its size at its start and at its end. */
  r0: number;
  r1: number;
  tint: string;
  alpha: number;
  /** A puff can be seen through, a chip cannot, and a ring lies flat. */
  form: 'puff' | 'chip' | 'ring';
  /** How much it falls, as a part of a real fall. */
  falls: number;
  drag: number;
}
type Look = Pick<Bit, 'life' | 'r0' | 'r1' | 'tint'> & Partial<Bit>;
type At = { x: number; y: number; z: number };

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
/** No more than this many at once: the oldest go first. */
const MOST = 1500;
/** About how high a ship's guns are, and where shot strikes her side. */
const GUNS_AT = 2.8;
const SIDE = 1.8;

const FOAM = '#eef8fc';
const POWDER = '#dcdcd6';
const SOOT = '#4a4340';
const FLASH = '#ffd98a';
const DUST = '#cfbd8c';

export class Effects3D {
  private bits: Bit[] = [];
  /** What the ship is doing that something happened to: it is carried along with her. */
  private carry = { vx: 0, vy: 0 };

  private add(at: At, look: Look): void {
    this.bits.push({ vx: 0, vy: 0, vz: 0, alpha: 0.6, form: 'puff', falls: 0, drag: 0, ...look, age: 0, ...at });
    const b = this.bits[this.bits.length - 1];
    b.vx += this.carry.vx;
    b.vy += this.carry.vy;
  }

  /** `n` bits thrown out within `half` radians of a direction, and up. */
  private spray(at: At, n: number, dir: number, half: number, speed: [number, number], up: [number, number], look: Look): void {
    for (let i = 0; i < n; i++) {
      const a = dir + rand(-half, half);
      const v = rand(...speed);
      this.add(at, { ...look, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand(...up), life: look.life * rand(0.7, 1.3) });
    }
  }

  private ring(x: number, y: number, r: number, life: number): void {
    this.add({ x, y, z: 0.1 }, { form: 'ring', life, r0: r * 0.1, r1: r, tint: FOAM, alpha: 0.7 });
  }

  /** Water thrown up in a column, `size` being about how high in metres. */
  private column(x: number, y: number, size: number): void {
    const v = Math.sqrt(2 * 9.8 * size);
    this.spray({ x, y, z: 0 }, Math.round(6 + size), 0, Math.PI, [0, v * 0.18], [v * 0.4, v], { life: (2 * v) / 9.8, r0: size * 0.09, r1: size * 0.05, tint: FOAM, alpha: 0.85, falls: 1 });
    this.ring(x, y, size * 1.1, 1);
  }

  private blast(at: At, size: number): void {
    this.add(at, { life: 0.16, r0: size * 0.5, r1: size, tint: FLASH, alpha: 0.95 });
    this.spray(at, 7, 0, Math.PI, [0.5, size], [1, 3], { life: 2.4, r0: size * 0.3, r1: size * 0.8, tint: SOOT, alpha: 0.5, drag: 1.5 });
    this.spray(at, 10, 0, Math.PI, [size * 2, size * 5], [2, size * 3], { life: 0.7, r0: 0.16, r1: 0.05, tint: '#ffb950', form: 'chip', falls: 1, drag: 1 });
  }

  private splinters(at: At, back: number, n: number): void {
    this.spray(at, n, back, 1.1, [4, 14], [2, 9], { life: 1.5, r0: 0.45, r1: 0.35, tint: '#7a5230', form: 'chip', falls: 1 });
  }

  /** What shot throws up, by what it came down on. */
  private impact(e: Extract<GameEvent, { type: 'impact' }>): void {
    const back = e.dir + Math.PI;
    const big = e.shot === ('torpedo' satisfies KindId);
    const high: Record<Surface, number> = { hull: big ? 0.3 : (e.z ?? SIDE), structure: 1.2, land: groundHeight(e.x, e.y), water: 0 };
    const at = { x: e.x, y: e.y, z: Math.max(0, high[e.surface]) };
    if (big && e.surface !== 'water') {
      this.blast(at, 7);
      this.column(e.x, e.y, 20);
      this.ring(e.x, e.y, 24, 1.7);
      if (e.surface === 'hull') this.splinters(at, back, 16);
      return;
    }
    if (e.shot === ('rocket' satisfies KindId)) {
      // It goes off on whatever it comes down on, the sea included.
      this.blast(at, 5);
      if (e.surface === 'water') this.column(e.x, e.y, 10);
      else this.spray(at, 14, back, 1.4, [6, 20], [4, 15], { life: 1.8, r0: 0.6, r1: 0.45, tint: e.surface === 'hull' ? '#7a5230' : '#8f8d86', form: 'chip', falls: 1 });
      if (e.surface === 'hull') this.splinters(at, back, 14);
      return;
    }
    if (e.surface === 'water') {
      // A torpedo whose run is over only sinks.
      if (big) this.spray(at, 6, 0, Math.PI, [0.3, 1.5], [0, 0.5], { life: 1.2, r0: 0.2, r1: 0.6, tint: FOAM });
      else this.column(e.x, e.y, 5);
    } else if (e.surface === 'hull') {
      this.blast(at, 1.8);
      this.splinters(at, back, 9);
    } else {
      this.spray(at, 6, 0, Math.PI, [1, 5], [1, 5], { life: 1.1, r0: 0.7, r1: 2.2, tint: DUST, drag: 2.5 });
      this.spray(at, 6, back, 1.2, [3, 9], [2, 7], { life: 1, r0: 0.25, r1: 0.2, tint: '#8f8d86', form: 'chip', falls: 1 });
    }
  }

  /** Answer something that happened. `carry` is the way the ship it happened to is moving. */
  spawn(e: GameEvent, carry?: { vx: number; vy: number }): void {
    if (!('x' in e)) return;
    this.carry = carry ?? { vx: 0, vy: 0 };
    switch (e.type) {
      case 'impact':
        this.impact(e);
        break;
      case 'fire': {
        const at = { x: e.x + Math.cos(e.dir), y: e.y + Math.sin(e.dir), z: e.z ?? GUNS_AT };
        if (e.shot === ('rocket' satisfies KindId)) {
          // A rocket's launcher is open behind, and most of the fire and smoke comes out there.
          const breech = { x: e.x - Math.cos(e.dir) * 3, y: e.y - Math.sin(e.dir) * 3, z: GUNS_AT };
          this.add(breech, { life: 0.18, r0: 0.7, r1: 2.2, tint: '#ffb950', alpha: 0.95 });
          this.spray(breech, 12, e.dir + Math.PI, 0.45, [4, 16], [0.2, 2], { life: 2.6, r0: 0.6, r1: 2.8, tint: POWDER, alpha: 0.6, drag: 2.2 });
          this.spray(at, 3, e.dir, 0.3, [3, 9], [0.3, 1], { life: 1.6, r0: 0.4, r1: 1.4, tint: POWDER, alpha: 0.5, drag: 2 });
          break;
        }
        this.add(at, { life: 0.1, r0: 0.9, r1: 1.7, tint: FLASH, alpha: 0.95 });
        this.spray(at, 5, e.dir, 0.2, [5, 18], [0.3, 1.4], { life: 3, r0: 0.7, r1: 3.2, tint: POWDER, alpha: 0.55, drag: 1.9 });
        break;
      }
      case 'sunk':
        this.ring(e.x, e.y, 32, 3);
        this.spray({ x: e.x, y: e.y, z: 0 }, 14, 0, Math.PI, [2, 9], [2, 8], { life: 2, r0: 1.4, r1: 0.8, tint: FOAM, falls: 0.7 });
        break;
    }
  }

  /** Smoke off a ship that is badly hurt. `worst` is how bad, 0 to 1. */
  smoke(x: number, y: number, z: number, worst: number, dt: number): void {
    this.carry = { vx: 0, vy: 0 };
    if (Math.random() < dt * 7 * worst) this.add({ x: x + rand(-2, 2), y: y + rand(-2, 2), z }, { vx: rand(0.4, 1.4), vy: rand(-0.4, 0.4), vz: rand(2, 3.4), life: 4, r0: 0.7, r1: 3.4, tint: SOOT, alpha: 0.5 });
  }

  update(dt: number): void {
    if (this.bits.length > MOST) this.bits.splice(0, this.bits.length - MOST);
    this.bits = this.bits.filter((b) => {
      b.age += dt;
      const k = Math.min(1, b.drag * dt);
      b.vx -= b.vx * k;
      b.vy -= b.vy * k;
      b.vz -= b.vz * k + 9.8 * b.falls * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      return b.age < b.life && !(b.falls > 0 && b.z < -0.5);
    });
  }

  paint(brush: Brush): void {
    for (const b of this.bits) {
      if (!near(brush, b, 1600)) continue;
      const f = b.age / b.life;
      const r = b.r0 + (b.r1 - b.r0) * f;
      if (b.form === 'chip') brush.batches.put(CUBE, matrix(b.x, b.y, b.z, b.age * 9, [r * 1.7, r * 0.5, r * 0.6], b.age * 7), colour(b.tint));
      else brush.batches.putSoft(b.form === 'ring' ? RING : BALL, matrix(b.x, b.y, b.z, 0, b.form === 'ring' ? [r, 1, r] : r), colour(b.tint), b.alpha * (1 - f));
    }
  }
}
