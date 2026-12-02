import { hash2 } from './math.ts';
import type { Ship } from './ship.ts';

// The ocean is infinite: islands are generated deterministically per grid cell,
// so every client (and eventually the server) agrees on the map from the seed alone.

export const CELL = 700;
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
  // Cell (0, 0) always holds the home island: a big, fairly round one in the middle of the cell.
  const isHome = cx === 0 && cy === 0;
  if (isHome || hash2(cx, cy, 0) < ISLAND_CHANCE) {
    const harmonics: Harmonic[] = [];
    for (let i = 0; i < 3; i++) {
      harmonics.push({
        k: i + 2,
        amp: ((isHome ? 0.12 : 0.22) * hash2(cx, cy, 10 + i)) / (i + 1),
        phase: hash2(cx, cy, 20 + i) * Math.PI * 2,
      });
    }
    isl = {
      x: (cx + (isHome ? 0.5 : 0.3 + 0.4 * hash2(cx, cy, 1))) * CELL,
      y: (cy + (isHome ? 0.5 : 0.3 + 0.4 * hash2(cx, cy, 2))) * CELL,
      r: isHome ? 130 : 60 + 90 * hash2(cx, cy, 3),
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

// --- Piers ---------------------------------------------------------------------
// The first thing built on land. A pier is a straight walkway from the beach out
// into water deep enough to berth a ship: people walk on it, ships bump into it.

export interface Pier {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  /** The island it is built on. */
  island: Island;
}

/** One slot in a harbour: a stretch of pier edge a ship can lie alongside. */
export interface Berth {
  /** The middle of the berth, on the edge of the pier. */
  x: number;
  y: number;
  /** Unit vector pointing away from the pier, toward where the ship lies. */
  nx: number;
  ny: number;
  /** The way a moored ship's bow points. */
  heading: number;
  /** The longest ship that fits. */
  maxLength: number;
}

/** A structure with a limited number of berths where ships can be kept. */
export interface Harbor {
  id: number;
  name: string;
  pier: Pier;
  berths: Berth[];
}

/** Closest point on a pier's centreline, and the distance to it. */
export function pierClosest(p: Pier, x: number, y: number): { x: number; y: number; d: number } {
  const ax = p.x1 - p.x0;
  const ay = p.y1 - p.y0;
  const t = Math.max(0, Math.min(1, ((x - p.x0) * ax + (y - p.y0) * ay) / (ax * ax + ay * ay)));
  const cx = p.x0 + ax * t;
  const cy = p.y0 + ay * t;
  return { x: cx, y: cy, d: Math.hypot(x - cx, y - cy) };
}

export type HarborTier = 'small' | 'large';

/**
 * Harbour sizes. Berths are [metres out from the shore, side of the pier, longest ship].
 * The large harbour is the small one with a longer pier and two more berths, in the
 * same order, so a ship moored in a small harbour keeps its berth through an upgrade.
 */
export const HARBOR_TIERS: Record<HarborTier, { length: number; berths: [number, 1 | -1, number][] }> = {
  small: { length: 45, berths: [[29, 1, 30], [24, -1, 22]] },
  large: { length: 80, berths: [[29, 1, 30], [24, -1, 22], [63, 1, 30], [50, -1, 22]] },
};

/** Lay out a harbour whose pier leaves an island's shore at `angle` (as seen from the island's centre). */
export function layoutHarbor(id: number, name: string, island: Island, angle: number, tier: HarborTier): Harbor {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const shore = islandRadius(island, angle);
  // A point `out` metres from the island centre along the pier, `side` metres to its left looking out to sea.
  const at = (out: number, side = 0) => ({
    x: island.x + dx * out + dy * side,
    y: island.y + dy * out - dx * side,
  });
  const width = 4;
  const start = at(shore - 8);
  const end = at(shore + HARBOR_TIERS[tier].length);
  const pier: Pier = { x0: start.x, y0: start.y, x1: end.x, y1: end.y, width, island };
  const berths = HARBOR_TIERS[tier].berths.map(([out, side, maxLength]): Berth => ({
    ...at(shore + out, (side * width) / 2),
    nx: dy * side,
    ny: -dx * side,
    heading: angle, // bows point out to sea
    maxLength,
  }));
  return { id, name, pier, berths };
}

/** Where a new game starts: the home island, its harbour and where the player stands. */
function makeHome() {
  const island = islandInCell(0, 0)!;
  const angle = Math.PI / 2; // the pier runs due south off the beach
  const harbor = layoutHarbor(0, 'Home Harbour', island, angle, 'large');
  const shore = islandRadius(island, angle);
  return {
    island,
    pier: harbor.pier,
    harbor,
    /** On the beach at the foot of the pier, looking down it. */
    spawn: { x: island.x + Math.cos(angle) * (shore - 12), y: island.y + Math.sin(angle) * (shore - 12), facing: angle },
  };
}
export const HOME = makeHome();

// Piers and harbours in the world right now. The home harbour is always first;
// the rest are player-built and are kept in step with the game's structures.
// (One shared list: fine for a single running game, to be owned by the game when there is a server.)
export const PIERS: Pier[] = [HOME.pier];
export const HARBORS: Harbor[] = [HOME.harbor];

/** Replace the player-built harbours. */
export function setBuiltHarbors(list: Harbor[]): void {
  HARBORS.length = 1;
  PIERS.length = 1;
  for (const h of list) {
    HARBORS.push(h);
    PIERS.push(h.pier);
  }
}

export function getHarbor(id: number): Harbor | undefined {
  return HARBORS.find((h) => h.id === id);
}

/** Can a person stand here? Islands and piers count. */
export function onLand(x: number, y: number): boolean {
  if (nearIsland(x, y, 0)) return true;
  for (const p of PIERS) if (pierClosest(p, x, y).d <= p.width / 2) return true;
  return false;
}

/**
 * Like nearIsland, but piers count too. Returns the island to steer away from
 * (for a pier, the island it is built on).
 */
export function nearLand(x: number, y: number, margin: number): Island | null {
  const isl = nearIsland(x, y, margin);
  if (isl) return isl;
  for (const p of PIERS) if (pierClosest(p, x, y).d <= p.width / 2 + margin) return p.island;
  return null;
}

/** Push the ship out of any island or pier it has run into. Sets ship.aground. */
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

  // Piers: same three-point test against the walkway.
  for (const p of PIERS) {
    for (let k = -1; k <= 1; k++) {
      const off = k * s.cls.length * 0.4;
      const px = s.x + fx * off;
      const py = s.y + fy * off;
      const c = pierClosest(p, px, py);
      const min = p.width / 2 + s.cls.beam * 0.4;
      if (c.d >= min || c.d < 1e-6) continue;
      const nx = (px - c.x) / c.d;
      const ny = (py - c.y) / c.d;
      s.x += nx * (min - c.d);
      s.y += ny * (min - c.d);
      const vn = s.vx * nx + s.vy * ny;
      if (vn < 0) {
        s.vx -= vn * nx;
        s.vy -= vn * ny;
      }
      const drag = Math.max(0, 1 - 2 * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.aground = true;
    }
  }
}
