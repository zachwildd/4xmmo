import { availableAction } from '../sim/character.ts';
import type { Action } from '../sim/character.ts';
import type { Character } from '../sim/character.ts';
import type { Game, GameEvent } from '../sim/game.ts';
import { ITEMS, storageStacks, storageUsed, transfer } from '../sim/items.ts';
import type { Storage } from '../sim/items.ts';
import { TAU } from '../sim/math.ts';
import type { BuildView, DetailView, Tool } from '../build.ts';
import { BUILDABLE, costEntries, hasJob, sources, STRUCTURES, SUPPLY_RANGE } from '../sim/structures.ts';
import { cancelJob, counterpart, demolishBlock, harborOf, jobCost, jobProgress, markDemolish, markUpgrade, nearContainer, supplier } from '../sim/structures.ts';
import type { Cost, Structure } from '../sim/structures.ts';
import { holdAction, holdInteract } from '../sim/game.ts';
import { isDrop, isShip, isStructureSel } from '../build.ts';
import { dockCheck, freeBerths } from '../sim/harbor.ts';
import type { DockRefusal } from '../sim/harbor.ts';
import { getHarbor, HARBOR_TIERS, HOME, pierClosest } from '../sim/world.ts';
import { SAIL_NOTCHES, shipSpeed } from '../sim/ship.ts';
import type { Ship } from '../sim/ship.ts';
import type { Camera } from './scene.ts';

const KNOTS = 1.944;
const PANEL = 'rgba(8, 24, 36, 0.55)';
const TEXT = '#e8f3f8';
const DIM = 'rgba(232, 243, 248, 0.6)';
const ACCENT = '#7fe0ff';
const WARN = '#ffc857';
const BAD = '#ff7a6b';
const SHIP_BLUE = '#6aa5ff';
const ACTION_LABEL: Record<Action, string> = {
  'leave-helm': 'Leave the helm',
  'take-helm': 'Take the helm',
  overboard: 'Jump overboard',
  board: 'Climb aboard',
};
const REFUSAL: Record<DockRefusal, (cls: string) => string> = {
  full: () => 'Harbour full: every berth is taken',
  'too-big': (cls) => `No free berth is long enough for a ${cls}`,
};
const FONT = 'system-ui, sans-serif';
const PANEL_H = 192;
const FOOT_PANEL_H = 126;

