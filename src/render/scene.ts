import { CHARACTER_RADIUS, helmPosition } from '../sim/character.ts';
import type { Character } from '../sim/character.ts';
import { DROP_LIFE, GUN_RANGE, GUN_SPREAD, SINK_TIME } from '../sim/game.ts';
import type { Drop, Game } from '../sim/game.ts';
import { FISTS, ITEMS, wieldedItem } from '../sim/items.ts';
import type { ItemId } from '../sim/items.ts';
import { hash2, TAU } from '../sim/math.ts';
import { BOAR, GULL } from '../sim/monsters.ts';
import type { Monster } from '../sim/monsters.ts';
import type { Ship } from '../sim/ship.ts';
import type { BuildView } from '../build.ts';
import { harborOf, hasJob, jobProgress, STRUCTURES, SUPPLY_RANGE, supplier } from '../sim/structures.ts';
import type { Structure, StructureKind } from '../sim/structures.ts';
import { berthTaken } from '../sim/harbor.ts';
import { CELL, HARBORS, islandInCell, islandRadius, onLand, PIERS } from '../sim/world.ts';
import type { Harbor, Pier } from '../sim/world.ts';
import type { Island } from '../sim/world.ts';
import type { Effects } from './effects.ts';
import type { Wake } from './wake.ts';

interface Palette {
  hull: string;
  deck: string;
  sail: string;
  pennant: string;
}
const PLAYER: Palette = { hull: '#5b3a21', deck: '#b98f5e', sail: '#f4ecd8', pennant: '#2f6fd6' };
/** Another player. */
const OTHER: Palette = { hull: '#4a3524', deck: '#a8835a', sail: '#efe6d0', pennant: '#3fa860' };
const ENEMY: Palette = { hull: '#33241f', deck: '#8f7358', sail: '#cdb99a', pennant: '#d6392e' };

export interface Camera {
  x: number;
  y: number;
  /** Pixels per metre. */
  zoom: number;
}

const WATER = '#1c5878';
const WAVE_CELL = 60;

