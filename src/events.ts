import { cancelGestures, closeContainer, endHold, enterBuild, holdProgress, keyDown, keyUp, leaveBuild, moveMouse, openContainer, pickTool, release, resize, select, startHold, zoomBy } from './actions.ts';
import { offer } from './layers.ts';
import { hudClick, notifyText } from './render/hud.ts';
import { inspect } from './sim/inspect.ts';
import type { ActionDef, Info } from './sim/inspect.ts';
import { hasJob, structureAt } from './sim/structures.ts';
import type { State } from './state.ts';
import { isStructure, pick, planAt, pointerWorld } from './view.ts';

// What the keyboard, the mouse and the buttons on screen lead to. Each handler
// decides what was meant and calls the action or sends the command for it.

/** Start listening to the window. */
export function bind(s: State): void {
  resize(s);
  window.addEventListener('resize', () => resize(s));
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const first = keyDown(s, e.code);
    s.sound.unlock();
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (!first) return;
    // M and B mean the same whatever is open.
    if (e.code === 'KeyM') {
      notifyText(s.sound.toggleMute() ? 'Sound off' : 'Sound on');
      return;
    }
    if (e.code === 'KeyB') {
      closeContainer(s);
      if (s.build) {
        leaveBuild(s);
        s.sound.play('click');
      } else startHold(s, 'KeyB', performance.now());
      return;
    }
    offer(s, (layer) => layer.key?.(s, e.code));
  });
  window.addEventListener('keyup', (e) => {
    keyUp(s, e.code);
    if (e.code === 'KeyB') endHold(s, 'KeyB');
    // Released before the hold completed: it was a tap, so do the usual context action.
    if (e.code === 'KeyF' && endHold(s, 'KeyF')) s.net.command({ c: 'interact' });
  });
  window.addEventListener('mousemove', (e) => moveMouse(s, e));
  s.dom.canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!s.build) return;
    moveMouse(s, e);
    // Right click calls off a plan; on nothing, it empties the hand.
    const { x, y } = pointerWorld(s);
    const there = structureAt(s.game, x, y);
    if (there && hasJob(there)) s.net.command({ c: 'cancel', id: there.id });
    else pickTool(s, null);
  });
  s.dom.canvas.addEventListener('mousedown', (e) => {
    moveMouse(s, e);
    s.sound.unlock();
    if (e.button !== 0) return;
    // An open panel gets the click first if it lands on one of its buttons, whatever else is going on.
    if ((s.selected || s.container) && hudClick(s.mouse.x, s.mouse.y, e.shiftKey)) {
      s.sound.play('click');
      return;
    }
    offer(s, (layer) => layer.click?.(s));
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    // Released without dragging: that was a click, so use what is in hand.
    if (release(s)) useTool(s);
  });
  window.addEventListener('blur', () => cancelGestures(s));
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBy(s, e.deltaY);
    },
    { passive: false },
  );
}

/** Left click in build mode. */
function useTool(s: State): void {
  const tool = s.build?.tool ?? null;
  const { x, y } = pointerWorld(s);
  // A click on something that is already there, with nothing to do to it, shows its details.
  const there = pick(s, x, y);
  if (there && (tool === null || isStructure(tool))) {
    select(s, there);
    s.sound.play('click');
    return;
  }
  if (tool === null) return;
  // The same test the rules will make, so the sound says whether it will take.
  const plan = planAt(s.game, tool, x, y);
  if (isStructure(tool)) {
    s.sound.play(plan.ok ? 'place' : 'error');
    s.net.command({ c: 'place', kind: tool, x, y });
  } else if (plan.target) {
    s.sound.play(plan.ok ? 'place' : 'error');
    s.net.command({ c: tool, id: plan.target.id });
  }
}

/**
 * How far along each held key is, 0..1, for the HUD to show filling up. A completed hold
 * of F docks, casts off or jumps overboard; of B, enters build mode.
 */
export function holds(s: State, now: number): { f: number; b: number } {
  const f = holdProgress(s, 'KeyF', now);
  if (f.done && s.game.character.aboard) s.net.command({ c: 'hold' });
  const b = holdProgress(s, 'KeyB', now);
  if (b.done) {
    enterBuild(s);
    s.sound.play('open');
  }
  return { f: f.p, b: b.p };
}

/** The detail view, as the HUD needs it: what to show, and what its buttons do. */
export interface DetailView {
  info: Info;
  actions: ActionDef[];
  act: (id: string) => void;
  close: () => void;
}

/** The detail view to draw, or none if nothing is selected. */
export function detailView(s: State): DetailView | null {
  const ref = s.selected;
  const found = ref && inspect(s.game, ref);
  if (!ref || !found) return null;
  return {
    ...found,
    act: (id) => {
      // Opening a container is only a panel on this screen; everything else changes the world.
      if (id === 'open') openContainer(s);
      else s.net.command({ c: 'act', ref, id });
    },
    close: () => select(s, null),
  };
}