export function drawHud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  dpr: number,
  game: Game,
  cam: Camera,
  /** 0..1 progress of the hold-to-jump-overboard gesture. */
  hold = 0,
  build: BuildView | null = null,
  /** 0..1 progress of the hold-B-to-enter-build-mode gesture. */
  entering = 0,
  /** The chest or storehouse the player has open. */
  container: Structure | null = null,
  /** The structure the player clicked on, for the detail view. */
  detail: DetailView | null = null,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ship = game.player;
  const c = game.character;
  for (const s of game.ships) {
    if (s !== ship && s.sinking === 0) drawEnemyMarker(ctx, w, h, cam, c, s);
  }
  drawCompass(ctx, w - 92, 92, 58, ship);

  if (c.aboard) {
    drawPanel(ctx, 16, h - 16 - PANEL_H, ship);
  } else {
    // On foot the ship is easy to lose sight of: point back to it.
    const range = Math.hypot(ship.x - c.x, ship.y - c.y);
    const sx = (ship.x - cam.x) * cam.zoom + w / 2;
    const sy = (ship.y - cam.y) * cam.zoom + h / 2;
    if (!onScreen(sx, sy, w, h)) edgePointer(ctx, w, h, sx, sy, SHIP_BLUE, `Your ship ${range.toFixed(0)} m`);
    drawFootPanel(ctx, 16, h - 16 - FOOT_PANEL_H, c, range);
    // Red at the screen edges for a moment after taking a hit.
    if (c.sinceHurt < 0.35) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, 'rgba(200, 30, 30, 0)');
      g.addColorStop(1, `rgba(200, 30, 30, ${0.45 * (1 - c.sinceHurt / 0.35)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }
  // Say what F will do, except at the helm where the help bar already covers it.
  const action = availableAction(c, ship);
  // While F is being held, show the jump filling up instead.
  // Holding F does something different by a harbour: say what, or why it can't.
  const holdDoes = holdAction(game);
  const check = c.atHelm ? dockCheck(game.ships, ship) : null;
  let holdLabel = ACTION_LABEL.overboard;
  if (holdDoes === 'cast-off') holdLabel = `Cast off from ${getHarbor(ship.mooring!.harbor)?.name ?? 'harbour'}`;
  else if (holdDoes === 'dock') holdLabel = `Dock at ${check!.harbor.name}`;
  if (check) drawHarborNote(ctx, w / 2, h - 106, check.harbor.name, freeBerths(game.ships, check.harbor), check.harbor.berths.length, check.refusal ? REFUSAL[check.refusal](ship.cls.name) : null);
  if (holdDoes === 'refused') {
    // Nothing to hold for: the note above explains.
  } else if (hold > 0.15 && c.aboard) drawPrompt(ctx, w / 2, h - 72, 'F', holdLabel, hold);
  else if (holdDoes === 'dock' || holdDoes === 'cast-off') drawPrompt(ctx, w / 2, h - 72, 'F', `Hold to ${holdLabel[0].toLowerCase()}${holdLabel.slice(1)}`);
  else if (action && action !== 'leave-helm') drawPrompt(ctx, w / 2, h - 72, 'F', ACTION_LABEL[action]);

  const box = !c.aboard && !build ? nearContainer(game) : null;
  if (box && !container && !(action && action !== 'leave-helm')) drawPrompt(ctx, w / 2, h - 72, 'F', `Open ${STRUCTURES[box.kind].name.toLowerCase()}`);
  regions.length = 0;
  if (detail) drawDetail(ctx, 16, build ? 146 : 60, game, detail, container === null);
  if (container) drawTransfer(ctx, w, h, game, container);

  if (entering > 0.15) drawPrompt(ctx, w / 2, h - 72, 'B', 'Build mode', entering);
  drawJobs(ctx, w / 2, build ? 152 : 30, game);
  if (build) drawBuild(ctx, w, h, cam, game, build);

  drawCargo(ctx, w - 16 - 190, 204, ship.hold, c.pack);
  drawToasts(ctx, w / 2, h - 116);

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

// --- Cargo ---------------------------------------------------------------------

/** The ship's hold and what the player carries, one under the other. */
function drawCargo(ctx: CanvasRenderingContext2D, x: number, y: number, hold: Storage, pack: Storage): void {
  const W = 190;
  const ROW = 18;
  const sections: [string, Storage][] = [["SHIP'S HOLD", hold], ['ON YOU', pack]];
  const height = (s: Storage) => 40 + Math.max(1, storageStacks(s).length) * ROW;
  const H = sections.reduce((sum, [, s]) => sum + height(s), 0) + 4;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(x, y, W, H, 10);
  ctx.fill();

  let top = y;
  for (const [title, s] of sections) {
    const px = x + 14;
    const used = storageUsed(s);
    const full = used >= s.capacity;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = DIM;
    ctx.font = `600 10px ${FONT}`;
    ctx.fillText(title, px, top + 20);
    ctx.textAlign = 'right';
    ctx.fillStyle = full ? WARN : DIM;
    ctx.fillText(`${used} / ${s.capacity}`, x + W - 14, top + 20);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(px, top + 26, W - 28, 4);
    ctx.fillStyle = full ? WARN : TEXT;
    ctx.fillRect(px, top + 26, (W - 28) * Math.min(1, used / s.capacity), 4);

    const stacks = storageStacks(s);
    ctx.font = `13px ${FONT}`;
    let ry = top + 48;
    if (stacks.length === 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.fillText('Empty', px, ry);
    }
    for (const { id, qty } of stacks) {
      const def = ITEMS[id];
      ctx.fillStyle = `rgb(${def.color})`;
      ctx.fillRect(px, ry - 9, 9, 9);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.fillText(def.name, px + 16, ry);
      ctx.textAlign = 'right';
      ctx.fillText(`${qty}`, x + W - 14, ry);
      ry += ROW;
    }
    top += height(s);
  }
}

// --- Toasts ----------------------------------------------------------------------
// Short messages that float up from the bottom of the screen, e.g. "+3 Timber".

interface Toast {
  key: string;
  text: string;
  color: string;
  at: number;
  qty: number;
}
const toasts: Toast[] = [];
const TOAST_MS = 2600;

/** Turn sim events into on-screen messages. Call once per event. */
export function notify(e: GameEvent): void {
  const now = performance.now();
  if (e.type === 'pickup') {
    const where = e.into === 'hold' ? 'hold' : 'pack';
    const key = `${e.item}:${e.into}`;
    // Sailing through a cluster of crates should read as one growing number.
    const last = toasts.find((t) => t.key === key && now - t.at < 1200);
    const qty = (last?.qty ?? 0) + e.qty;
    const text = `+${qty} ${ITEMS[e.item].name}  →  ${where}`;
    if (last) Object.assign(last, { qty, text, at: now });
    else toasts.push({ key, text, color: TEXT, at: now, qty });
  } else if (e.type === 'no-room') {
    const text = e.into === 'hold' ? `Hold full: no room for ${ITEMS[e.item].name}` : `Too big to carry: ${ITEMS[e.item].name}`;
    const full = e.into === 'pack' && !ITEMS[e.item].bulk;
    toasts.push({ key: 'no-room', text: full ? `Pack full: can't take ${ITEMS[e.item].name}` : text, color: WARN, at: now, qty: 0 });
  } else if (e.type === 'built') {
    toasts.push({ key: 'built', text: `Built: ${e.name}`, color: '#8fe38a', at: now, qty: 0 });
  } else if (e.type === 'demolished') {
    toasts.push({ key: 'built', text: `Removed: ${e.name}`, color: TEXT, at: now, qty: 0 });
  } else if (e.type === 'docked') {
    toasts.push({ key: 'harbor', text: `Docked at ${e.harbor}`, color: TEXT, at: now, qty: 0 });
  } else if (e.type === 'cast-off') {
    toasts.push({ key: 'harbor', text: `Cast off from ${e.harbor}`, color: TEXT, at: now, qty: 0 });
  } else if (e.type === 'player-die') {
    toasts.push({ key: 'died', text: 'You were killed. What you carried lies where you fell.', color: BAD, at: now + 1500, qty: 0 });
  }
  while (toasts.length > 5) toasts.shift();
}

