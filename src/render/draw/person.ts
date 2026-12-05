import { PERSON_RADIUS } from '../../sim/components/place.ts';
import type { Person } from '../../sim/components/place.ts';
import { ITEMS, wieldedItem } from '../../sim/items.ts';
import { WEAPONS } from '../../sim/kinds/weapons.ts';
import { TAU } from '../../sim/math.ts';
import type { Frame } from '../frame.ts';
import { BOW_DRAW, drawBlade, drawBow, drawGun, drawMace, GUNS, MACE_LENGTH } from './weapons.ts';
import { isAboard, isSwimming } from '../../sim/components/place.ts';

/** The player's body, seen from above: shoulders and a head, or just a head when swimming. */
export function drawPerson(f: Frame, c: Person): void {
  const { ctx, t } = f;
  // Drawn a little larger than the collision size so the figure reads clearly.
  const r = PERSON_RADIUS * 1.35;
  // On deck the world velocity includes the ship's, so judge walking by movement across the planks.
  const moving = c.place.at === 'deck' ? Math.hypot(c.place.vx, c.place.vy) > 0.3 : c.place.at === 'helm' ? false : Math.hypot(c.motion.vx, c.motion.vy) > 0.3;
  ctx.save();
  ctx.translate(c.pos.x, c.pos.y);

  if (isSwimming(c)) {
    // Ripples spreading from the swimmer.
    ctx.lineWidth = 0.08;
    for (let i = 0; i < 2; i++) {
      const p = (t * (moving ? 1.1 : 0.5) + i * 0.5) % 1;
      ctx.strokeStyle = `rgba(235, 248, 252, ${0.55 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(0, 0, r * (0.9 + 2.2 * p), 0, TAU);
      ctx.stroke();
    }
    ctx.rotate(c.heading);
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
    ctx.rotate(c.heading);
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
  if (!isSwimming(c)) drawHands(ctx, c, r, t, moving);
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

/**
 * Two round fists that float beside the body with no arms. Unarmed, they take
 * turns jabbing straight out at the target. Armed, the right one holds the
 * weapon: a blade slashes across, a mace comes straight down in front, a pistol
 * is levelled and kicks. Drawn in the character's frame (x = forward).
 */
function drawHands(ctx: CanvasRenderingContext2D, c: Person, r: number, t: number, moving: boolean): void {
  const item = wieldedItem(c.storage);
  const weapon = item ? ITEMS[item].weapon! : WEAPONS.fists;
  const armed = weapon.style !== 'fist';
  const blunt = weapon.style === 'blunt';
  const gun = weapon.style === 'gun';
  const drawWeapon = blunt ? drawMace : drawBlade;
  const fist = r * 0.36;
  // The blow is over a little before the next can start; a slow weapon does not make for a slow-motion one.
  const p = isAboard(c) ? 1 : Math.min(1, c.fighter.sinceSwing / Math.min(weapon.swingTime * 0.8, 0.5)); // 0..1 through the blow
  const active = p < 1;
  // Out fast, back slower: 0 at rest, 1 at full stretch.
  const ext = !active ? 0 : p < 0.3 ? 1 - (1 - p / 0.3) ** 3 : 1 - ((p - 0.3) / 0.7) ** 2;
  // Which hand is hitting: +1 is the right (drawn at +y), -1 the left.
  const hitting = armed ? 1 : c.fighter.swings % 2 === 1 ? 1 : -1;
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
    const ready = isAboard(c) || c.fighter.swingCooldown === 0;
    // How far the string is drawn: slack just after a shot, pulled back again as the next arrow is nocked.
    const drawn = ready ? 1 : Math.max(0, 1 - c.fighter.swingCooldown / (weapon.swingTime * 0.6));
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

  if (gun && !isAboard(c) && c.fighter.swingCooldown > 0 && weapon.swingTime >= 2) {
    // Reloading: a ring round the body that closes as the pistol comes ready.
    const done = 1 - c.fighter.swingCooldown / weapon.swingTime;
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
