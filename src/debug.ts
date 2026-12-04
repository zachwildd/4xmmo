import { enterBuild, fixZoom, openContainer, pickPiece, pickTool, pinPointer, readyGrenade, select, showMenu, takeInHand } from './actions.ts';
import { BUILDABLE } from './sim/structures.ts';
import type { StructureKind } from './sim/structures.ts';
import { soundCheck } from './audio/sound.ts';
import type { Tool } from './build.ts';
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

/** What sets up the client's state, once there is a world to look at. */
export function debugJoin(s: State, params: URLSearchParams): void {
  // &zoom=1 sets the starting zoom.
  if (params.has('zoom')) fixZoom(s, Number(params.get('zoom')));
  // &open=1 opens the container the player stands at.
  if (params.has('open')) openContainer(s);
  // &select=x,y opens the detail view on whatever is at that world point.
  if (params.has('select')) {
    const [x, y] = point(params.get('select'));
    select(s, pick(s, x, y));
  }
  // &build=<tool> starts in build mode holding that tool. With it or &grenade, &cursor=x,y puts the cursor at a world point.
  if (params.has('build')) {
    enterBuild(s);
    pickTool(s, (params.get('build') || null) as Tool | null);
  }
  // &hammer=<piece> starts with the hammer in hand, set to build that piece.
  if (params.has('hammer')) {
    takeInHand(s, 'hammer');
    if (BUILDABLE.includes(params.get('hammer') as StructureKind)) pickPiece(s, params.get('hammer') as StructureKind);
  }
  // &menu=1 opens the hammer's list of pieces.
  if (params.has('menu')) showMenu(s, true);
  // &grenade=1 starts with a grenade in hand.
  if (params.has('grenade')) readyGrenade(s);
  if (params.has('cursor') && (params.has('build') || params.has('grenade') || params.has('hammer'))) {
    const [x, y] = point(params.get('cursor'));
    pinPointer(s, x, y);
  }
}
