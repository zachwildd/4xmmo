import { create, each } from '../entities.ts';
import type { With } from '../entities.ts';
import type { Game, Player, World } from '../game.ts';
import { CELL, islandInCell, islandRadius, pierClosest } from '../islands.ts';
import type { Harbor } from '../islands.ts';
import { createStorage } from '../items.ts';
import { def, kindDef } from '../kinds.ts';
import type { KindId } from '../kinds.ts';
import { loaded } from './guns.ts';
import { hurt, unhurt } from './health.ts';
import { idle } from './intent.ts';
import { isMoored } from './mooring.ts';
import { push, slow } from './motion.ts';
import { shift } from './pos.ts';
import { furled, lower, orderSail } from './sails.ts';
import { spill } from './stack.ts';

// Hull: the body of a ship, and the room she takes up on the water. What she runs into, what
// can hit her, and her going down when she has taken all she can, are here.

export interface HullDef {
  /** Length and beam, in metres. */
  length: number;
  beam: number;
}

export interface Hull {
  /** Touching land or a pier this tick. */
  aground: boolean;
  /** 0 while afloat; seconds since she started going down otherwise. */
  sinking: number;
}

/** A ship: an entity with a hull, and everything every ship has along with one. */
export type Ship = With<'pos' | 'heading' | 'motion' | 'health' | 'storage' | 'hull' | 'sails' | 'guns'>;

/** Seconds a ship takes to go down. After that she is gone. */
export const SINK_TIME = 5;

/** Every ship in the world, whoever's she is, oldest first. */
export function ships(world: World): Ship[] {
  return [...each(world, 'pos', 'heading', 'motion', 'health', 'storage', 'hull', 'sails', 'guns')];
}

/** Put a new ship of a kind into the world: heading north, stopped, whole and empty. `owner` is the player she belongs to, if anyone. */
export function createShip(game: World & { nextId: number }, kind: KindId, x: number, y: number, owner?: number): Ship {
  const d = kindDef(kind);
  return create(game, kind, {
    ...(owner === undefined ? {} : { owner }),
    pos: { x, y },
    heading: -Math.PI / 2,
    motion: { vx: 0, vy: 0 },
    health: unhurt(d.health!),
    storage: createStorage(d.storage!.capacity),
    hull: { aground: false, sinking: 0 },
    sails: furled(),
    guns: loaded(),
    intent: idle(),
    // Only a ship that is someone's can be given orders.
    ...(owner === undefined ? {} : { orders: [] }),
  }) as Ship;
}

/** Is a point within a ship's hull, taken as an ellipse `grow` metres bigger all round than she is? */
export function pointInHull(s: Ship, x: number, y: number, grow = 0.5): boolean {
  const { length, beam } = def(s, 'hull');
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const dx = x - s.pos.x;
  const dy = y - s.pos.y;
  const lx = (dx * fx + dy * fy) / (length / 2 + grow);
  const ly = (-dx * fy + dy * fx) / (beam / 2 + grow);
  return lx * lx + ly * ly < 1;
}

/**
 * A ship takes damage. If that is the end of her she starts to sink and her cargo spills
 * into the sea, and `by`, the player whose doing it was, if anyone's, is credited with her.
 */
export function damageShip(game: Game, s: Ship, damage: number, by: Player | null): void {
  if (!hurt(s.health, damage)) return;
  s.hull.sinking = 1e-6;
  game.events.push({ type: 'sunk', x: s.pos.x, y: s.pos.y });
  spill(game, s.storage, s.pos.x, s.pos.y, def(s, 'hull').length * 0.35);
  if (by) by.kills++;
}

/** Every ship that is going down goes down a little further: her sails come in and she loses her way. */
export function stepSinking(world: World, dt: number): void {
  for (const s of ships(world)) {
    if (s.hull.sinking === 0) continue;
    s.hull.sinking += dt;
    slow(s.motion, Math.max(0, 1 - 1.5 * dt));
    orderSail(s.sails, 0);
    lower(s.sails, dt);
  }
}

/** Afloat again and off the bottom, at once: for a ship made new. */
export function raise(hull: Hull): void {
  hull.sinking = 0;
  hull.aground = false;
}

/** Crude hull-vs-hull: keep ships from sailing through each other. */
export function separateShips(world: World): void {
  const all = ships(world);
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const min = (def(a, 'hull').length + def(b, 'hull').length) * 0.275;
      if (d >= min) continue;
      const nx = dx / d;
      const ny = dy / d;
      const apart = (min - d) / 2;
      shift(a.pos, -nx * apart, -ny * apart);
      shift(b.pos, nx * apart, ny * apart);
      const closing = (a.motion.vx - b.motion.vx) * nx + (a.motion.vy - b.motion.vy) * ny;
      if (closing > 0) {
        push(a.motion, -nx * closing * 0.5, -ny * closing * 0.5);
        push(b.motion, nx * closing * 0.5, ny * closing * 0.5);
      }
    }
  }
}

/** She has touched something at this point of her hull: out of it by `depth` along the way out, no speed into it, and less speed along it. */
function ground(s: Ship, nx: number, ny: number, depth: number, dt: number): void {
  shift(s.pos, nx * depth, ny * depth);
  const vn = s.motion.vx * nx + s.motion.vy * ny;
  if (vn < 0) push(s.motion, -vn * nx, -vn * ny);
  // Scraping along the bottom bleeds speed.
  slow(s.motion, Math.max(0, 1 - 2 * dt));
  s.hull.aground = true;
}

/** Every ship that is free to move is pushed out of whatever land she has run into. */
export function stepGrounding(world: World, dt: number): void {
  for (const s of ships(world)) if (!isMoored(s)) collideShip(s, world.harbors, dt);
}

/** Push the ship out of any island or pier she has run into, and say whether she is aground. */
export function collideShip(s: Ship, harbors: Harbor[], dt: number): void {
  const { length, beam } = def(s, 'hull');
  s.hull.aground = false;
  const cx = Math.floor(s.pos.x / CELL);
  const cy = Math.floor(s.pos.y / CELL);
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);

  for (let iy = cy - 1; iy <= cy + 1; iy++) {
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      const isl = islandInCell(ix, iy);
      if (!isl) continue;
      // Test bow, midships and stern.
      for (let p = -1; p <= 1; p++) {
        const off = p * length * 0.4;
        const dx = s.pos.x + fx * off - isl.x;
        const dy = s.pos.y + fy * off - isl.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const shore = islandRadius(isl, Math.atan2(dy, dx)) + beam * 0.4;
        if (d < shore) ground(s, dx / d, dy / d, shore - d, dt);
      }
    }
  }

  // Piers: same three-point test against the walkway.
  for (const { pier: p } of harbors) {
    for (let k = -1; k <= 1; k++) {
      const off = k * length * 0.4;
      const px = s.pos.x + fx * off;
      const py = s.pos.y + fy * off;
      const c = pierClosest(p, px, py);
      const min = p.width / 2 + beam * 0.4;
      if (c.d >= min || c.d < 1e-6) continue;
      ground(s, (px - c.x) / c.d, (py - c.y) / c.d, min - c.d, dt);
    }
  }
}
