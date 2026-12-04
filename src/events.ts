import { cancelGestures, completeHolds, endHold, keyDown, keyUp, moveMouse, openContainer, pickPiece, release, resize, say, select, showMenu, zoomBy } from './actions.ts';
import { buttonAt } from './buttons.ts';
import { offer } from './layers.ts';
import { demolishBlock, structureAt } from './sim/structures.ts';
import type { State } from './state.ts';
import { pointerWorld } from './view.ts';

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
    // M means the same whatever is open.
    if (e.code === 'KeyM') {
      say(s, s.sound.toggleMute() ? 'Sound off' : 'Sound on');
      return;
    }
    offer(s, (layer) => layer.key?.(s, e.code));
  });
  window.addEventListener('keyup', (e) => {
    keyUp(s, e.code);
    // Released before the hold completed: it was a tap, so do the usual context action.
    if (e.code === 'KeyF' && endHold(s, 'KeyF')) s.connection.command({ c: 'interact' });
  });
  window.addEventListener('mousemove', (e) => moveMouse(s, e));
  s.dom.canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    moveMouse(s, e);
    // With the hammer in hand, a right click opens its list of pieces, or puts it away.
    if (s.hand === 'hammer') {
      showMenu(s, !s.menu);
      s.sound.play('click');
    }
  });
  s.dom.canvas.addEventListener('mousedown', (e) => {
    moveMouse(s, e);
    s.sound.unlock();
    // With the hammer in hand, the middle button takes down what is under the cursor, or calls off a plan.
    if (e.button === 1 && s.hand === 'hammer' && !s.menu) {
      e.preventDefault();
      const { x, y } = pointerWorld(s);
      const there = structureAt(s.game, x, y);
      if (!there) return;
      s.sound.play(demolishBlock(s.game, there) ? 'error' : 'place');
      s.connection.command({ c: 'demolish', id: there.id });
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
    release(s);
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

/** Act on the holds that have just completed: of F, dock, cast off or jump overboard. */
export function handleHeldKeys(s: State): void {
  for (const _key of completeHolds(s)) {
    if (s.game.character.aboard) s.connection.command({ c: 'hold' });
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
      else s.connection.command({ c: 'act', ref: press.ref, id: press.id });
      break;
    case 'move':
      s.connection.command({ c: 'transfer', structure: press.structure, item: press.item, qty: shift ? press.qty : 1, dir: press.dir });
      break;
    case 'move-all':
      for (const st of press.stacks) s.connection.command({ c: 'transfer', structure: press.structure, item: st.item, qty: st.qty, dir: press.dir });
      break;
  }
  return true;
}
