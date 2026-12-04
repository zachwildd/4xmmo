import { create, each, remove } from '../entities.ts';
import type { Game } from '../game.ts';
import { ITEMS } from '../items.ts';
import type { ItemId } from '../items.ts';
import { creatures, strike } from './creature.ts';
import type { CreatureEntity } from './creature.ts';
import { def } from '../kinds.ts';
import { older, spent } from './flight.ts';
import { shift } from './pos.ts';

// Bullet: what a ranged weapon looses, be it a ball, a pellet or an arrow. It flies straight
// and level, and stops at the first creature in its way, or when it has gone as far as it can.

export interface Bullet {
  /** The weapon it came from, which says what it does to what it hits, and how it looks. */
  item: ItemId;
}

/** A weapon is loosed: one bullet leaves this point at this speed, to fly for `life` seconds. */
export function looseBullet(game: Game, item: ItemId, x: number, y: number, vx: number, vy: number, life: number): void {
  create(game, 'shot', { pos: { x, y }, motion: { vx, vy }, flight: { age: 0, life }, bullet: { item } });
}

/** Every bullet flies on, and stops at the first creature it meets. */
export function stepBullets(game: Game, dt: number): void {
  for (const e of each(game, 'pos', 'motion', 'flight', 'bullet')) {
    const step = Math.min(dt, e.flight.life - e.flight.age);
    const dx = e.motion.vx * step;
    const dy = e.motion.vy * step;
    const len2 = dx * dx + dy * dy || 1e-9;
    // A bullet covers most of a creature's width in one step, so test the whole
    // stretch it crossed, not just where it ended up. The first one along it is hit.
    let hit: CreatureEntity | null = null;
    let hitAt = Infinity;
    for (const m of creatures(game)) {
      const along = Math.max(0, Math.min(1, ((m.pos.x - e.pos.x) * dx + (m.pos.y - e.pos.y) * dy) / len2));
      if (Math.hypot(e.pos.x + dx * along - m.pos.x, e.pos.y + dy * along - m.pos.y) > def(m, 'body').radius) continue;
      if (along < hitAt) {
        hitAt = along;
        hit = m;
      }
    }
    if (hit) {
      strike(game, hit, ITEMS[e.bullet.item].weapon!, e.motion.vx, e.motion.vy);
      remove(e);
      continue;
    }
    shift(e.pos, dx, dy);
    older(e.flight, dt);
    if (spent(e.flight)) {
      game.events.push({ type: 'shot-spent', x: e.pos.x, y: e.pos.y });
      remove(e);
    }
  }
}
