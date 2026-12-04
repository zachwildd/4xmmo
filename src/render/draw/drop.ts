import type { With } from '../../sim/entities.ts';
import { def as kindDef } from '../../sim/kinds.ts';
import { ITEMS } from '../../sim/items.ts';
import { TAU } from '../../sim/math.ts';
import type { Frame } from '../frame.ts';
import { drawBow, drawGun, GUNS } from './weapons.ts';

/** Floating loot: a crate banded in the cargo's colour, or the object itself on a bit of wreckage. */
export function drawDrop(f: Frame, e: With<'pos' | 'stack'>, afloat: boolean): void {
  const { ctx, t, zoom } = f;
  const d = { id: e.id, ...e.pos, ...e.stack };
  const def = ITEMS[d.item];
  const fade = Math.min(1, (kindDef(e, 'stack').life - d.age) / 10, d.age / 0.4);
  const bob = Math.sin(t * 2 + d.id) * 0.12;
  // Crates grow a little with what's in them, and never get too small to spot from the helm.
  const size = Math.max(def.bulk ? 1.5 + 0.12 * d.qty : 1.3, 7 / zoom);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(d.x, d.y);

  // At sea, two faint ripples spread a little way from its edge, so it sits in the water.
  if (afloat) {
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
    if (afloat) {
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
