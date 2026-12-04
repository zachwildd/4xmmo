import type { BuildView } from '../../build.ts';
import type { Game } from '../../sim/game.ts';
import { TAU } from '../../sim/math.ts';
import { STRUCTURES, SUPPLY_RANGE, supplier } from '../../sim/structures.ts';
import type { StructureKind } from '../../sim/structures.ts';
import type { ThrowView } from '../../view.ts';
import type { Frame } from '../frame.ts';
import { drawGhost } from './construction.ts';

// Marks laid over the world that are not things in it: what build mode is
// pointing at, what is selected, who is who.

/** Build mode's cursor: the structure in hand where it would go, or a ring round what a tool would act on. */
export function drawBuildCursor(f: Frame, build: BuildView): void {
  const { ctx, zoom } = f;
  if (build.placement && build.tool && build.tool !== 'upgrade' && build.tool !== 'demolish') {
    drawGhost(f, build.tool, build.placement, build.placement.ok ? 'ok' : 'bad');
  } else if (build.target) {
    const s = build.target;
    ctx.strokeStyle = build.ok ? (build.tool === 'demolish' ? 'rgba(255, 110, 100, 0.9)' : 'rgba(140, 235, 140, 0.9)') : 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2 / zoom;
    ctx.beginPath();
    ctx.arc(s.x, s.y, STRUCTURES[s.kind].site === 'land' ? (STRUCTURES[s.kind].radius ?? 1) + 0.7 : 6, 0, TAU);
    ctx.stroke();
  }
}

/** A dashed ring round whatever has its detail view open. */
export function drawSelection(f: Frame, at: { x: number; y: number; r: number }): void {
  const { ctx, zoom } = f;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 2 / zoom;
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  ctx.beginPath();
  ctx.arc(at.x, at.y, at.r, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** With a grenade in hand: a faint ring at the end of a throw, and a ring where this one would land as wide as its blast. */
export function drawThrow(f: Frame, view: ThrowView): void {
  const { ctx, zoom } = f;
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([8 / zoom, 6 / zoom]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.arc(view.x, view.y, view.range, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255, 150, 60, 0.18)';
  ctx.strokeStyle = 'rgba(255, 170, 80, 0.9)';
  ctx.lineWidth = 2 / zoom;
  ctx.beginPath();
  ctx.arc(view.at.x, view.at.y, view.blast, 0, TAU);
  ctx.fill();
  ctx.stroke();
}

/** Where building sites are supplied from: around the stopped ship, and around every storehouse. */
export function drawSupplyRanges(f: Frame, game: Game, build: BuildView): void {
  const { ctx, zoom } = f;
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([8 / zoom, 6 / zoom]);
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

/** The other players' names. */
export function drawNames(f: Frame, game: Game): void {
  const { ctx, zoom } = f;
  ctx.font = `600 ${12 / zoom}px -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const p of game.players) {
    if (p === game.local) continue;
    // The name rides over the ship while they are aboard her, over their head otherwise.
    const at = p.character.aboard ? { x: p.ship.x, y: p.ship.y - p.ship.cls.length / 2 - 4 } : { x: p.character.x, y: p.character.y - 1.4 };
    ctx.lineWidth = 3 / zoom;
    ctx.strokeStyle = 'rgba(8, 24, 36, 0.7)';
    ctx.strokeText(p.name, at.x, at.y);
    ctx.fillStyle = '#d8f5df';
    ctx.fillText(p.name, at.x, at.y);
  }
}
