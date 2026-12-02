import { hash2 } from './math.ts';
import type { Ship } from './ship.ts';

// The ocean is infinite: islands are generated deterministically per grid cell,
// so every client (and eventually the server) agrees on the map from the seed alone.

export const CELL = 700;
export const SPAWN = { x: CELL / 2, y: CELL / 2 };
const ISLAND_CHANCE = 0.45;

interface Harmonic {
  k: number;
  amp: number;
  phase: number;
}

export interface Island {
  x: number;
  y: number;
  r: number;
  harmonics: Harmonic[];
}

const cache = new Map<string, Island | null>();

export function islandInCell(cx: number, cy: number): Island | null {
  const key = cx + ',' + cy;
  let isl = cache.get(key);
  if (isl !== undefined) return isl;

  isl = null;
  const isSpawnCell = cx === 0 && cy === 0;
  if (!isSpawnCell && hash2(cx, cy, 0) < ISLAND_CHANCE) {
    const harmonics: Harmonic[] = [];
    for (let i = 0; i < 3; i++) {
      harmonics.push({
        k: i + 2,
        amp: (0.22 * hash2(cx, cy, 10 + i)) / (i + 1),
        phase: hash2(cx, cy, 20 + i) * Math.PI * 2,
      });
    }
    isl = {
      x: (cx + 0.3 + 0.4 * hash2(cx, cy, 1)) * CELL,
      y: (cy + 0.3 + 0.4 * hash2(cx, cy, 2)) * CELL,
      r: 60 + 90 * hash2(cx, cy, 3),
      harmonics,
    };
  }
  cache.set(key, isl);
  return isl;
}

/** Shoreline distance from the island centre in a given direction. */
export function islandRadius(isl: Island, angle: number): number {
  let f = 1;
  for (const h of isl.harmonics) f += h.amp * Math.sin(h.k * angle + h.phase);
  return isl.r * f;
}

/** The island whose shore is within `margin` metres of a point, if any. */
export function nearIsland(x: number, y: number, margin: number): Island | null {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  for (let iy = cy - 1; iy <= cy + 1; iy++) {
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      const isl = islandInCell(ix, iy);
      if (!isl) continue;
      const dx = x - isl.x;
      const dy = y - isl.y;
      if (Math.hypot(dx, dy) < islandRadius(isl, Math.atan2(dy, dx)) + margin) return isl;
    }
  }
  return null;
}

/** Push the ship out of any island it has run into. Sets ship.aground. */
export function collideShip(s: Ship, dt: number): void {
  s.aground = false;
  const cx = Math.floor(s.x / CELL);
  const cy = Math.floor(s.y / CELL);
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);

  for (let iy = cy - 1; iy <= cy + 1; iy++) {
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      const isl = islandInCell(ix, iy);
      if (!isl) continue;
      // Test bow, midships and stern.
      for (let p = -1; p <= 1; p++) {
        const off = p * s.cls.length * 0.4;
        const dx = s.x + fx * off - isl.x;
        const dy = s.y + fy * off - isl.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const shore = islandRadius(isl, Math.atan2(dy, dx)) + s.cls.beam * 0.4;
        if (d >= shore) continue;

        const nx = dx / d;
        const ny = dy / d;
        s.x += nx * (shore - d);
        s.y += ny * (shore - d);
        const vn = s.vx * nx + s.vy * ny;
        if (vn < 0) {
          s.vx -= vn * nx;
          s.vy -= vn * ny;
        }
        // Scraping along the bottom bleeds speed.
        const k = Math.max(0, 1 - 2 * dt);
        s.vx *= k;
        s.vy *= k;
        s.aground = true;
      }
    }
  }
}
