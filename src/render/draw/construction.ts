import { berthTaken } from '../../sim/components/mooring.ts';
import { TAU } from '../../sim/math.ts';
import { hasJob, jobProgress } from '../../sim/components/building.ts';
import type { BuildingEntity } from '../../sim/components/building.ts';
import { harborAt } from '../../sim/components/pier.ts';
import { kindDef } from '../../sim/kinds.ts';
import type { KindId } from '../../sim/kinds.ts';
import type { World } from '../../sim/game.ts';
import type { Harbor, Pier } from '../../sim/islands.ts';
import type { Frame } from '../frame.ts';

// What is built or planned: piers and their berths, chests and storehouses, and the ghosts of things to come.

/** Ghost colours as "r, g, b": a plan waiting to be built, and a placement that would or would not be allowed. */
const GHOST = { plan: '110, 190, 255', ok: '130, 235, 140', bad: '255, 100, 90' };

/** A plan of a building: translucent, and coloured by what it is telling you. */
export function drawGhost(f: Frame, kind: KindId, at: { x: number; y: number; rot: number }, tone: keyof typeof GHOST = 'plan'): void {
  const { ctx } = f;
  const rgb = GHOST[tone];
  ctx.fillStyle = `rgba(${rgb}, 0.35)`;
  ctx.strokeStyle = `rgba(${rgb}, 0.9)`;
  if (kindDef(kind).building!.site === 'land') {
    const [w, h] = kindDef(kind).footprint?.size ?? [1.2, 0.9];
    ctx.lineWidth = Math.max(0.08, w * 0.03);
    ctx.fillRect(at.x - w / 2, at.y - h / 2, w, h);
    ctx.strokeRect(at.x - w / 2, at.y - h / 2, w, h);
    return;
  }
  const h = harborAt(kind, at.x, at.y, at.rot);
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

/** A planned harbour, or the bigger harbour an upgrade will make. These lie under the real piers. */
export function drawHarborPlan(f: Frame, e: BuildingEntity): void {
  const { built, upgrade } = e.building;
  if (kindDef(e.kind).building!.site === 'shore' && (!built || upgrade)) drawGhost(f, upgrade ?? e.kind, { ...e.pos, rot: e.heading });
}

/** A chest (built or planned), and the marks and progress of any job on a building. */
export function drawBuilding(f: Frame, e: BuildingEntity): void {
  const { ctx, zoom } = f;
  /** The building laid out flat, as the painting below reads it. */
  const s = { kind: e.kind, x: e.pos.x, y: e.pos.y, rot: e.heading, ...e.building };
  const land = kindDef(s.kind).building!.site === 'land';
  const [sw, sh] = kindDef(s.kind).footprint?.size ?? [1.2, 0.9];
  if (land && !s.built) drawGhost(f, s.kind, s);
  else if (land && kindDef(s.kind).supply) {
    // A storehouse: a long shed with a pitched roof and a wide door, bigger tiers gaining roof bands.
    if (s.upgrade) drawGhost(f, s.upgrade, { x: s.x, y: s.y, rot: 0 });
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
  if (!hasJob(e)) return;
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
  ctx.fillRect(s.x - w / 2, my, w * jobProgress(e), u * 0.25);
}

/** Each berth: a dashed outline on the water for a free slot, and bollards on the pier edge. */
export function drawBerths(f: Frame, harbor: Harbor, world: World): void {
  const { ctx } = f;
  harbor.berths.forEach((b, i) => {
    const len = b.maxLength;
    const wid = len * 0.3;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.heading);
    // Which side of the pier the water is on, in the berth's own frame.
    const side = Math.sign(-Math.sin(b.heading) * b.nx + Math.cos(b.heading) * b.ny);
    if (!berthTaken(world, harbor, i)) {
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

/** A plank walkway on posts. */
export function drawPier(f: Frame, p: Pier): void {
  const { ctx } = f;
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
