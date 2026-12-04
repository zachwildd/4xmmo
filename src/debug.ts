import { fixZoom, openContainer, pickPiece, pinPointer, select, showMenu, takeInHand } from './actions.ts';
import { BUILDABLE } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import { soundCheck } from './audio/sound.ts';
import type { State } from './state.ts';
import { pick } from './view.ts';

// Switches in the page's address for looking at one thing without playing up to it.

/** A world point from a parameter, written x,y. */
function point(param: string | null): number[] {
  return (param || '').split(',').map(Number);
}

/** What needs no world. */
export function debugStart(params: URLSearchParams): void {
  // ?soundcheck renders every sound silently and prints how loud each is.
  if (params.has('soundcheck')) {
    void soundCheck().then((report) => {
      const pre = document.createElement('pre');
      pre.id = 'soundcheck';
      pre.textContent = report;
      document.body.append(pre);
      // &report=url also posts it there, for a machine to read.
      if (params.get('report')) void fetch(params.get('report')!, { method: 'POST', mode: 'no-cors', body: report });
    });
  }
}

/** The client's state as the switches would have it at the start, once there is a world to look at. */
export function debugJoin(s: State, params: URLSearchParams): State {
  // &zoom=1 sets the starting zoom.
  if (params.has('zoom')) s = fixZoom(s, Number(params.get('zoom')));
  // &open=1 opens the container the player stands at.
  if (params.has('open')) s = openContainer(s);
  // &select=x,y opens the detail view on whatever is at that world point.
  if (params.has('select')) {
    const [x, y] = point(params.get('select'));
    s = select(s, pick(s, x, y));
  }
  // &build=<piece> starts with the hammer in hand, set to build that piece. With it or &grenade, &cursor=x,y puts the cursor at a world point.
  if (params.has('build')) {
    s = takeInHand(s, 'hammer');
    if (BUILDABLE.includes(params.get('build') as StructureKind)) s = pickPiece(s, params.get('build') as StructureKind);
  }
  // &menu=1 opens the hammer's list of pieces.
  if (params.has('menu')) s = showMenu(s, true);
  // &grenade=1 starts with a grenade in hand.
  if (params.has('grenade')) s = takeInHand(s, 'grenade');
  if (params.has('cursor') && (params.has('build') || params.has('grenade'))) {
    const [x, y] = point(params.get('cursor'));
    s = pinPointer(s, x, y);
  }
  return s;
}
