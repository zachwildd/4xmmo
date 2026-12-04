import { cancelGestures, closeContainer, completeHolds, pickPiece, showMenu, endHold, enterBuild, keyDown, keyUp, leaveBuild, moveMouse, openContainer, pickTool, release, resize, say, select, startHold, zoomBy } from './actions.ts';
import { buttonAt } from './buttons.ts';
import { offer } from './layers.ts';
import { demolishBlock, hasJob, structureAt } from './sim/structures.ts';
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
      say(s, s.sound.toggleMute() ? 'Sound off' : 'Sound on');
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
    moveMouse(s, e);
    // With the hammer in hand, a right click opens its list of pieces, or puts it away.
    if (!s.build && s.hand === 'hammer') {
      showMenu(s, !s.menu);
      s.sound.play('click');
    }
    if (!s.build) return;
    // Right click calls off a plan; on nothing, it empties the hand.
    const { x, y } = pointerWorld(s);
    const there = structureAt(s.game, x, y);
    if (there && hasJob(there)) s.net.command({ c: 'cancel', id: there.id });
    else pickTool(s, null);
  });
  s.dom.canvas.addEventListener('mousedown', (e) => {
    moveMouse(s, e);
    s.sound.unlock();
    // With the hammer in hand, the middle button takes down what is under the cursor, or calls off a plan.
    if (e.button === 1 && s.hand === 'hammer' && !s.build && !s.menu) {
      e.preventDefault();
      const { x, y } = pointerWorld(s);
      const there = structureAt(s.game, x, y);
      if (!there) return;
      s.sound.play(demolishBlock(s.game, there) ? 'error' : 'place');
      s.net.command({ c: 'demolish', id: there.id });
      return;
    }
    if (e.button !== 0) return;
    // An open panel gets the click first if it lands on one of its buttons, whatever else is going on.
    if ((s.selected || s.container || s.menu) && pressButton(s, e.shiftKey)) {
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

/** Act on the holds that have just completed: of F, dock, cast off or jump overboard; of B, enter build mode. */
export function finishHolds(s: State): void {
  for (const key of completeHolds(s)) {
    if (key === 'KeyB') {
      enterBuild(s);
      s.sound.play('open');
    } else if (s.game.character.aboard) s.net.command({ c: 'hold' });
  }
}

/** A click on the HUD: press the button under the mouse, if there is one. True if the HUD took the click. */
function pressButton(s: State, shift: boolean): boolean {
  const press = buttonAt(s.buttons, s.mouse.x, s.mouse.y)?.press;
  if (!press) return false;
  switch (press.do) {
    case 'deselect':
      select(s, null);
      break;
    case 'pick-piece':
      pickPiece(s, press.piece);
      break;
    case 'act':
      // Opening a container is only a panel on this screen; everything else changes the world.
      if (press.id === 'open') openContainer(s);
      else s.net.command({ c: 'act', ref: press.ref, id: press.id });
      break;
    case 'move':
      s.net.command({ c: 'transfer', structure: press.structure, item: press.item, qty: shift ? press.qty : 1, dir: press.dir });
      break;
    case 'move-all':
      for (const st of press.stacks) s.net.command({ c: 'transfer', structure: press.structure, item: st.item, qty: st.qty, dir: press.dir });
      break;
  }
  return true;
}
