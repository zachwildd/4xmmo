import * as THREE from 'three';
import { bears, gunsToward, lotOf, pivot } from '../sim/components/guns.ts';
import type { Ship } from '../sim/components/hull.ts';
import { def } from '../sim/kinds.ts';
import { GUNS } from '../sim/kinds/guns.ts';
import { wrapAngle } from '../sim/math.ts';
import type { State } from '../state.ts';
import { pointerWorld } from '../view.ts';
import { colour } from './batches.ts';
import type { Brush } from './brush.ts';

// Aiming, as the player sees it: the water her guns can reach on the side they are
// pointing at, and round the cursor a ring that says which guns reach that spot and how
// near each is to being loaded.

/** Is the player aiming her guns now? */
function aiming(s: State): Ship | null {
  return s.me.ship?.hull.sinking === 0 && !s.refit ? s.me.ship : null;
}

// --- The range, on the water ------------------------------------------------------

const RANGE = '#ffffff';
/** How solid the water within reach is painted, and the line at the end of it. */
const WITHIN = 0.07;
const EDGE = 0.4;
/** How wide that line is, as a share of the range. */
const EDGE_WIDTH = 0.008;
/** Just clear of the sea and of the wakes. */
const HEIGHT = 0.14;

const shapes = new Map<number, { within: THREE.BufferGeometry; edge: THREE.BufferGeometry }>();
/** A slice of a ring lying on the water, out to 1 metre, opening `arc` either side of straight ahead. */
function slice(arc: number): { within: THREE.BufferGeometry; edge: THREE.BufferGeometry } {
  let made = shapes.get(arc);
  if (!made) {
    const flat = (from: number) => new THREE.RingGeometry(from, 1, 64, 1, -arc, arc * 2).rotateX(Math.PI / 2);
    shapes.set(arc, (made = { within: flat(0), edge: flat(1 - EDGE_WIDTH) }));
  }
  return made;
}

/** Paint the water that can be reached by the guns a click would fire. Only the guns that face the cursor count, or those that come nearest to it where none does: guns that face the same way and throw as far are one area. */
export function paintRange(b: Brush, s: State): void {
  const ship = aiming(s);
  if (!ship) return;
  const at = pointerWorld(s);
  const areas = new Map<string, { x: number; y: number; n: number; face: number; arc: number; reach: number; faces: boolean; off: number }>();
  def(ship, 'guns').mounts.forEach((m, i) => {
    const g = ship.guns.mounts[i];
    if (g.gun === null || g.wrecked || lotOf(g) !== s.firing) return;
    const from = pivot(ship, m);
    const reach = GUNS[g.gun].range;
    const off = Math.abs(wrapAngle(Math.atan2(at.y - ship.pos.y, at.x - ship.pos.x) - ship.heading - m.face)) - m.arc;
    // A turret swings nearly all the way round where she stands, so each has an area of its own.
    const key = `${m.face} ${m.arc} ${reach}${m.type === 'turret' ? ` ${i}` : ''}`;
    const a = areas.get(key) ?? { x: 0, y: 0, n: 0, face: m.face, arc: m.arc, reach, faces: false, off: Infinity };
    areas.set(key, { ...a, x: a.x + from.x, y: a.y + from.y, n: a.n + 1, faces: a.faces || bears(ship, m, at.x, at.y), off: Math.min(a.off, off) });
  });
  const all = [...areas.values()];
  const facing = all.filter((a) => a.faces);
  const nearest = Math.min(...all.map((a) => a.off));
  for (const a of facing.length ? facing : all.filter((o) => o.off <= nearest + 0.01)) {
    const { within, edge } = slice(a.arc);
    const place = new THREE.Matrix4().makeRotationY(-(ship.heading + a.face)).scale(new THREE.Vector3(a.reach, 1, a.reach)).setPosition(a.x / a.n, HEIGHT, a.y / a.n);
    b.batches.putSoft(within, place, colour(RANGE), WITHIN);
    b.batches.putSoft(edge, place, colour(RANGE), EDGE);
  }
}

// --- The ring at the cursor -------------------------------------------------------

const READY = '#ffffff';
const LOADING = '#ffc857';
const EMPTY = 'rgba(255, 200, 87, 0.3)';
const OUT_OF_REACH = 'rgba(150, 162, 170, 0.6)';
const SHADE = 'rgba(8, 24, 36, 0.55)';
/** In pixels: how far out the ring is, how thick, and the gap between one gun and the next. */
const RADIUS = 20;
const THICK = 4;
const GAP = 4;

/** Draw the ring round the cursor: a piece for each gun on that side of her that a click would fire, filling as it loads, and grey if it cannot reach the spot. */
export function drawReloadRing(ctx: CanvasRenderingContext2D, s: State): void {
  const ship = aiming(s);
  if (!ship) return;
  const spot = pointerWorld(s);
  const { x, y } = s.mouse;
  const piece = (from: number, to: number, style: string, width: number) => {
    ctx.beginPath();
    ctx.arc(x, y, RADIUS, from, to);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const guns = gunsToward(ship, spot.x, spot.y, s.firing);
  const each = (Math.PI * 2) / guns.length;
  const gap = guns.length > 1 ? GAP / RADIUS : 0;
  guns.forEach(({ reaches, loaded }, i) => {
    // From the top, clockwise.
    const from = -Math.PI / 2 + i * each + gap / 2;
    const long = each - gap;
    piece(from, from + long, SHADE, THICK + 2);
    piece(from, from + long, reaches ? EMPTY : OUT_OF_REACH, THICK);
    if (reaches && loaded > 0) piece(from, from + long * loaded, loaded >= 1 ? READY : LOADING, THICK);
  });
}
