import { cancelGestures, completeHolds, endHold, keyDown, keyUp, moveMouse, openContainer, pickPiece, release, say, select, setMuted, showMenu, zoomBy } from './actions.ts';
import { buttonAt } from './buttons.ts';
import type { Button } from './buttons.ts';
import type { Press } from './events.ts';
import { offer } from './layers.ts';
import { step } from './outputs.ts';
import type { Step } from './outputs.ts';
import { buildingAt, demolishBlock } from './sim/components/building.ts';
import type { State } from './state.ts';
import { dueHolds, orderable, pick, pointerWorld } from './view.ts';
import { canAttack } from './sim/orders/attack.ts';
import type { Order } from './sim/components/orders.ts';
import type { AttackOrder } from './sim/orders/attack.ts';
import { canGather } from './sim/orders/gather.ts';
import type { GatherOrder } from './sim/orders/gather.ts';
import { isAboard } from './sim/components/place.ts';

// What the keyboard, the mouse and the buttons on screen lead to. Each function here decides
// what was meant, and returns the state that follows and the outputs that go with it.

/** What one thing the player did comes to. `buttons` is where the HUD last drew its buttons. */
export function handle(s: State, press: Press, buttons: readonly Button[]): Step {
  switch (press.on) {
    case 'key': {
      // A key held down repeats; only its first going down counts.
      const first = !s.keys.has(press.code);
      const down = keyDown(s, press.code);
      if (!first) return step(down);
      // M means the same whatever is open.
      if (press.code === 'KeyM') return step(say(setMuted(down, !s.muted), s.muted ? 'Sound on' : 'Sound off'), { mute: !s.muted });
      return offer(down, (layer) => layer.key?.(down, press.code));
    }
    case 'keyup': {
      const up = keyUp(s, press.code);
      // Released before the hold completed: it was a tap, so do the usual context action.
      if (press.code === 'KeyF' && s.holds.has('KeyF')) return step(endHold(up, 'KeyF'), { send: { c: 'interact' } });
      return step(up);
    }
    case 'mouse':
      return step(moveMouse(s, press.x, press.y));
    case 'click':
      return click(s, press.button, press.shift, buttons);
    case 'release':
      return step(release(s));
    case 'wheel':
      return step(zoomBy(s, press.deltaY));
    case 'blur':
      return step(cancelGestures(s));
  }
}

/** A mouse button went down on the canvas. */
function click(s: State, button: 0 | 1 | 2, shift: boolean, buttons: readonly Button[]): Step {
  if (button === 2) {
    // With the hammer in hand, a right click opens its list of pieces, or puts it away.
    if (s.hand === 'hammer') return step(showMenu(s, !s.menu), { play: 'click' });
    // With a ship of theirs selected, it sends her to where the mouse is, against the ship under it, or to gather the goods under it. With shift, after whatever she has already been told.
    const unit = orderable(s);
    if (!unit) return step(s);
    const { x, y } = pointerWorld(s);
    const under = pick(s, x, y);
    const attack: AttackOrder | null = under?.kind === 'ship' ? { do: 'attack', target: under.id } : null;
    const gather: GatherOrder | null = under?.kind === 'drop' ? { do: 'gather', from: under.id } : null;
    let order: Order = { do: 'move', x, y };
    if (attack && canAttack(s.world, unit, attack)) order = attack;
    if (gather && canGather(s.world, unit, gather)) order = gather;
    return step(s, { play: 'click' }, { send: { c: 'order', unit: unit.id, order, queue: shift } });
  }
  // With the hammer in hand, the middle button takes down what is under the cursor, or calls off a plan.
  if (button === 1) {
    if (s.hand !== 'hammer' || s.menu) return step(s);
    const { x, y } = pointerWorld(s);
    const there = buildingAt(s.world, x, y);
    if (!there) return step(s);
    return step(s, { play: demolishBlock(s.world, there) ? 'error' : 'place' }, { send: { c: 'demolish', id: there.id } });
  }
  // An open panel gets the click first if it lands on one of its buttons, whatever else is going on.
  const pressed = s.selected || s.container || s.menu ? pressButton(s, shift, buttons) : null;
  if (pressed) return step(pressed.state, ...pressed.outputs, { play: 'click' });
  return offer(s, (layer) => layer.click?.(s));
}

/** A click on the HUD: press the button under the mouse, if there is one. Null if the click is not the HUD's. */
function pressButton(s: State, shift: boolean, buttons: readonly Button[]): Step | null {
  const press = buttonAt(buttons, s.mouse.x, s.mouse.y)?.press;
  if (!press) return null;
  switch (press.do) {
    case 'nothing':
      return step(s);
    case 'deselect':
      return step(select(s, null));
    case 'pick-piece':
      return step(pickPiece(s, press.piece));
    case 'act':
      // Opening a container is only a panel on this screen; everything else changes the world.
      if (press.id === 'open') return step(openContainer(s));
      return step(s, { send: { c: 'act', ref: press.ref, id: press.id } });
    case 'move':
      return step(s, { send: { c: 'transfer', building: press.building, item: press.item, qty: shift ? press.qty : 1, dir: press.dir } });
    case 'move-all':
      return step(s, ...press.stacks.map((st) => ({ send: { c: 'transfer', building: press.building, item: st.item, qty: st.qty, dir: press.dir } }) as const));
  }
}

/** Act on the holds that have just completed: of F, dock, cast off or jump overboard. */
export function handleHeldKeys(s: State): Step {
  const due = dueHolds(s);
  if (!due.length) return step(s);
  return step(completeHolds(s), ...(isAboard(s.me.person) ? [{ send: { c: 'hold' } } as const] : []));
}