export function drawScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  cam: Camera,
  game: Game,
  wakes: Map<number, Wake>,
  effects: Effects,
  build: BuildView | null = null,
  /** The structure whose detail view is open, to be ringed. */
  selected: { x: number; y: number; r: number } | null = null,
): void {
  const t = game.time;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = WATER;
  ctx.fillRect(0, 0, w, h);

  // World space from here on.
  const z = cam.zoom * dpr;
  ctx.setTransform(z, 0, 0, z, (w / 2) * dpr - cam.x * z, (h / 2) * dpr - cam.y * z);
  const halfW = w / 2 / cam.zoom;
  const halfH = h / 2 / cam.zoom;
  const x0 = cam.x - halfW;
  const x1 = cam.x + halfW;
  const y0 = cam.y - halfH;
  const y1 = cam.y + halfH;

  const islands: Island[] = [];
  for (let cy = Math.floor(y0 / CELL) - 1; cy <= Math.floor(y1 / CELL) + 1; cy++) {
    for (let cx = Math.floor(x0 / CELL) - 1; cx <= Math.floor(x1 / CELL) + 1; cx++) {
      const isl = islandInCell(cx, cy);
      if (isl) islands.push(isl);
    }
  }

  for (const isl of islands) {
    fillBlob(ctx, isl, 1.38, 'rgba(70, 170, 190, 0.28)');
    fillBlob(ctx, isl, 1.18, 'rgba(110, 205, 210, 0.35)');
  }
  drawWaves(ctx, x0, y0, x1, y1, t);
  for (const wake of wakes.values()) wake.draw(ctx);
  for (const isl of islands) {
    fillBlob(ctx, isl, 1.03, '#f3e6bd');
    fillBlob(ctx, isl, 1.0, '#e2cf9a');
    fillBlob(ctx, isl, 0.8, '#78a85a');
    fillBlob(ctx, isl, 0.55, '#5a8f4a');
    drawDecor(ctx, isl, x0, y0, x1, y1);
  }
  // Planned harbours (and the bigger harbour an upgrade will make) lie under the real piers.
  for (const s of game.structures) {
    if (STRUCTURES[s.kind].site === 'shore' && (!s.built || s.upgrade)) drawGhost(ctx, s.upgrade ?? s.kind, s, GHOST);
  }
  for (const harbor of HARBORS) drawBerths(ctx, harbor, game.ships);
  for (const pier of PIERS) drawPier(ctx, pier);
  for (const s of game.structures) drawStructure(ctx, s, cam.zoom);
  if (build?.placement && build.tool && build.tool !== 'upgrade' && build.tool !== 'demolish') {
    drawGhost(ctx, build.tool, build.placement, build.placement.ok ? GHOST_OK : GHOST_BAD);
  } else if (build?.target) {
    // Ring the thing a tool would act on.
    const s = build.target;
    ctx.strokeStyle = build.ok ? (build.tool === 'demolish' ? 'rgba(255, 110, 100, 0.9)' : 'rgba(140, 235, 140, 0.9)') : 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.beginPath();
    ctx.arc(s.x, s.y, STRUCTURES[s.kind].site === 'land' ? (STRUCTURES[s.kind].radius ?? 1) + 0.7 : 6, 0, TAU);
    ctx.stroke();
  }
  if (selected) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 2 / cam.zoom;
    ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
    ctx.beginPath();
    ctx.arc(selected.x, selected.y, selected.r, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (build) {
    // Where building sites are supplied from: around the stopped ship, and around every storehouse.
    ctx.lineWidth = 1.5 / cam.zoom;
    ctx.setLineDash([8 / cam.zoom, 6 / cam.zoom]);
    ctx.strokeStyle = 'rgba(110, 190, 255, 0.55)';
    if (supplier(game, game.player)) {
      ctx.beginPath();
      ctx.arc(game.player.x, game.player.y, SUPPLY_RANGE, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(216, 169, 58, 0.6)';
    const reach: { x: number; y: number; r: number }[] = game.structures.filter((s) => STRUCTURES[s.kind].supplyRange).map((s) => ({ x: s.x, y: s.y, r: STRUCTURES[s.kind].supplyRange! }));
    if (build.placement && build.tool && STRUCTURES[build.tool as StructureKind]?.supplyRange) reach.push({ x: build.placement.x, y: build.placement.y, r: STRUCTURES[build.tool as StructureKind].supplyRange! });
    for (const c of reach) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  for (const d of game.drops) {
    if (d.x > x0 - 5 && d.x < x1 + 5 && d.y > y0 - 5 && d.y < y1 + 5) drawDrop(ctx, d, t, cam.zoom);
  }
  if (game.character.atHelm) drawFiringArcs(ctx, game.player);
  for (const ship of game.ships) {
    drawShip(ctx, ship, t, ship.owner === game.local.id ? PLAYER : ship.owner !== null ? OTHER : ENEMY);
  }
  for (const m of game.monsters) {
    if (m.x > x0 - 3 && m.x < x1 + 3 && m.y > y0 - 3 && m.y < y1 + 3) drawMonster(ctx, m, t);
  }
  // Other players, then you on top, then their names.
  for (const p of game.players) if (p !== game.local) drawCharacter(ctx, p.character, t);
  drawCharacter(ctx, game.character, t);
  ctx.font = `600 ${12 / cam.zoom}px -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const p of game.players) {
    if (p === game.local) continue;
    // The name rides over the ship while they are aboard her, over their head otherwise.
    const at = p.character.aboard ? { x: p.ship.x, y: p.ship.y - p.ship.cls.length / 2 - 4 } : { x: p.character.x, y: p.character.y - 1.4 };
    ctx.lineWidth = 3 / cam.zoom;
    ctx.strokeStyle = 'rgba(8, 24, 36, 0.7)';
    ctx.strokeText(p.name, at.x, at.y);
    ctx.fillStyle = '#d8f5df';
    ctx.fillText(p.name, at.x, at.y);
  }
  drawBalls(ctx, game);
  drawShots(ctx, game);
  effects.draw(ctx);
}

/** Floating loot: a crate banded in the cargo's colour, or the object itself on a bit of wreckage. */
function drawDrop(ctx: CanvasRenderingContext2D, d: Drop, t: number, zoom: number): void {
  const def = ITEMS[d.item];
  const fade = Math.min(1, (DROP_LIFE - d.age) / 10, d.age / 0.4);
  const bob = Math.sin(t * 2 + d.id) * 0.12;
  // Crates grow a little with what's in them, and never get too small to spot from the helm.
  const size = Math.max(def.bulk ? 1.5 + 0.12 * d.qty : 1.3, 7 / zoom);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(d.x, d.y);

  // At sea, two faint ripples spread a little way from its edge, so it sits in the water.
  if (!onLand(d.x, d.y)) {
    const edge = size * (def.bulk || def.weapon ? 0.7 : 0.3);
    ctx.lineWidth = Math.max(0.06, 0.8 / zoom);
    for (let i = 0; i < 2; i++) {
      const ripple = (t * 0.35 + d.id * 0.37 + i * 0.5) % 1;
      ctx.strokeStyle = `rgba(235, 248, 255, ${0.35 * (1 - ripple)})`;
      ctx.beginPath();
      ctx.arc(0, 0, edge + size * 0.3 * ripple, 0, TAU);
      ctx.stroke();
    }
  }

  ctx.rotate(d.id * 1.7 + bob * 0.5);
  const s = size * (1 + bob * 0.3);
  if (def.bulk) {
    ctx.fillStyle = 'rgba(0, 20, 35, 0.25)';
    ctx.fillRect(-s / 2 + 0.2, -s / 2 + 0.25, s, s);
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.fillStyle = `rgb(${def.color})`;
    ctx.fillRect(-s / 2, -s * 0.17, s, s * 0.34);
    ctx.strokeStyle = '#4a3220';
    ctx.lineWidth = s * 0.08;
    ctx.strokeRect(-s / 2, -s / 2, s, s);
  } else if (!def.weapon) {
    // Something small: a bundle in the item's colour.
    ctx.fillStyle = 'rgba(0, 20, 20, 0.25)';
    ctx.beginPath();
    ctx.arc(0.08, 0.1, s * 0.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgb(${def.color})`;
    ctx.strokeStyle = 'rgba(40, 25, 15, 0.8)';
    ctx.lineWidth = s * 0.05;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.3, 0, TAU);
    ctx.fill();
    ctx.stroke();
  } else {
    // A weapon: blade, guard, grip. At sea it floats on a bit of wreckage.
    if (!onLand(d.x, d.y)) {
      ctx.fillStyle = '#8a6238';
      ctx.fillRect(-s * 0.7, -s * 0.28, s * 1.4, s * 0.56);
    }
    ctx.lineCap = 'round';
    if (def.weapon.style === 'gun') {
      // A gun lying on its side, drawn to the same pattern as the one in the hand.
      ctx.scale(s * 0.75, s * 0.75);
      drawGun(ctx, -GUNS[d.item]!.barrel / 2 - 0.1, 0, 0, 0.3, d.item);
    } else if (def.weapon.style === 'bow') {
      ctx.scale(s * 0.75, s * 0.75);
      drawBow(ctx, 0, 0, 0);
    } else if (def.weapon.style === 'blunt') {
      // A mace: a wooden haft with a lump of iron on the end.
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = s * 0.12;
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, 0);
      ctx.lineTo(s * 0.35, 0);
      ctx.stroke();
      ctx.fillStyle = `rgb(${def.color})`;
      ctx.strokeStyle = '#2a2d34';
      ctx.lineWidth = s * 0.06;
      ctx.beginPath();
      ctx.arc(s * 0.42, 0, s * 0.2, 0, TAU);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgb(${def.color})`;
      ctx.lineWidth = s * 0.13;
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, 0);
      ctx.lineTo(s * 0.6, 0);
      ctx.stroke();
      ctx.strokeStyle = '#d8a93a';
      ctx.lineWidth = s * 0.12;
      ctx.beginPath();
      ctx.moveTo(-s * 0.22, -s * 0.2);
      ctx.lineTo(-s * 0.22, s * 0.2);
      ctx.stroke();
      ctx.strokeStyle = '#3a2616';
      ctx.beginPath();
      ctx.moveTo(-s * 0.5, 0);
      ctx.lineTo(-s * 0.26, 0);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A plank walkway on posts. */
const GHOST = '110, 190, 255';
const GHOST_OK = '130, 235, 140';
const GHOST_BAD = '255, 100, 90';

/** A plan of a structure: translucent, in the given "r, g, b". */
function drawGhost(ctx: CanvasRenderingContext2D, kind: StructureKind, at: { x: number; y: number; rot: number }, rgb: string): void {
  ctx.fillStyle = `rgba(${rgb}, 0.35)`;
  ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
  if (STRUCTURES[kind].site === 'land') {
    const [w, h] = STRUCTURES[kind].size ?? [1.2, 0.9];
    ctx.lineWidth = Math.max(0.08, w * 0.03);
    ctx.fillRect(at.x - w / 2, at.y - h / 2, w, h);
    ctx.strokeRect(at.x - w / 2, at.y - h / 2, w, h);
    return;
  }
  const h = harborOf({ id: -1, kind, x: at.x, y: at.y, rot: at.rot } as Structure);
  if (!h) return;
  const p = h.pier;
  const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
  ctx.save();
  ctx.translate(p.x0, p.y0);
  ctx.rotate(Math.atan2(p.y1 - p.y0, p.x1 - p.x0));
  ctx.lineWidth = 0.3;
  ctx.fillRect(0, -p.width / 2, len, p.width);
  ctx.strokeRect(0, -p.width / 2, len, p.width);
  ctx.restore();
  for (const b of h.berths) {
    const wid = b.maxLength * 0.3;
    ctx.save();
    ctx.translate(b.x + b.nx * (0.5 + wid / 2), b.y + b.ny * (0.5 + wid / 2));
    ctx.rotate(b.heading);
    ctx.lineWidth = 0.25;
    ctx.setLineDash([1.6, 1.6]);
    ctx.strokeRect(-b.maxLength / 2, -wid / 2, b.maxLength, wid);
    ctx.restore();
  }
}

/** A chest (built or planned), and the marks and progress of any job on a structure. */
function drawStructure(ctx: CanvasRenderingContext2D, s: Structure, zoom: number): void {
  const land = STRUCTURES[s.kind].site === 'land';
  const [sw, sh] = STRUCTURES[s.kind].size ?? [1.2, 0.9];
  if (land && !s.built) drawGhost(ctx, s.kind, s, GHOST);
  else if (land && STRUCTURES[s.kind].supplyRange) {
    // A storehouse: a long shed with a pitched roof and a wide door, bigger tiers gaining roof bands.
    if (s.upgrade) drawGhost(ctx, s.upgrade, { x: s.x, y: s.y, rot: 0 }, GHOST);
    const x = s.x - sw / 2;
    const y = s.y - sh / 2;
    ctx.fillStyle = 'rgba(0, 20, 20, 0.25)';
    ctx.fillRect(x + 0.5, y + 0.6, sw, sh);
    ctx.fillStyle = '#9a6b3c';
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.18;
    ctx.fillRect(x, y, sw, sh);
    ctx.fillStyle = '#7d5530';
    ctx.fillRect(x, y, sw, sh / 2);
    ctx.strokeRect(x, y, sw, sh);
    // Ridge and planking.
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.moveTo(x, s.y);
    ctx.lineTo(x + sw, s.y);
    for (let px = x + 1; px < x + sw; px += 1) {
      ctx.moveTo(px, y);
      ctx.lineTo(px, y + sh);
    }
    ctx.strokeStyle = 'rgba(58, 38, 22, 0.45)';
    ctx.stroke();
    const tier = s.kind === 'storehouse' ? 1 : s.kind === 'storehouse-2' ? 2 : 3;
    ctx.fillStyle = '#d8a93a';
    for (let i = 0; i < tier; i++) ctx.fillRect(x + 0.5 + i * 0.7, y + 0.4, 0.4, sh - 0.8);
    // The door, on the seaward (south) side.
    ctx.fillStyle = '#3a2616';
    ctx.fillRect(s.x - 1, y + sh - 0.25, 2, 0.5);
  } else if (land) {
    ctx.fillStyle = 'rgba(0, 20, 20, 0.25)';
    ctx.fillRect(s.x - 0.5, s.y - 0.3, 1.2, 0.9);
    ctx.fillStyle = '#8a6238';
    ctx.strokeStyle = '#3a2616';
    ctx.lineWidth = 0.08;
    ctx.fillRect(s.x - 0.6, s.y - 0.45, 1.2, 0.9);
    ctx.strokeRect(s.x - 0.6, s.y - 0.45, 1.2, 0.9);
    ctx.fillStyle = '#5b3a21';
    ctx.fillRect(s.x - 0.6, s.y - 0.1, 1.2, 0.14);
    ctx.fillStyle = '#d8a93a';
    ctx.fillRect(s.x - 0.1, s.y - 0.16, 0.2, 0.26);
  }
  if (!hasJob(s)) return;
  // Marks sit at a readable size whatever the zoom.
  const u = Math.max(0.5, 9 / zoom);
  const my = s.y - (land ? sh / 2 + 0.45 : 0) - u * 0.9;
  if (s.demolish) {
    ctx.strokeStyle = '#ff6e64';
    ctx.lineWidth = u * 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.x - u * 0.5, my - u * 0.5);
    ctx.lineTo(s.x + u * 0.5, my + u * 0.5);
    ctx.moveTo(s.x + u * 0.5, my - u * 0.5);
    ctx.lineTo(s.x - u * 0.5, my + u * 0.5);
    ctx.stroke();
    return;
  }
  // Progress bar: materials delivered so far.
  const w = u * 2.2;
  ctx.fillStyle = 'rgba(8, 24, 36, 0.75)';
  ctx.fillRect(s.x - w / 2 - u * 0.06, my - u * 0.06, w + u * 0.12, u * 0.37);
  ctx.fillStyle = s.upgrade ? '#8fe38a' : '#6ebeff';
  ctx.fillRect(s.x - w / 2, my, w * jobProgress(s), u * 0.25);
}

/** Each berth: a dashed outline on the water for a free slot, and bollards on the pier edge. */
function drawBerths(ctx: CanvasRenderingContext2D, harbor: Harbor, ships: Ship[]): void {
  harbor.berths.forEach((b, i) => {
    const len = b.maxLength;
    const wid = len * 0.3;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.heading);
    // Which side of the pier the water is on, in the berth's own frame.
    const side = Math.sign(-Math.sin(b.heading) * b.nx + Math.cos(b.heading) * b.ny);
    if (!berthTaken(ships, harbor, i)) {
      ctx.strokeStyle = 'rgba(235, 248, 252, 0.4)';
      ctx.lineWidth = 0.25;
      ctx.setLineDash([1.6, 1.6]);
      ctx.strokeRect(-len / 2, side > 0 ? 0.5 : -0.5 - wid, len, wid);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#2e1c0f';
    for (const x of [-len / 2 + 2, len / 2 - 2]) {
      ctx.beginPath();
      ctx.arc(x, side * 0.35, 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  });
}

function drawPier(ctx: CanvasRenderingContext2D, p: Pier): void {
  const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
  const hw = p.width / 2;
  ctx.save();
  ctx.translate(p.x0, p.y0);
  ctx.rotate(Math.atan2(p.y1 - p.y0, p.x1 - p.x0));
  // Shadow on the water, then posts, then the deck.
  ctx.fillStyle = 'rgba(0, 20, 35, 0.22)';
  ctx.fillRect(0.8, -hw + 1, len, p.width);
  ctx.fillStyle = '#4a3220';
  for (let x = 4; x <= len; x += 8) {
    ctx.beginPath();
    ctx.arc(x, -hw - 0.15, 0.45, 0, TAU);
    ctx.arc(x, hw + 0.15, 0.45, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#a8845a';
  ctx.fillRect(0, -hw, len, p.width);
  ctx.strokeStyle = 'rgba(70, 45, 20, 0.45)';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  for (let x = 0.8; x < len; x += 0.8) {
    ctx.moveTo(x, -hw);
    ctx.lineTo(x, hw);
  }
  ctx.stroke();
  ctx.strokeStyle = '#5b3a21';
  ctx.lineWidth = 0.25;
  ctx.strokeRect(0, -hw, len, p.width);
  ctx.restore();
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

function drawDecor(
  ctx: CanvasRenderingContext2D,
  isl: Island,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  for (const d of islandDecor(isl)) {
    if (d.x < x0 - 4 || d.x > x1 + 4 || d.y < y0 - 4 || d.y > y1 + 4) continue;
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

/** A land creature, seen from above, with a health bar once it has been hurt. */
function drawMonster(ctx: CanvasRenderingContext2D, m: Monster, t: number): void {
  const r = m.kind.radius;
  const boar = m.kind === BOAR;
  if (m.kind === GULL) return drawGull(ctx, m, t);
  const hurt = m.sinceHurt < 0.12;
  // Rearing back before it strikes: it swells and reddens so you can see it coming.
  const windup = m.state === 'windup' ? 1 - m.timer / m.kind.windup : 0;
  const moving = m.state === 'chase' || m.state === 'return';
  ctx.save();
  ctx.translate(m.x, m.y);

  ctx.fillStyle = 'rgba(0, 20, 20, 0.25)';
  ctx.beginPath();
  ctx.ellipse(0.15, 0.2, r * (boar ? 1.25 : 1.1), r, m.facing, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.rotate(m.facing);
  ctx.translate(windup * -0.25 + (m.state === 'recover' && m.timer > m.kind.cooldown - 0.12 ? 0.5 : 0), 0);
  ctx.scale(1 + windup * 0.18, 1 + windup * 0.18);
  ctx.lineCap = 'round';
  if (boar) {
    const body = hurt ? '#f2e6dc' : windup > 0 ? '#8a4a34' : '#6b4a36';
    // Legs trot.
    const trot = moving ? Math.sin(t * 16 + m.id) * 0.25 : 0;
    ctx.fillStyle = '#3a2a20';
    for (const [lx, ly, s] of [[0.6, 0.6, 1], [0.6, -0.6, -1], [-0.7, 0.6, -1], [-0.7, -0.6, 1]]) {
      ctx.beginPath();
      ctx.arc((lx + trot * s) * r, ly * r, r * 0.22, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(-r * 0.15, 0, r * 1.2, r * 0.78, 0, 0, TAU);
    ctx.fill();
    // Bristly ridge down the back.
    ctx.strokeStyle = '#3a2a20';
    ctx.lineWidth = r * 0.16;
    ctx.beginPath();
    ctx.moveTo(-r * 1.1, 0);
    ctx.lineTo(r * 0.5, 0);
    ctx.stroke();
    // Head, snout and tusks.
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(r * 1.0, 0, r * 0.6, r * 0.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#c99a8a';
    ctx.beginPath();
    ctx.arc(r * 1.5, 0, r * 0.2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#f0e8d0';
    ctx.lineWidth = r * 0.12;
    ctx.beginPath();
    ctx.moveTo(r * 1.25, r * 0.35);
    ctx.lineTo(r * 1.65, r * 0.5);
    ctx.moveTo(r * 1.25, -r * 0.35);
    ctx.lineTo(r * 1.65, -r * 0.5);
    ctx.stroke();
  } else {
    const shell = hurt ? '#fbe9e2' : windup > 0 ? '#e0452c' : '#c4543c';
    // Legs scuttle.
    const scuttle = moving ? Math.sin(t * 22 + m.id) * 0.12 : 0;
    ctx.strokeStyle = '#8f3a28';
    ctx.lineWidth = r * 0.13;
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      for (const side of [-1, 1]) {
        ctx.moveTo(i * r * 0.4, side * r * 0.6);
        ctx.lineTo((i * 0.55 + scuttle * side * (i || 1)) * r, side * r * 1.25);
      }
    }
    ctx.stroke();
    // Claws open wider as it winds up.
    for (const side of [-1, 1]) {
      const cx = r * (0.85 + windup * 0.25);
      const cy = side * r * (0.75 + windup * 0.2);
      ctx.strokeStyle = '#8f3a28';
      ctx.beginPath();
      ctx.moveTo(r * 0.5, side * r * 0.45);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      ctx.fillStyle = shell;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.32, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = shell;
    ctx.strokeStyle = '#8f3a28';
    ctx.lineWidth = r * 0.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.75, r * 0.95, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // Eyes on stalks.
    ctx.fillStyle = '#1c1210';
    ctx.beginPath();
    ctx.arc(r * 0.72, r * 0.25, r * 0.11, 0, TAU);
    ctx.arc(r * 0.72, -r * 0.25, r * 0.11, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  if (m.hp < m.kind.maxHp) {
    const w = 1.8;
    const y = -r - 1.0;
    ctx.fillStyle = 'rgba(8, 24, 36, 0.75)';
    ctx.fillRect(-w / 2 - 0.06, y - 0.06, w + 0.12, 0.32);
    ctx.fillStyle = '#ff7a6b';
    ctx.fillRect(-w / 2, y, (w * Math.max(0, m.hp)) / m.kind.maxHp, 0.2);
  }
  ctx.restore();
}

/** A seagull on the wing: its shadow falls well away from it, and it beats its wings as it goes. */
function drawGull(ctx: CanvasRenderingContext2D, m: Monster, t: number): void {
  const r = m.kind.radius;
  const hurt = m.sinceHurt < 0.12;
  const windup = m.state === 'windup' ? 1 - m.timer / m.kind.windup : 0;
  // It stoops as it strikes, so the shadow closes up under it.
  const height = 1.3 - windup * 0.9;
  // Wings beat faster in a hurry, and are held back in the stoop.
  const hurry = m.state === 'idle' ? 5 : 11;
  const beat = windup > 0 ? -0.6 : Math.sin(t * hurry + m.id);
  const span = r * (1.9 + 0.35 * beat);
  const sweep = r * (0.25 - 0.45 * beat);
  const wings = (scale: number) => {
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(r * 0.35, 0);
      ctx.quadraticCurveTo(r * 0.5 * scale, side * span * 0.55, -sweep, side * span);
      ctx.quadraticCurveTo(-r * 0.3, side * span * 0.45, -r * 0.45, 0);
    }
    ctx.fill();
  };
  ctx.save();
  ctx.translate(m.x, m.y);

  ctx.save();
  ctx.translate(height * 0.6, height);
  ctx.rotate(m.facing);
  ctx.fillStyle = 'rgba(0, 20, 20, 0.2)';
  wings(1);
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.9, r * 0.4, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.rotate(m.facing);
  ctx.translate(windup * 0.3, 0);
  // Grey wings tipped with black.
  ctx.fillStyle = hurt ? '#ffffff' : '#b9c0c9';
  wings(1);
  ctx.fillStyle = '#2a2d34';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(-sweep, side * span * 0.96, r * 0.16, 0, TAU);
    ctx.fill();
  }
  // White body and tail, a head, and a yellow beak that reddens before it pecks.
  ctx.fillStyle = hurt ? '#ffffff' : '#f4f6fa';
  ctx.beginPath();
  ctx.ellipse(-r * 0.1, 0, r * 0.95, r * 0.42, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(r * 0.8, 0, r * 0.34, 0, TAU);
  ctx.fill();
  ctx.fillStyle = windup > 0 ? '#e0452c' : '#e8b33a';
  ctx.beginPath();
  ctx.moveTo(r * 1.05, r * 0.14);
  ctx.lineTo(r * (1.5 + windup * 0.3), 0);
  ctx.lineTo(r * 1.05, -r * 0.14);
  ctx.fill();
  ctx.fillStyle = '#1c1210';
  ctx.beginPath();
  ctx.arc(r * 0.9, r * 0.17, r * 0.07, 0, TAU);
  ctx.arc(r * 0.9, -r * 0.17, r * 0.07, 0, TAU);
  ctx.fill();
  ctx.restore();

  if (m.hp < m.kind.maxHp) {
    const w = 1.8;
    const y = -r - 1.4;
    ctx.fillStyle = 'rgba(8, 24, 36, 0.75)';
    ctx.fillRect(-w / 2 - 0.06, y - 0.06, w + 0.12, 0.32);
    ctx.fillStyle = '#ff7a6b';
    ctx.fillRect(-w / 2, y, (w * Math.max(0, m.hp)) / m.kind.maxHp, 0.2);
  }
  ctx.restore();
}

/**
 * Two round fists that float beside the body with no arms. Unarmed, they take
 * turns jabbing straight out at the target. Armed, the right one holds the
 * weapon: a blade slashes across, a mace comes straight down in front, a pistol
 * is levelled and kicks. Drawn in the character's frame (x = forward).
 */
function drawHands(ctx: CanvasRenderingContext2D, c: Character, r: number, t: number, moving: boolean): void {
  const item = wieldedItem(c.pack);
  const weapon = item ? ITEMS[item].weapon! : FISTS;
  const armed = weapon.style !== 'fist';
  const blunt = weapon.style === 'blunt';
  const gun = weapon.style === 'gun';
  const drawWeapon = blunt ? drawMace : drawBlade;
  const fist = r * 0.36;
  // The blow is over a little before the next can start; a slow weapon does not make for a slow-motion one.
  const p = c.aboard ? 1 : Math.min(1, c.sinceSwing / Math.min(weapon.swingTime * 0.8, 0.5)); // 0..1 through the blow
  const active = p < 1;
  // Out fast, back slower: 0 at rest, 1 at full stretch.
  const ext = !active ? 0 : p < 0.3 ? 1 - (1 - p / 0.3) ** 3 : 1 - ((p - 0.3) / 0.7) ** 2;
  // Which hand is hitting: +1 is the right (drawn at +y), -1 the left.
  const hitting = armed ? 1 : c.swings % 2 === 1 ? 1 : -1;
  const sway = moving ? Math.sin(t * 14) * r * 0.3 : Math.sin(t * 2.5) * r * 0.04;

  const skin = '#e1b48c';
  const outline = '#8a5a3a';
  const drawFist = (x: number, y: number, scale = 1) => {
    ctx.fillStyle = 'rgba(0, 20, 20, 0.22)';
    ctx.beginPath();
    ctx.arc(x + 0.06, y + 0.08, fist * scale, 0, TAU);
    ctx.fill();
    ctx.fillStyle = skin;
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.arc(x, y, fist * scale, 0, TAU);
    ctx.fill();
    ctx.stroke();
  };

  if (weapon.style === 'bow') {
    // The left hand holds the bow out in front; the right draws the string, and is flung back as it looses.
    const ready = c.aboard || c.swingCooldown === 0;
    // How far the string is drawn: slack just after a shot, pulled back again as the next arrow is nocked.
    const drawn = ready ? 1 : Math.max(0, 1 - c.swingCooldown / (weapon.swingTime * 0.6));
    const bx = r * 1.45;
    drawBow(ctx, bx, 0, drawn);
    if (drawn > 0.3) {
      // The arrow on the string.
      ctx.strokeStyle = '#4a321c';
      ctx.lineWidth = 0.06;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx - BOW_DRAW * drawn, 0);
      ctx.lineTo(bx - BOW_DRAW * drawn + 1.0, 0);
      ctx.stroke();
    }
    drawFist(bx + 0.12, 0);
    drawFist(bx - BOW_DRAW * drawn - 0.05, r * 0.12);
    return;
  }

  if (gun && !c.aboard && c.swingCooldown > 0 && weapon.swingTime >= 2) {
    // Reloading: a ring round the body that closes as the pistol comes ready.
    const done = 1 - c.swingCooldown / weapon.swingTime;
    ctx.lineWidth = 0.09;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.1, -Math.PI / 2, -Math.PI / 2 + TAU * done);
    ctx.stroke();
  }

  for (const side of [-1, 1]) {
    // Guard position: up in front of the shoulders.
    const restX = r * 0.75 + sway * side;
    const restY = side * r * 1.05;
    if (gun && side === 1) {
      // Held out level in the right hand, pointing where they face. Firing kicks it back and up.
      const kick = active ? ext : 0;
      const gx = r * 1.0 - kick * r * 0.4;
      const gy = r * 0.3;
      const spec = GUNS[item!]!;
      // A long gun kicks back into the shoulder; a pistol flips up as well.
      const tilt = spec.twoHanded ? 0 : -0.5 * kick;
      drawGun(ctx, gx, gy, tilt, fist, item!);
      drawFist(gx, gy);
      continue;
    }
    if (gun && GUNS[item!]!.twoHanded) {
      // The left hand goes under the barrel.
      const kick = active ? ext : 0;
      drawFist(r * 1.0 - kick * r * 0.4 + fist + GUNS[item!]!.barrel * 0.45, r * 0.3);
      continue;
    }
    if (gun || !active || side !== hitting) {
      // The other hand draws back a little as its partner goes out.
      const back = active ? ext * r * 0.35 : 0;
      if (armed && side === 1) drawWeapon(ctx, restX, restY, 0.5, fist);
      drawFist(restX - back, restY);
      continue;
    }
    if (blunt) {
      // A smash: the hand drives out to the middle and the head lands at full reach.
      const hx = restX + (r * 1.1 - restX) * ext;
      const hy = restY * (1 - ext);
      if (p > 0.25 && p < 0.8) {
        // Where it lands: a ring thrown out from the head.
        const q = (p - 0.25) / 0.55;
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - q)})`;
        ctx.lineWidth = 0.14 * (1 - q) + 0.04;
        ctx.beginPath();
        ctx.arc(r * 1.1 + fist + MACE_LENGTH, 0, 0.3 + 0.7 * q, 0, TAU);
        ctx.stroke();
      }
      // Seen from above, a weapon raised overhead looks short; it lengthens as it comes down.
      drawMace(ctx, hx, hy, 0.5 * (1 - ext), fist, p < 0.3 ? 0.55 + 0.45 * (p / 0.3) : 1);
      drawFist(hx, hy, 1 + ext * 0.15);
      continue;
    }
    if (armed) {
      // A slash: the hand sweeps an arc across the front, blade pointing outward.
      const a = -1.15 + 2.3 * Math.min(1, p / 0.55);
      const hr = r * 1.15;
      const hx = Math.cos(a) * hr;
      const hy = Math.sin(a) * hr;
      if (p < 0.75) {
        // The trail of the blade tip: a thin crescent, not a wedge.
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.55 * (1 - p / 0.75)})`;
        ctx.lineWidth = 0.16;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 2.0, Math.max(-1.15, a - 1.1), a);
        ctx.stroke();
      }
      drawBlade(ctx, hx, hy, a, fist);
      drawFist(hx, hy);
      continue;
    }
    // A jab: straight out from the guard to the middle, at full reach.
    const tx = 1.5 - fist * 0.5;
    const ty = side * r * 0.15;
    const x = restX + (tx - restX) * ext;
    const y = restY + (ty - restY) * ext;
    if (p < 0.35) {
      // Speed streak behind the fist on the way out.
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 * (1 - p / 0.35)})`;
      ctx.lineWidth = fist * 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(restX + (x - restX) * 0.3, restY + (y - restY) * 0.3);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    // The fist swells slightly at full stretch for a bit of punch.
    drawFist(x, y, 1 + ext * 0.25);
  }
}

