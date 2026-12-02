import { availableAction } from '../sim/character.ts';
import type { Action } from '../sim/character.ts';
import type { Character } from '../sim/character.ts';
import type { Game } from '../sim/game.ts';
import { TAU } from '../sim/math.ts';
import { SAIL_NOTCHES, shipSpeed } from '../sim/ship.ts';
import type { Ship } from '../sim/ship.ts';
import type { Wind } from '../sim/wind.ts';
import type { Camera } from './scene.ts';

const KNOTS = 1.944;
const PANEL = 'rgba(8, 24, 36, 0.55)';
const TEXT = '#e8f3f8';
const DIM = 'rgba(232, 243, 248, 0.6)';
const WIND = '#7fe0ff';
const WARN = '#ffc857';
const BAD = '#ff7a6b';
const SHIP_BLUE = '#6aa5ff';
const ACTION_LABEL: Record<Action, string> = {
  'leave-helm': 'Leave the helm',
  'take-helm': 'Take the helm',
  overboard: 'Jump overboard',
  board: 'Climb aboard',
};
const FONT = 'system-ui, sans-serif';
const PANEL_H = 192;

function pointOfSail(offWind: number): string {
  const deg = (offWind * 180) / Math.PI;
  if (deg < 50) return 'Headwind';
  if (deg < 115) return 'Crosswind';
  return 'Tailwind';
}

export function drawHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  game: Game,
  wind: Wind,
  cam: Camera,
  /** 0..1 progress of the hold-to-jump-overboard gesture. */
  hold = 0,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ship = game.player;
  const c = game.character;
  for (const s of game.ships) {
    if (s !== ship && s.sinking === 0) drawEnemyMarker(ctx, w, h, cam, c, s);
  }
  drawCompass(ctx, w - 92, 92, 58, ship, wind);

  if (c.aboard) {
    drawPanel(ctx, 16, h - 16 - PANEL_H, ship);
  } else {
    // On foot the ship is easy to lose sight of: point back to it.
    const range = Math.hypot(ship.x - c.x, ship.y - c.y);
    const sx = (ship.x - cam.x) * cam.zoom + w / 2;
    const sy = (ship.y - cam.y) * cam.zoom + h / 2;
    if (!onScreen(sx, sy, w, h)) edgePointer(ctx, w, h, sx, sy, SHIP_BLUE, `Your ship ${range.toFixed(0)} m`);
    drawFootPanel(ctx, 16, h - 16 - 92, c, range);
  }
  // Say what F will do, except at the helm where the help bar already covers it.
  const action = availableAction(c, ship);
  // While F is being held, show the jump filling up instead.
  if (hold > 0.15 && c.aboard) drawPrompt(ctx, w / 2, h - 72, 'F', ACTION_LABEL.overboard, hold);
  else if (action && action !== 'leave-helm') drawPrompt(ctx, w / 2, h - 72, 'F', ACTION_LABEL[action]);

  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(16, 16, 96, 30, 8);
  ctx.fill();
  ctx.fillStyle = TEXT;
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Sunk: ${game.kills}`, 30, 32);
}

function onScreen(sx: number, sy: number, w: number, h: number): boolean {
  return sx > 0 && sx < w && sy > 0 && sy < h;
}

/** An arrow on the screen edge pointing at something off screen, with a label. */
function edgePointer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sx: number,
  sy: number,
  color: string,
  label: string,
): void {
  const m = 34;
  const dx = sx - w / 2;
  const dy = sy - h / 2;
  // Extra room top and bottom so arrows clear the help bar.
  const k = Math.min((w / 2 - m) / Math.abs(dx || 1e-6), (h / 2 - 2 * m) / Math.abs(dy || 1e-6));
  const ex = w / 2 + dx * k;
  const ey = h / 2 + dy * k;
  const len = Math.hypot(dx, dy) || 1;
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(Math.atan2(dy, dx));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-6, 8);
  ctx.lineTo(-2, 0);
  ctx.lineTo(-6, -8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = TEXT;
  ctx.font = `600 11px ${FONT}`;
  ctx.textBaseline = 'middle';
  // Keep the label inside the screen whichever edge the arrow is on.
  const lx = ex - (dx / len) * 22;
  const ly = ey - (dy / len) * 22;
  ctx.textAlign = lx < w * 0.25 ? 'left' : lx > w * 0.75 ? 'right' : 'center';
  ctx.fillText(label, lx, ly);
}

/** Health bar over an enemy on screen, or an edge arrow with range if it's off screen. */
function drawEnemyMarker(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cam: Camera,
  from: { x: number; y: number },
  s: Ship,
): void {
  const sx = (s.x - cam.x) * cam.zoom + w / 2;
  const sy = (s.y - cam.y) * cam.zoom + h / 2;
  if (!onScreen(sx, sy, w, h)) {
    edgePointer(ctx, w, h, sx, sy, BAD, `${Math.hypot(s.x - from.x, s.y - from.y).toFixed(0)} m`);
    return;
  }
  const bw = 30 + s.maxHp * 0.24;
  const by = sy - s.cls.length * 0.57 * cam.zoom - 12;
  ctx.fillStyle = TEXT;
  ctx.font = `600 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s.cls.name, sx, by - 6);
  ctx.fillStyle = 'rgba(8, 24, 36, 0.7)';
  ctx.fillRect(sx - bw / 2 - 1, by - 1, bw + 2, 7);
  ctx.fillStyle = BAD;
  ctx.fillRect(sx - bw / 2, by, (bw * s.hp) / s.maxHp, 5);
}

function drawFootPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: Character,
  shipRange: number,
): void {
  const W = 190;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, W, 92, 10);
  ctx.fill();
  const px = x + 14;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('OFF SHIP', px, y + 22);
  ctx.fillStyle = c.swimming ? WIND : TEXT;
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText(c.swimming ? 'Swimming' : 'On foot', px, y + 48);
  ctx.fillStyle = DIM;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(`${Math.hypot(c.vx, c.vy).toFixed(1)} m/s`, px, y + 74);
  ctx.textAlign = 'right';
  ctx.fillText(`Ship ${shipRange.toFixed(0)} m`, x + W - 14, y + 74);
}

/** A key-cap hint for something the player can do right now. */
function drawPrompt(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  key: string,
  text: string,
  progress = 0,
): void {
  ctx.font = `600 14px ${FONT}`;
  const tw = ctx.measureText(text).width;
  const W = tw + 62;
  ctx.fillStyle = 'rgba(8, 24, 36, 0.8)';
  ctx.beginPath();
  ctx.roundRect(cx - W / 2, cy - 18, W, 36, 10);
  ctx.fill();
  if (progress > 0) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = 'rgba(127, 224, 255, 0.35)';
    ctx.fillRect(cx - W / 2, cy - 18, W * Math.min(1, progress), 36);
    ctx.restore();
  }
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  ctx.roundRect(cx - W / 2 + 10, cy - 11, 24, 22, 5);
  ctx.fill();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0c2433';
  ctx.fillText(key, cx - W / 2 + 22, cy + 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.fillText(text, cx - W / 2 + 44, cy + 1);
}