function drawToasts(ctx: CanvasRenderingContext2D, cx: number, bottom: number): void {
  const now = performance.now();
  while (toasts.length && now - toasts[0].at > TOAST_MS) toasts.shift();
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let y = bottom;
  for (let i = toasts.length - 1; i >= 0; i--) {
    const t = toasts[i];
    const age = (now - t.at) / TOAST_MS;
    if (age > 1) continue;
    const alpha = Math.min(1, (1 - age) * 3);
    const tw = ctx.measureText(t.text).width;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(8, 24, 36, 0.75)';
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2 - 12, y - 13, tw + 24, 26, 8);
    ctx.fill();
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, cx, y + 1);
    y -= 30;
  }
  ctx.globalAlpha = 1;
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
  ctx.roundRect(x, y, W, FOOT_PANEL_H, 10);
  ctx.fill();
  const px = x + 14;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = DIM;
  ctx.font = `600 10px ${FONT}`;
  ctx.fillText('OFF SHIP', px, y + 22);
  ctx.fillStyle = c.swimming ? ACCENT : TEXT;
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText(c.swimming ? 'Swimming' : 'On foot', px, y + 48);
  ctx.fillStyle = DIM;
  ctx.font = `13px ${FONT}`;
  ctx.fillText(`${Math.hypot(c.vx, c.vy).toFixed(1)} m/s`, px, y + 74);
  ctx.textAlign = 'right';
  ctx.fillText(`Ship ${shipRange.toFixed(0)} m`, x + W - 14, y + 74);

  // Health.
  const frac = Math.max(0, c.hp / c.maxHp);
  ctx.textAlign = 'left';
  ctx.font = `600 10px ${FONT}`;
  ctx.fillStyle = DIM;
  ctx.fillText('HEALTH', px, y + 98);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.ceil(c.hp)} / ${c.maxHp}`, x + W - 14, y + 98);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(px, y + 104, W - 28, 8);
  ctx.fillStyle = frac < 0.35 ? BAD : '#8fe38a';
  ctx.fillRect(px, y + 104, (W - 28) * frac, 8);
}

// --- The transfer panel ---------------------------------------------------------------
// Two lists side by side: what you brought (the ship's hold, or your pack) and
// what the container holds. Click a row to move one across, shift-click to move
// the whole stack, or use the buttons to move everything.

interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
  act: (all: boolean) => void;
}
const regions: Region[] = [];

/** Give a click to the open panel. Returns true if the panel took it. */
export function hudClick(x: number, y: number, shift: boolean): boolean {
  // Later regions are drawn on top, so they get the click first.
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      r.act(shift);
      return true;
    }
  }
  return false;
}

function drawTransfer(ctx: CanvasRenderingContext2D, w: number, h: number, game: Game, s: Structure): void {
  const other = counterpart(game, s);
  const sides = [
    { name: other.name, storage: other.storage, to: s.storage! },
    { name: STRUCTURES[s.kind].name, storage: s.storage!, to: other.storage },
  ];
  const COL = 250;
  const ROW = 26;
  const rows = Math.max(4, ...sides.map((side) => storageStacks(side.storage).length));
  const W = COL * 2 + 48;
  const H = 96 + rows * ROW + 50;
  const x0 = w / 2 - W / 2;
  const y0 = Math.max(60, h / 2 - H / 2 - 30);
  ctx.fillStyle = 'rgba(8, 24, 36, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x0, y0, W, H, 12);
  ctx.fill();
  // The panel swallows clicks so a stray one does not throw a punch.
  regions.push({ x: x0, y: y0, w: W, h: H, act: () => {} });
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = DIM;
  ctx.font = `12px ${FONT}`;
  ctx.fillText('Click to move one · Shift-click to move the stack · F or Esc to close', w / 2, y0 + H - 16);

  sides.forEach((side, i) => {
    const x = x0 + 16 + i * (COL + 16);
    const used = storageUsed(side.storage);
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 14px ${FONT}`;
    ctx.fillText(side.name, x, y0 + 26);
    ctx.textAlign = 'right';
    ctx.fillStyle = DIM;
    ctx.font = `12px ${FONT}`;
    ctx.fillText(`${used} / ${side.storage.capacity}`, x + COL, y0 + 26);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(x, y0 + 40, COL, 4);
    ctx.fillStyle = TEXT;
    ctx.fillRect(x, y0 + 40, COL * Math.min(1, used / side.storage.capacity), 4);

    const stacks = storageStacks(side.storage);
    if (!stacks.length) {
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.font = `13px ${FONT}`;
      ctx.fillText('Empty', x, y0 + 56 + ROW / 2);
    }
    stacks.forEach((st, r) => {
      const y = y0 + 56 + r * ROW;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fillRect(x, y, COL, ROW - 3);
      ctx.fillStyle = `rgb(${ITEMS[st.id].color})`;
      ctx.fillRect(x + 8, y + 6, 11, 11);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `13px ${FONT}`;
      ctx.fillText(ITEMS[st.id].name, x + 28, y + ROW / 2 - 1);
      ctx.textAlign = 'right';
      ctx.fillText(`${st.qty}  ${i === 0 ? '›' : '‹'}`, x + COL - 8, y + ROW / 2 - 1);
      regions.push({ x, y, w: COL, h: ROW - 3, act: (all) => void transfer(side.storage, side.to, st.id, all ? st.qty : 1) });
    });

    // Move everything across.
    const by = y0 + 56 + rows * ROW + 6;
    ctx.fillStyle = 'rgba(40, 110, 190, 0.9)';
    ctx.beginPath();
    ctx.roundRect(x, by, COL, 28, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(i === 0 ? 'Store everything  ›' : '‹  Take everything', x + COL / 2, by + 14);
    regions.push({
      x,
      y: by,
      w: COL,
      h: 28,
      act: () => {
        for (const st of storageStacks(side.storage)) transfer(side.storage, side.to, st.id, st.qty);
      },
    });
  });
}