/** A cutlass held in a fist at (x, y), pointing along `angle`. */
function drawBlade(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#cdd4de';
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.moveTo(fist, 0);
  ctx.lineTo(fist + 1.15, 0);
  ctx.stroke();
  ctx.strokeStyle = '#d8a93a';
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(fist, -0.22);
  ctx.lineTo(fist, 0.22);
  ctx.stroke();
  ctx.restore();
}

/** How each gun is drawn: how far the barrel runs beyond the fist, how thick, and whether it takes both hands. */
const GUNS: Partial<Record<ItemId, { barrel: number; bore: number; twoHanded: boolean; flare?: boolean }>> = {
  pistol: { barrel: 0.7, bore: 0.11, twoHanded: false },
  musket: { barrel: 1.6, bore: 0.11, twoHanded: true },
  blunderbuss: { barrel: 1.0, bore: 0.16, twoHanded: true, flare: true },
};

/** A gun held in a fist at (x, y), pointing along `angle`. */
function drawGun(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number, item: ItemId): void {
  const g = GUNS[item]!;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  // The wood: a short grip on a pistol, a butt back to the shoulder and a stock under the barrel on a long gun.
  ctx.strokeStyle = `rgb(${ITEMS[item].color})`;
  if (item === 'blunderbuss') ctx.strokeStyle = '#6b4a2c'; // its colour is its brass, not its stock
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.moveTo(g.twoHanded ? -0.45 : 0, 0);
  ctx.lineTo(fist + (g.twoHanded ? g.barrel * 0.55 : 0.25), 0);
  ctx.stroke();
  ctx.strokeStyle = g.flare ? `rgb(${ITEMS[item].color})` : '#3c4048';
  ctx.lineWidth = g.bore;
  ctx.beginPath();
  ctx.moveTo(fist * 0.6, 0);
  ctx.lineTo(fist + g.barrel, 0);
  ctx.stroke();
  if (g.flare) {
    // The bell of the muzzle.
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(fist + g.barrel - 0.3, -g.bore / 2);
    ctx.lineTo(fist + g.barrel + 0.08, -g.bore * 1.4);
    ctx.lineTo(fist + g.barrel + 0.08, g.bore * 1.4);
    ctx.lineTo(fist + g.barrel - 0.3, g.bore / 2);
    ctx.fill();
  }
  ctx.restore();
}

