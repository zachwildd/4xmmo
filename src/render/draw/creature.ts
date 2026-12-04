import { TAU } from '../../sim/math.ts';
import type { CreatureEntity } from '../../sim/components/creature.ts';
import { def } from '../../sim/kinds.ts';
import type { Frame } from '../frame.ts';

/** A creature laid out flat for the painters: where it is, how it is, and its kind's numbers. */
function flat(e: CreatureEntity) {
  const kind = { ...def(e, 'body'), ...def(e, 'creature'), maxHp: def(e, 'health').max };
  return { id: e.id, x: e.pos.x, y: e.pos.y, facing: e.heading, ...e.health, ...e.creature, kind };
}

/** A land creature, seen from above, with a health bar once it has been hurt. */
export function drawCreature(f: Frame, e: CreatureEntity): void {
  const { ctx, t } = f;
  const m = flat(e);
  const r = m.kind.radius;
  const boar = e.kind === 'boar';
  if (e.kind === 'gull') return drawGull(f, m);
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
function drawGull(f: Frame, m: ReturnType<typeof flat>): void {
  const { ctx, t } = f;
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