// --- The detail view -------------------------------------------------------------------
// Everything about one structure, and the things you can do to it: what it is,
// how its building is going, what it holds, and buttons to open, upgrade or
// remove it. It opens with a click on the structure, in or out of build mode.

function drawDetail(ctx: CanvasRenderingContext2D, x: number, y0: number, game: Game, view: DetailView, live: boolean): void {
  const sel = view.selected;
  const s = isStructureSel(sel) ? sel : null;
  const def = s ? STRUCTURES[s.kind] : null;
  const harbor = s ? (s.built ? getHarbor(s.id) : harborOf(s)) : sel === 'home' ? HOME.harbor : null;
  const ship = isShip(sel) ? sel : null;
  const drop = isDrop(sel) ? sel : null;
  const W = 300;
  const PAD = 14;

  // Work out the contents first, so the panel can be sized to fit.
  type Line =
    | { t: 'text'; left: string; right?: string; color?: string; dim?: boolean }
    | { t: 'head'; text: string }
    | { t: 'bar'; frac: number; color: string }
    | { t: 'button'; text: string; act: (() => void) | null; danger?: boolean };
  const lines: Line[] = [];
  // How far away it is, from wherever the player is.
  const me = game.character.aboard ? game.player : game.character;
  const at = harbor && (!s || s.built) ? pierClosest(harbor.pier, me.x, me.y) : null;
  const pos = sel === 'home' ? HOME.harbor.pier : (sel as { x: number; y: number });
  const dist = at ? at.d : Math.hypot(('x0' in pos ? pos.x0 : pos.x) - me.x, ('y0' in pos ? pos.y0 : pos.y) - me.y);
  let title = '';
  if (ship) {
    const mine = ship === game.player;
    title = mine ? `Your ship · ${ship.cls.name}` : ship.cls.name;
    const moored = ship.mooring ? getHarbor(ship.mooring.harbor) : null;
    lines.push({ t: 'text', left: 'Status', right: ship.sinking > 0 ? 'Sinking' : moored ? `Moored at ${moored.name}` : shipSpeed(ship) < 0.3 ? 'Stopped' : 'Under way', color: ship.sinking > 0 ? BAD : TEXT });
    if (!(mine && game.character.aboard)) lines.push({ t: 'text', left: 'Distance', right: `${dist.toFixed(0)} m` });
    lines.push({ t: 'text', left: 'Speed', right: `${(shipSpeed(ship) * KNOTS).toFixed(1)} kn` });
    lines.push({ t: 'head', text: 'HULL' });
    lines.push({ t: 'bar', frac: ship.hp / ship.maxHp, color: ship.hp / ship.maxHp < 0.35 ? BAD : '#8fe38a' });
    lines.push({ t: 'text', left: 'Hull', right: `${Math.max(0, Math.ceil(ship.hp))} / ${ship.maxHp}` });
    lines.push({ t: 'text', left: 'Length', right: `${ship.cls.length} m` });
    lines.push({ t: 'text', left: 'Guns a side', right: String(ship.cls.gunX.length) });
    lines.push({ t: 'text', left: 'Hold', right: mine ? `${storageUsed(ship.hold)} / ${ship.hold.capacity}` : `${ship.hold.capacity}` });
    if (mine) for (const st of storageStacks(ship.hold).slice(0, 6)) lines.push({ t: 'text', left: ITEMS[st.id].name, right: String(st.qty) });
    else lines.push({ t: 'text', left: 'Cargo unknown until she is sunk', dim: true });
  } else if (drop) {
    const def = ITEMS[drop.item];
    title = def.name;
    lines.push({ t: 'text', left: 'Floating loot', dim: true });
    lines.push({ t: 'text', left: 'Quantity', right: String(drop.qty) });
    lines.push({ t: 'text', left: 'Space each', right: String(def.volume) });
    lines.push({ t: 'text', left: 'Distance', right: `${dist.toFixed(0)} m` });
    lines.push({ t: 'text', left: def.bulk ? 'Too big to carry: sail over it to collect' : 'Walk, swim or sail over it to collect', dim: true });
  } else {
    title = s ? (harbor && s.built ? `${def!.name} · ${harbor.name}` : def!.name) : HOME.harbor.name;
    let status = 'Built';
    let statusColor = '#8fe38a';
    if (s && !s.built) [status, statusColor] = ['Planned', '#6ebeff'];
    else if (s?.demolish) [status, statusColor] = ['Marked for removal', BAD];
    else if (s?.upgrade) [status, statusColor] = [`Upgrading to ${STRUCTURES[s.upgrade].name}`, '#8fe38a'];
    lines.push({ t: 'text', left: 'Status', right: status, color: statusColor });
    lines.push({ t: 'text', left: 'Distance', right: `${dist.toFixed(0)} m` });
  }

  if (s && (!s.built || s.upgrade)) {
    lines.push({ t: 'head', text: s.built ? 'UPGRADE MATERIALS' : 'MATERIALS' });
    lines.push({ t: 'bar', frac: jobProgress(s), color: s.built ? '#8fe38a' : '#6ebeff' });
    for (const [item, n] of costEntries(jobCost(s))) {
      const got = Math.min(n, s.delivered[item] ?? 0);
      lines.push({ t: 'text', left: ITEMS[item].name, right: `${got} / ${n}`, color: got >= n ? '#8fe38a' : s.missing === item ? WARN : TEXT });
    }
  }
  if (s && hasJob(s)) {
    const reach = sources(game, s, s.demolish ? s : null).length;
    const fromShip = supplier(game, s) !== null;
    let text = 'Nothing in reach: needs a storehouse or your ship';
    if (reach) text = s.missing && !s.demolish ? `Waiting for ${ITEMS[s.missing].name}` : `Crew at work, from ${fromShip ? 'your ship' : 'a storehouse'}`;
    lines.push({ t: 'text', left: text, color: reach && !(s.missing && !s.demolish) ? TEXT : WARN });
  }

  if (s?.built && s.storage) {
    const used = storageUsed(s.storage);
    lines.push({ t: 'head', text: 'STORED' });
    lines.push({ t: 'text', left: 'Space used', right: `${used} / ${s.storage.capacity}` });
    lines.push({ t: 'bar', frac: used / s.storage.capacity, color: TEXT });
    const stacks = storageStacks(s.storage);
    for (const st of stacks.slice(0, 6)) lines.push({ t: 'text', left: ITEMS[st.id].name, right: String(st.qty) });
    if (stacks.length > 6) lines.push({ t: 'text', left: `and ${stacks.length - 6} more kinds`, dim: true });
    if (!stacks.length) lines.push({ t: 'text', left: 'Empty', dim: true });
  }
  if (def?.supplyRange) {
    lines.push({ t: 'text', left: s!.built ? `Supplies building sites within ${def.supplyRange} m` : `Will supply sites within ${def.supplyRange} m`, dim: true });
  }
  if (harbor) {
    lines.push({ t: 'head', text: s && !s.built ? 'BERTHS (WHEN BUILT)' : `BERTHS · ${freeBerths(game.ships, harbor)} OF ${harbor.berths.length} FREE` });
    harbor.berths.forEach((b, i) => {
      const lying = s && !s.built ? undefined : game.ships.find((o) => o.sinking === 0 && o.mooring?.harbor === harbor.id && o.mooring.berth === i);
      const who = lying ? (lying === game.player ? 'Your ship' : lying.cls.name) : 'Free';
      lines.push({ t: 'text', left: `Berth ${i + 1} · ships up to ${b.maxLength} m`, right: s && !s.built ? '' : who, color: lying ? TEXT : '#8fe38a' });
    });
    // From the helm, in range, with a berth that fits: dock from here.
    const offer = dockCheck(game.ships, game.player);
    if (holdAction(game) === 'dock' && offer?.harbor.id === harbor.id) lines.push({ t: 'button', text: 'Dock here', act: () => void holdInteract(game) });
  }

  // What can be done to it.
  if (s) {
    if (s.built && s.storage) {
      const here = nearContainer(game) === s;
      lines.push({ t: 'button', text: here ? 'Open' : 'Stand next to it to open', act: here ? view.open : null });
    }
    if (!s.built) lines.push({ t: 'button', text: 'Cancel this plan', act: () => (cancelJob(game, s), view.close()), danger: true });
    else if (s.demolish) lines.push({ t: 'button', text: 'Keep it (cancel removal)', act: () => cancelJob(game, s) });
    else {
      if (s.upgrade) lines.push({ t: 'button', text: 'Cancel the upgrade', act: () => cancelJob(game, s) });
      else if (def!.upgradeTo) {
        const to = STRUCTURES[def!.upgradeTo];
        const gain = to.storage ? ` (holds ${to.storage.toLocaleString('en-US')})` : to.tier ? ` (${HARBOR_TIERS[to.tier].berths.length} berths)` : '';
        const diff: Cost = {};
        for (const [item, n] of costEntries(to.cost)) diff[item] = Math.max(0, n - (def!.cost[item] ?? 0));
        lines.push({ t: 'button', text: `Upgrade to ${to.name}${gain}`, act: () => void markUpgrade(s) });
        lines.push({ t: 'text', left: `Costs ${costText(diff)}`, dim: true });
      }
      const block = demolishBlock(game, s);
      lines.push({ t: 'button', text: block ? `Can't remove: ${block.toLowerCase()}` : 'Remove', act: block ? null : () => void markDemolish(game, s), danger: true });
    }
  }

  const heights = { text: 20, head: 26, bar: 12, button: 34 };
  const H = 52 + lines.reduce((sum, l) => sum + heights[l.t], 0) + 10;
  ctx.fillStyle = 'rgba(8, 24, 36, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x, y0, W, H, 12);
  ctx.fill();
  if (live) regions.push({ x, y: y0, w: W, h: H, act: () => {} });

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 16px ${FONT}`;
  ctx.fillText(title, x + PAD, y0 + 26);
  // Close button.
  ctx.fillStyle = DIM;
  ctx.font = `600 16px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('×', x + W - 20, y0 + 25);
  if (live) regions.push({ x: x + W - 36, y: y0 + 8, w: 32, h: 34, act: view.close });

  let y = y0 + 46;
  for (const l of lines) {
    const h = heights[l.t];
    if (l.t === 'text') {
      ctx.font = `13px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = l.dim ? DIM : l.right !== undefined ? DIM : l.color ?? TEXT;
      ctx.fillText(l.left, x + PAD, y + h / 2);
      if (l.right !== undefined) {
        ctx.textAlign = 'right';
        ctx.fillStyle = l.color ?? TEXT;
        ctx.fillText(l.right, x + W - PAD, y + h / 2);
      }
    } else if (l.t === 'head') {
      ctx.font = `600 10px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.fillText(l.text, x + PAD, y + h / 2 + 4);
    } else if (l.t === 'bar') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(x + PAD, y + 3, W - PAD * 2, 5);
      ctx.fillStyle = l.color;
      ctx.fillRect(x + PAD, y + 3, (W - PAD * 2) * Math.max(0, Math.min(1, l.frac)), 5);
    } else {
      ctx.fillStyle = !l.act ? 'rgba(255, 255, 255, 0.08)' : l.danger ? 'rgba(170, 60, 55, 0.9)' : 'rgba(40, 110, 190, 0.9)';
      ctx.beginPath();
      ctx.roundRect(x + PAD, y + 4, W - PAD * 2, h - 8, 6);
      ctx.fill();
      ctx.font = `600 13px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = l.act ? '#ffffff' : DIM;
      ctx.fillText(l.text, x + W / 2, y + h / 2 + 1);
      const act = l.act;
      if (act && live) regions.push({ x: x + PAD, y: y + 4, w: W - PAD * 2, h: h - 8, act: () => act() });
    }
    y += h;
  }
}

function costText(cost: Cost): string {
  return costEntries(cost).map(([item, n]) => `${n} ${ITEMS[item].name}`).join(', ');
}

/** One line on the state of construction: how many jobs are waiting, and on what. */
function drawJobs(ctx: CanvasRenderingContext2D, cx: number, cy: number, game: Game): void {
  const jobs = game.structures.filter(hasJob);
  if (!jobs.length) return;
  const served = jobs.filter((s) => sources(game, s, s.demolish ? s : null).length > 0);
  const missing = served.find((s) => s.missing)?.missing;
  const working = served.some((s) => s.demolish || !s.missing);
  const n = `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'}`;
  let text = `Crew at work · ${n} planned`;
  let color = TEXT;
  if (!served.length) {
    text = `${n} planned · no storehouse in reach: stop your ship within ${SUPPLY_RANGE} m`;
    color = WARN;
  } else if (!working && missing) {
    text = `${n} planned · out of ${ITEMS[missing].name}`;
    color = WARN;
  }
  ctx.font = `600 13px ${FONT}`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2 - 12, cy - 13, tw + 24, 26, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 1);
}