function drawCompass(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  ship: Ship,
  wind: Wind,
): void {
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 18, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = DIM;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const inner = r - (i % 4 === 0 ? 8 : 4);
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  ctx.stroke();

  ctx.fillStyle = TEXT;
  ctx.font = `600 11px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - r + 16);

  // Ship heading needle.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ship.heading);
  ctx.fillStyle = TEXT;
  ctx.beginPath();
  ctx.moveTo(r - 22, 0);
  ctx.lineTo(-10, 7);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-10, -7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Wind arrow: sits on the rim where the wind comes FROM, pointing the way it blows.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(wind.dir);
  ctx.fillStyle = WIND;
  ctx.beginPath();
  ctx.moveTo(-r + 12, 0);
  ctx.lineTo(-r - 8, 8);
  ctx.lineTo(-r - 3, 0);
  ctx.lineTo(-r - 8, -8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = WIND;
  ctx.font = `600 12px ${FONT}`;
  ctx.fillText(`Wind ${(wind.speed * KNOTS).toFixed(0)} kn`, cx, cy + r + 34);
}

function drawPanel(ctx: CanvasRenderingContext2D, x: number, y: number, ship: Ship): void {
  const W = 190;
  const H = PANEL_H;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, W, H, 10);
  ctx.fill();

  const px = x + 14;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('SPEED', px, y + 22);
  ctx.fillStyle = TEXT;
  ctx.font = `600 26px ${FONT}`;
  const kn = (shipSpeed(ship) * KNOTS).toFixed(1);
  ctx.fillText(kn, px, y + 50);
  const knW = ctx.measureText(kn).width;
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = DIM;
  ctx.fillText('kn', px + knW + 5, y + 50);

  const bearing = (((ship.heading * 180) / Math.PI + 90) % 360 + 360) % 360;
  ctx.textAlign = 'right';
  ctx.fillStyle = TEXT;
  ctx.font = `600 15px ${FONT}`;
  ctx.fillText(`${bearing.toFixed(0).padStart(3, '0')}°`, x + W - 14, y + 50);
  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('HEADING', x + W - 14, y + 22);
  ctx.textAlign = 'left';

  // Sails: outlined notch = ordered, fill = actually set.
  ctx.fillText('SAILS', px, y + 74);
  const segW = (W - 28 - (SAIL_NOTCHES - 1) * 4) / SAIL_NOTCHES;
  for (let i = 0; i < SAIL_NOTCHES; i++) {
    const sx = px + i * (segW + 4);
    const fill = Math.max(0, Math.min(1, ship.sail * SAIL_NOTCHES - i));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(sx, y + 80, segW, 8);
    ctx.fillStyle = '#f4ecd8';
    ctx.fillRect(sx, y + 80, segW * fill, 8);
    if (i < ship.sailNotch) {
      ctx.strokeStyle = 'rgba(244, 236, 216, 0.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx + 0.5, y + 80.5, segW - 1, 7);
    }
  }

  // Rudder.
  ctx.fillStyle = DIM;
  ctx.fillText('RUDDER', px, y + 108);
  const rw = W - 28;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(px, y + 114, rw, 4);
  ctx.fillStyle = TEXT;
  ctx.fillRect(px + rw / 2 - 0.5, y + 112, 1, 8);
  ctx.beginPath();
  ctx.arc(px + rw / 2 + (ship.rudder * rw) / 2, y + 116, 4, 0, TAU);
  ctx.fill();

  // Guns: one reload bar per broadside.
  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('GUNS', px, y + 138);
  const gw = (rw - 8) / 2;
  for (let side = 0; side < 2; side++) {
    const b = ship.batteries[side];
    const gx = px + side * (gw + 8);
    const ready = b.reload === 0 && b.next < 0;
    const loaded = b.next >= 0 ? 0 : 1 - b.reload / ship.cls.reload;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(gx, y + 144, gw, 8);
    ctx.fillStyle = ready ? '#8fe38a' : WARN;
    ctx.fillRect(gx, y + 144, gw * loaded, 8);
    ctx.fillStyle = ready ? TEXT : DIM;
    ctx.fillText(side === 0 ? 'Q  port' : 'E  starboard', gx, y + 164);
  }

  // Status line.
  let status = pointOfSail(ship.offWind);
  let color = TEXT;
  if (ship.sailNotch === 0 && ship.sail < 0.02) {
    status = 'Sails furled';
    color = DIM;
  }
  if (ship.aground) {
    status = 'Aground!';
    color = BAD;
  }
  ctx.fillStyle = color;
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(status, px, y + 183);
}
