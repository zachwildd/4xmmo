import { toScreen } from '../camera.ts';
import { ships } from '../sim/components/hull.ts';
import type { Ship } from '../sim/components/hull.ts';
import type { FactionId } from '../sim/factions.ts';
import { ownerOf } from '../sim/game.ts';
import { kindDef } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { shipUnderMouse } from '../view.ts';
import { mastTop } from './ship.ts';

// Nameplates: over every ship, whose she is. A flag, and beside it what kind of ship she is, in
// the colour of her side. A player's ship has the player's name above that, so a real person's
// plate is taller than any other. They are drawn on the HUD's sheet, so nothing in the world hides them.

const PLAYER = '#ffffff';
const FACTIONS: { [F in FactionId]: { colour: string; flag: Flag } } = {
  // A gold coin on brown.
  traders: { colour: '#ffd23f', flag: (ctx) => { fill(ctx, '#6b3d12'); disc(ctx, '#ffd23f', W / 2, H / 2, 5); disc(ctx, '#6b3d12', W / 2, H / 2, 3); disc(ctx, '#ffd23f', W / 2, H / 2, 2); } },
  // A white cross on blue.
  navy: { colour: '#5aa9ff', flag: (ctx) => { fill(ctx, '#1d4fa8'); fill(ctx, '#ffffff', 7, 0, 4, H); fill(ctx, '#ffffff', 0, 6, W, 4); } },
  // A skull and crossed bones on black.
  pirates: { colour: '#ff5a4a', flag: (ctx) => { fill(ctx, '#141212'); bones(ctx); disc(ctx, '#ffffff', 12, 6, 4); fill(ctx, '#ffffff', 10, 8, 4, 3); fill(ctx, '#141212', 9.8, 5, 1.7, 2); fill(ctx, '#141212', 12.6, 5, 1.7, 2); } },
};

/** The colour that stands for the side a ship is on. */
export const sideColour = (ship: Ship): string => (ship.faction ? FACTIONS[ship.faction].colour : PLAYER);

/** Draws a flag `W` wide and `H` high, from the corner the sheet has been moved to. */
type Flag = (ctx: CanvasRenderingContext2D) => void;
const W = 24;
const H = 16;

function fill(ctx: CanvasRenderingContext2D, colour: string, x = 0, y = 0, width = W, height = H): void {
  ctx.fillStyle = colour;
  ctx.fillRect(x, y, width, height);
}
function disc(ctx: CanvasRenderingContext2D, colour: string, x: number, y: number, r: number): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function corners(ctx: CanvasRenderingContext2D, colour: string, ...at: [x: number, y: number][]): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  for (const [x, y] of at) ctx.lineTo(x, y);
  ctx.fill();
}
function bones(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(6, 9);
  ctx.lineTo(18, 14);
  ctx.moveTo(18, 9);
  ctx.lineTo(6, 14);
  ctx.stroke();
}

/** What a player's flag can be: one of these patterns, with a dark colour and a light one so that it always shows. None of the colours is one a faction flies. */
const PATTERNS: ((ctx: CanvasRenderingContext2D, colour: string) => void)[] = [
  (ctx, c) => fill(ctx, c, 0, 0, W / 2, H),
  (ctx, c) => fill(ctx, c, 0, 0, W, H / 2),
  (ctx, c) => fill(ctx, c, W / 3, 0, W / 3, H),
  (ctx, c) => corners(ctx, c, [0, 0], [W, H], [0, H]),
  (ctx, c) => corners(ctx, c, [0, 0], [W / 2, H / 2], [0, H]),
  (ctx, c) => disc(ctx, c, W / 2, H / 2, 5),
];
const DARK = ['#1c7a50', '#6a2f98', '#0f6e78', '#4a4f57'];
const LIGHT = ['#f4efe2', '#f59a3c', '#f08fbd', '#9be3b4'];

/** The flag of a player, worked out from their name: the same one every time, for everybody who sees it. Two players may chance to have the same. */
function flagOf(name: string): Flag {
  let n = 0x811c9dc5;
  for (const c of name.toLowerCase()) n = Math.imul(n ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  const dyes = [DARK[(n >>> 8) % DARK.length], LIGHT[(n >>> 12) % LIGHT.length]];
  const [ground, other] = (n >>> 16) % 2 ? dyes : dyes.reverse();
  return (ctx) => {
    fill(ctx, ground);
    PATTERNS[(n >>> 24) % PATTERNS.length](ctx, other);
  };
}

const PLATE = 'rgba(10, 18, 28, 0.72)';
/** What kind of ship a player's is, under their name. */
const QUIET = '#d5dde6';
const NAME = '600 13px system-ui, sans-serif';
const SMALL = '500 11px system-ui, sans-serif';
/** Seen smaller than this, in pixels to a metre, a ship has only her flag, edged with the colour of her side: with the words as well, the plates of a fleet would cover each other. */
const WORDS_FROM = 1.5;

/** Draw the nameplate of every ship afloat but the one the player is at the helm of, the nearest last so that it is on top. */
export function drawNameplates(ctx: CanvasRenderingContext2D, s: State): void {
  const pointed = shipUnderMouse(s);
  const plates = ships(s.world)
    .filter((ship) => ship !== s.me.ship && ship.hull.sinking === 0)
    .map((ship) => ({ ship, at: toScreen(s.cam, s.viewport, ship.pos.x, ship.pos.y, mastTop(ship, s.flags.ships)) }))
    .filter(({ at }) => at.scale > 0)
    .sort((a, b) => (a.ship === pointed ? 1 : b.ship === pointed ? -1 : a.at.scale - b.at.scale));
  for (const { ship, at } of plates) plate(ctx, s, ship, at.x, at.y, at.scale >= WORDS_FROM || ship === pointed);
}

/** One nameplate, its bottom edge in the middle a little above a point of the screen. */
function plate(ctx: CanvasRenderingContext2D, s: State, ship: Ship, x: number, y: number, words: boolean): void {
  const colour = sideColour(ship);
  const owner = ownerOf(s.world, ship);
  const kind = kindDef(ship.kind).name;
  const lines = !words ? [] : owner ? [{ text: owner.name, font: NAME, colour }, { text: kind, font: SMALL, colour: QUIET }] : [{ text: kind, font: NAME, colour }];
  const widths = lines.map(({ text, font }) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  });
  const width = W + 8 + (words ? Math.max(...widths) + 8 : 0);
  const height = lines.length === 2 ? 34 : 22;
  ctx.save();
  ctx.translate(Math.round(x - width / 2), Math.round(y - 4 - height));
  ctx.fillStyle = PLATE;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, height, 3);
  ctx.fill();
  if (!words) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(4, (height - H) / 2);
  (ship.faction ? FACTIONS[ship.faction].flag : flagOf(owner?.name ?? ''))(ctx);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    ctx.font = line.font;
    ctx.fillStyle = line.colour;
    ctx.fillText(line.text, W + 10, lines.length === 2 ? 11 + i * 14 : 11.5);
  });
  ctx.restore();
}