const TOOLS: { tool: Tool; name: string; detail: string }[] = [
  ...BUILDABLE.map((kind) => ({ tool: kind as Tool, name: STRUCTURES[kind].name, detail: costText(STRUCTURES[kind].cost) })),
  { tool: 'upgrade', name: 'Upgrade', detail: 'Improve a structure' },
  { tool: 'demolish', name: 'Remove', detail: 'Take a structure down' },
];
export const TOOL_ORDER: Tool[] = TOOLS.map((t) => t.tool);

/** Build mode: a banner, the tool bar, and a note by the cursor saying what a click would do. */
function drawBuild(ctx: CanvasRenderingContext2D, w: number, h: number, cam: Camera, game: Game, build: BuildView): void {
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `700 13px ${FONT}`;
  const title = 'BUILD MODE';
  const tw = ctx.measureText(title).width;
  ctx.fillStyle = 'rgba(40, 110, 190, 0.9)';
  ctx.beginPath();
  ctx.roundRect(w / 2 - tw / 2 - 14, 16, tw + 28, 28, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(title, w / 2, 31);
  // A blue frame round the screen, so the mode is unmistakable.
  ctx.strokeStyle = 'rgba(110, 190, 255, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Tool bar.
  const SW = 146;
  const GAP = 8;
  const total = TOOLS.length * SW + (TOOLS.length - 1) * GAP;
  const y = 84;
  TOOLS.forEach((t, i) => {
    const x = w / 2 - total / 2 + i * (SW + GAP);
    const on = build.tool === t.tool;
    ctx.fillStyle = on ? 'rgba(40, 110, 190, 0.95)' : PANEL;
    ctx.beginPath();
    ctx.roundRect(x, y, SW, 48, 8);
    ctx.fill();
    ctx.fillStyle = TEXT;
    ctx.beginPath();
    ctx.roundRect(x + 8, y + 13, 22, 22, 5);
    ctx.fill();
    ctx.fillStyle = '#0c2433';
    ctx.font = `700 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x + 19, y + 25);
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.fillText(t.name, x + 38, y + 17);
    ctx.fillStyle = on ? TEXT : DIM;
    ctx.font = `11px ${FONT}`;
    ctx.fillText(t.detail, x + 38, y + 34);
  });

  // The note by the cursor.
  if (build.note) {
    const sx = (build.x - cam.x) * cam.zoom + w / 2;
    const sy = (build.y - cam.y) * cam.zoom + h / 2;
    ctx.font = `600 12px ${FONT}`;
    const nw = ctx.measureText(build.note).width;
    ctx.fillStyle = PANEL;
    ctx.beginPath();
    ctx.roundRect(sx + 16, sy + 14, nw + 16, 24, 6);
    ctx.fill();
    ctx.fillStyle = build.ok ? TEXT : BAD;
    ctx.textAlign = 'left';
    ctx.fillText(build.note, sx + 24, sy + 27);
  }
  void game;
}

/** The harbour in range: its name and free berths, and in red why the ship can't dock, if it can't. */
function drawHarborNote(ctx: CanvasRenderingContext2D, cx: number, cy: number, name: string, free: number, total: number, refusal: string | null): void {
  const text = refusal ?? `${name} · ${free} of ${total} berths free`;
  ctx.font = `600 13px ${FONT}`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = PANEL;
  ctx.beginPath();
  ctx.roundRect(cx - tw / 2 - 12, cy - 13, tw + 24, 26, 8);
  ctx.fill();
  ctx.fillStyle = refusal ? BAD : TEXT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 1);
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
  let status = ship.sail < ship.sailNotch / SAIL_NOTCHES - 0.02 ? 'Making sail' : 'Under sail';
  let color = TEXT;
  if (ship.sailNotch === 0 && ship.sail < 0.02) {
    status = 'Sails furled';
    color = DIM;
  }
  if (ship.mooring) {
    status = ship.mooring.t < 1 ? 'Docking' : 'Moored';
    color = ship.mooring.t < 1 ? TEXT : DIM;
  }
  if (ship.aground) {
    status = 'Aground!';
    color = BAD;
  }
  ctx.fillStyle = color;
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(status, px, y + 183);
}
