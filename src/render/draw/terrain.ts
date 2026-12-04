import { hash2, TAU } from '../../sim/math.ts';
import { CELL, islandInCell, islandRadius } from '../../sim/islands.ts';
import type { Island } from '../../sim/islands.ts';
import { visible } from '../frame.ts';
import type { Frame } from '../frame.ts';

// The sea and the islands in it.

/** The open sea: what the whole view is filled with before anything is drawn on it. */
export const WATER = '#1c5878';
const WAVE_CELL = 60;

/** Every island that might show in the view. */
export function islandsInView(f: Frame): Island[] {
  const islands: Island[] = [];
  for (let cy = Math.floor(f.y0 / CELL) - 1; cy <= Math.floor(f.y1 / CELL) + 1; cy++) {
    for (let cx = Math.floor(f.x0 / CELL) - 1; cx <= Math.floor(f.x1 / CELL) + 1; cx++) {
      const isl = islandInCell(cx, cy);
      if (isl) islands.push(isl);
    }
  }
  return islands;
}

/** The paler water round an island, which goes under the waves and wakes. */
export function drawShallows(f: Frame, isl: Island): void {
  fillBlob(f.ctx, isl, 1.38, 'rgba(70, 170, 190, 0.28)');
  fillBlob(f.ctx, isl, 1.18, 'rgba(110, 205, 210, 0.35)');
}

/** The island itself: beach, grass, and what grows and lies on them. */
export function drawLand(f: Frame, isl: Island): void {
  fillBlob(f.ctx, isl, 1.03, '#f3e6bd');
  fillBlob(f.ctx, isl, 1.0, '#e2cf9a');
  fillBlob(f.ctx, isl, 0.8, '#78a85a');
  fillBlob(f.ctx, isl, 0.55, '#5a8f4a');
  drawDecor(f, isl);
}

interface Decor {
  x: number;
  y: number;
  r: number;
  bush: boolean;
}
const decorCache = new WeakMap<Island, Decor[]>();
const DECOR_GRID = 9;

/** Bushes inland and rocks on the beach, so the ground has landmarks when you walk on it. */
function islandDecor(isl: Island): Decor[] {
  let list = decorCache.get(isl);
  if (list) return list;
  list = [];
  const reach = Math.ceil((isl.r * 1.3) / DECOR_GRID);
  const gx0 = Math.round(isl.x / DECOR_GRID);
  const gy0 = Math.round(isl.y / DECOR_GRID);
  for (let gy = gy0 - reach; gy <= gy0 + reach; gy++) {
    for (let gx = gx0 - reach; gx <= gx0 + reach; gx++) {
      const x = (gx + hash2(gx, gy, 31)) * DECOR_GRID;
      const y = (gy + hash2(gx, gy, 32)) * DECOR_GRID;
      const dx = x - isl.x;
      const dy = y - isl.y;
      const f = Math.hypot(dx, dy) / islandRadius(isl, Math.atan2(dy, dx));
      const pick = hash2(gx, gy, 33);
      if (f < 0.74 && pick < 0.45) list.push({ x, y, r: 1.1 + 1.5 * hash2(gx, gy, 34), bush: true });
      else if (f > 0.83 && f < 0.96 && pick < 0.12) list.push({ x, y, r: 0.4 + 0.7 * hash2(gx, gy, 34), bush: false });
    }
  }
  decorCache.set(isl, list);
  return list;
}

function drawDecor(f: Frame, isl: Island): void {
  const { ctx } = f;
  for (const d of islandDecor(isl)) {
    if (!visible(f, d.x, d.y, 4)) continue;
    ctx.fillStyle = 'rgba(20, 40, 20, 0.2)';
    ctx.beginPath();
    ctx.arc(d.x + d.r * 0.25, d.y + d.r * 0.35, d.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = d.bush ? '#3f7a3a' : '#9a968c';
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = d.bush ? '#559447' : '#b8b4a8';
    ctx.beginPath();
    ctx.arc(d.x - d.r * 0.2, d.y - d.r * 0.25, d.r * 0.55, 0, TAU);
    ctx.fill();
  }
}

function fillBlob(ctx: CanvasRenderingContext2D, isl: Island, scale: number, fill: string): void {
  const N = 180;
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU;
    const r = islandRadius(isl, a) * scale;
    const x = isl.x + Math.cos(a) * r;
    const y = isl.y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** The way the swell rolls. Only for looks: nothing in the sim depends on it. */
const SWELL_DIR = -0.6;

/** Wave crests: short arcs that fade in, drift with the swell, and fade out. */
export function drawWaves(f: Frame): void {
  const { ctx, t, x0, y0, x1, y1 } = f;
  const wx = Math.cos(SWELL_DIR);
  const wy = Math.sin(SWELL_DIR);
  ctx.lineWidth = 0.7;
  ctx.lineCap = 'round';
  for (let cy = Math.floor(y0 / WAVE_CELL) - 1; cy <= Math.floor(y1 / WAVE_CELL) + 1; cy++) {
    for (let cx = Math.floor(x0 / WAVE_CELL) - 1; cx <= Math.floor(x1 / WAVE_CELL) + 1; cx++) {
      const p = (t * 0.22 + hash2(cx, cy, 3)) % 1;
      const alpha = Math.sin(Math.PI * p) * 0.28;
      if (alpha < 0.02) continue;
      const drift = (p - 0.5) * 16;
      const x = (cx + hash2(cx, cy, 1)) * WAVE_CELL + wx * drift;
      const y = (cy + hash2(cx, cy, 2)) * WAVE_CELL + wy * drift;
      const len = 3 + 5 * hash2(cx, cy, 4);
      ctx.strokeStyle = `rgba(215, 240, 250, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(x + wy * len, y - wx * len);
      ctx.quadraticCurveTo(x + wx * 3.5, y + wy * 3.5, x - wy * len, y + wx * len);
      ctx.stroke();
    }
  }
}
