import type { BuildView } from '../../build.ts';
import type { Player, World } from '../../sim/game.ts';
import type { Ship } from '../../sim/components/hull.ts';
import { TAU } from '../../sim/math.ts';
import { orderPoint } from '../../sim/components/orders.ts';
import type { Order } from '../../sim/components/orders.ts';
import { buildings } from '../../sim/components/building.ts';
import { SUPPLY_RANGE, supplier } from '../../sim/components/supply.ts';
import { def, kindDef } from '../../sim/kinds.ts';
import type { ThrowView } from '../../view.ts';
import type { Frame } from '../frame.ts';
import { drawGhost } from './construction.ts';
import { isAboard } from '../../sim/components/place.ts';

// Marks laid over the world that are not things in it: what the hammer is
// pointing at, what is selected, who is who.

/** The hammer's piece where it would go: green if it may, red if not. */
export function drawBuildCursor(f: Frame, build: BuildView): void {
  drawGhost(f, build.piece, build.placement, build.ok ? 'ok' : 'bad');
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

const ORDER_LINE = 'rgba(110, 190, 255, 0.75)';
/** The ring that marks each kind of order: its colour, and how wide it is in metres. */
const ORDER_RING: Record<Order['do'], { colour: string; r: number }> = {
  move: { colour: ORDER_LINE, r: 3 },
  attack: { colour: 'rgba(255, 110, 90, 0.85)', r: 18 },
  gather: { colour: 'rgba(250, 215, 110, 0.85)', r: 4 },
};

/** What each of the player's ships has been told to do: a dashed line from her through each order in turn, with a ring at each: blue at a point to sail to, red round a ship to sink, yellow round goods to gather. */
export function drawOrders(f: Frame, world: World, fleet: Ship[]): void {
  const { ctx, zoom } = f;
  for (const ship of fleet) {
    if (!ship.orders?.length) continue;
    const marks = ship.orders.flatMap((order) => {
      const at = orderPoint(world, ship, order);
      return at ? [{ at, ring: ORDER_RING[order.do] }] : [];
    });
    ctx.strokeStyle = ORDER_LINE;
    ctx.lineWidth = 1.5 / zoom;
    ctx.setLineDash([8 / zoom, 6 / zoom]);
    ctx.beginPath();
    ctx.moveTo(ship.pos.x, ship.pos.y);
    for (const { at } of marks) ctx.lineTo(at.x, at.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2 / zoom;
    for (const { at, ring } of marks) {
      ctx.strokeStyle = ring.colour;
      ctx.beginPath();
      ctx.arc(at.x, at.y, Math.max(ring.r, 6 / zoom), 0, TAU);
      ctx.stroke();
    }
  }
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
export function drawSupplyRanges(f: Frame, world: World, ship: Ship, build: BuildView): void {
  const { ctx, zoom } = f;
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash([8 / zoom, 6 / zoom]);
  ctx.strokeStyle = 'rgba(110, 190, 255, 0.55)';
  if (supplier(world, ship.pos)) {
    ctx.beginPath();
    ctx.arc(ship.pos.x, ship.pos.y, SUPPLY_RANGE, 0, TAU);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(216, 169, 58, 0.6)';
  const reach: { x: number; y: number; r: number }[] = [...buildings(world)].filter((s) => kindDef(s.kind).supply).map((s) => ({ x: s.pos.x, y: s.pos.y, r: kindDef(s.kind).supply!.range }));
  const range = kindDef(build.piece).supply?.range;
  if (range) reach.push({ x: build.placement.x, y: build.placement.y, r: range });
  for (const c of reach) {
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, TAU);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** The other players' names: everyone's but `me`. */
export function drawNames(f: Frame, world: World, me: Player): void {
  const { ctx, zoom } = f;
  ctx.font = `600 ${12 / zoom}px -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const p of world.players) {
    if (p === me) continue;
    // The name rides over the ship while they are aboard her, over their head otherwise.
    const at = isAboard(p.person) ? { x: p.ship.pos.x, y: p.ship.pos.y - def(p.ship, 'hull').length / 2 - 4 } : { x: p.person.pos.x, y: p.person.pos.y - 1.4 };
    ctx.lineWidth = 3 / zoom;
    ctx.strokeStyle = 'rgba(8, 24, 36, 0.7)';
    ctx.strokeText(p.name, at.x, at.y);
    ctx.fillStyle = '#d8f5df';
    ctx.fillText(p.name, at.x, at.y);
  }
}