/** How far back a full draw brings the string. */
const BOW_DRAW = 0.75;

/** A bow whose grip is at (x, y), bent away from the archer (who is toward -x). `drawn` is 0 slack to 1 full. */
function drawBow(ctx: CanvasRenderingContext2D, x: number, y: number, drawn: number): void {
  const half = 0.95; // from the grip to each tip, across
  const belly = 0.32 + 0.12 * drawn; // how far the tips sit behind the grip: further as it bends
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(70, 52, 34, 0.85)';
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  ctx.moveTo(-belly, -half);
  ctx.lineTo(-belly - (BOW_DRAW - belly) * drawn, 0);
  ctx.lineTo(-belly, half);
  ctx.stroke();
  ctx.strokeStyle = `rgb(${ITEMS.bow.color})`;
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(-belly, -half);
  ctx.quadraticCurveTo(belly * 0.9, 0, -belly, half);
  ctx.stroke();
  ctx.restore();
}

/** From the fist to the middle of a mace's head. */
const MACE_LENGTH = 0.8;

/** A mace held in a fist at (x, y), pointing along `angle`. `length` foreshortens it while it is raised. */
function drawMace(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, fist: number, length = 1): void {
  const head = fist + MACE_LENGTH * length;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#6b4a2c';
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(fist, 0);
  ctx.lineTo(head, 0);
  ctx.stroke();
  // Flanges round the head, then the head itself.
  ctx.strokeStyle = '#2a2d34';
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4 + TAU / 8;
    ctx.moveTo(head, 0);
    ctx.lineTo(head + Math.cos(a) * 0.3, Math.sin(a) * 0.3);
  }
  ctx.stroke();
  ctx.fillStyle = `rgb(${ITEMS.mace.color})`;
  ctx.lineWidth = 0.05;
  ctx.beginPath();
  ctx.arc(head, 0, 0.2, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** The player's body, seen from above: shoulders and a head, or just a head when swimming. */
function drawCharacter(ctx: CanvasRenderingContext2D, c: Character, t: number): void {
  // Drawn a little larger than the collision size so the figure reads clearly.
  const r = CHARACTER_RADIUS * 1.35;
  // On deck the world velocity includes the ship's, so judge walking by movement across the planks.
  const moving = c.aboard ? Math.hypot(c.lvx, c.lvy) > 0.3 : Math.hypot(c.vx, c.vy) > 0.3;
  ctx.save();
  ctx.translate(c.x, c.y);

  if (c.swimming) {
    // Ripples spreading from the swimmer.
    ctx.lineWidth = 0.08;
    for (let i = 0; i < 2; i++) {
      const p = (t * (moving ? 1.1 : 0.5) + i * 0.5) % 1;
      ctx.strokeStyle = `rgba(235, 248, 252, ${0.55 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(0, 0, r * (0.9 + 2.2 * p), 0, TAU);
      ctx.stroke();
    }
    ctx.rotate(c.facing);
    // Arms paddling just under the surface.
    const stroke = moving ? Math.sin(t * 7) * 0.5 : 0.15;
    ctx.strokeStyle = 'rgba(225, 180, 140, 0.55)';
    ctx.lineWidth = 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.6);
    ctx.lineTo(r * (0.5 + stroke), -r * 1.3);
    ctx.moveTo(0, r * 0.6);
    ctx.lineTo(r * (0.5 - stroke), r * 1.3);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(0, 20, 20, 0.25)';
    ctx.beginPath();
    ctx.arc(0.15, 0.2, r, 0, TAU);
    ctx.fill();
    ctx.rotate(c.facing);
    // Feet swing when walking.
    if (moving) {
      const step = Math.sin(t * 14) * r * 0.55;
      ctx.fillStyle = '#2b2118';
      ctx.beginPath();
      ctx.arc(step, -r * 0.4, r * 0.3, 0, TAU);
      ctx.arc(-step, r * 0.4, r * 0.3, 0, TAU);
      ctx.fill();
    }
    // Shoulders (coat).
    ctx.fillStyle = '#2f6fd6';
    ctx.strokeStyle = '#16335f';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.62, r, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  if (!c.swimming) drawHands(ctx, c, r, t, moving);
  // Head, with a hat brim pointing the way they face.
  ctx.fillStyle = '#e1b48c';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#3a2616';
  ctx.beginPath();
  ctx.arc(-r * 0.08, 0, r * 0.42, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** Faint fans showing where each loaded broadside will land. */
function drawFiringArcs(ctx: CanvasRenderingContext2D, ship: Ship): void {
  if (ship.sinking > 0) return;
  const fan = Math.tan(GUN_SPREAD) * GUN_RANGE;
  const bow = ship.cls.gunX[0];
  const stern = ship.cls.gunX[ship.cls.gunX.length - 1];
  const halfBeam = ship.cls.beam / 2;
  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.heading);
  for (let side = 0; side < 2; side++) {
    const b = ship.batteries[side];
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

/** Pistol balls and the like: a dark speck with a short streak behind it. */
function drawShots(ctx: CanvasRenderingContext2D, game: Game): void {
  ctx.lineCap = 'round';
  for (const s of game.shots) {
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

function drawBalls(ctx: CanvasRenderingContext2D, game: Game): void {
  ctx.lineCap = 'round';
  for (const b of game.balls) {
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
function drawWaves(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
): void {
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

function drawShip(
  ctx: CanvasRenderingContext2D,
  ship: Ship,
  t: number,
  pal: Palette,
): void {
  const L = ship.cls.length;
  const B = ship.cls.beam;
  const masts = ship.cls.masts;
  // A sinking ship settles and fades beneath the surface.
  const sunk = Math.min(1, ship.sinking / SINK_TIME);
  ctx.save();
  ctx.globalAlpha = 1 - sunk;

  // Shadow on the water.
  ctx.save();
  ctx.translate(ship.x + 1.6, ship.y + 2);
  ctx.rotate(ship.heading);
  hullPath(ctx, L, B);
  ctx.fillStyle = 'rgba(0, 20, 35, 0.25)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(ship.x, ship.y);
  ctx.rotate(ship.heading + sunk * 0.4);
  ctx.scale(1 - sunk * 0.2, 1 - sunk * 0.2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rudder.
  ctx.save();
  ctx.translate(-L / 2, 0);
  ctx.rotate(-ship.rudder * 0.6);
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
    if (ship.sail > 0.02) {
      // Seen from above a square sail is a crescent bellying forward of its yard.
      const half = m.yard * 0.94;
      const belly = ship.sail * 4 + Math.sin(t * 2.3 + i) * 0.15;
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
  const rel = Math.PI + ship.angVel * 0.9;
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
