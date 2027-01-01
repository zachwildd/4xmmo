import { awaitPrize, chooseGun, goBack, isBuying, keyDown, keyUp, lookAt, moveMouse, openMenu, openTopic, pick, releaseKeys, say, setMuted, showRefit, shutUnitMenu, turnCamera, turnShip, zoomBy } from './actions.ts';
import type { ButtonPress } from './buttons.ts';
import type { Press } from './events.ts';
import { offer } from './layers.ts';
import { step } from './outputs.ts';
import type { Step } from './outputs.ts';
import { purse } from './sim/components/gold.ts';
import type { State } from './state.ts';
import { offered } from './upgrades.ts';
import { pointerWorld } from './view.ts';

// What the keyboard, the mouse and the buttons on screen lead to. Each function here decides
// what was meant, and returns the state that follows and the outputs that go with it.

/** What one thing the player did comes to. */
export function handle(s: State, press: Press): Step {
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
    case 'keyup':
      return step(keyUp(s, press.code));
    case 'mouse':
      return step(moveMouse(s, press.x, press.y));
    case 'click':
      return click(s, press.shift);
    case 'release':
      return offer(s, (layer) => layer.release?.(s));
    case 'rightclick':
      return offer(s, (layer) => layer.rightClick?.(s, press.shift));
    case 'button':
      return pressButton(s, press.press);
    case 'wheel':
      return step(s.refit ? s : zoomBy(s, press.deltaY));
    case 'turn':
      // With the refit screen up it is the ship there that turns.
      return step(s.refit ? turnShip(s, press.dx) : turnCamera(s, press.dx, press.dy));
    case 'blur':
      return step(releaseKeys(s));
  }
}

/** The left button went down on the canvas. */
function click(s: State, shift: boolean): Step {
  // An admin holding T has their ship put where they click.
  if (!s.refit && s.me.ship && s.me.admin && s.keys.has('KeyT')) return step(s, { play: 'click' }, { send: { c: 'teleport', ...pointerWorld(s) } });
  return offer(s, (layer) => layer.click?.(s, shift));
}

/** A button on a unit's menu or on the refit screen was pressed. That screen stays open whatever is bought, and shows it once the server has seen to it. */
function pressButton(s: State, press: ButtonPress): Step {
  switch (press.do) {
    case 'helm':
      return step(shutUnitMenu(s), { play: 'click' }, { send: { c: 'helm', ship: press.ship } });
    case 'menu':
      return step(openMenu(s), { play: 'click' });
    case 'look':
      return step(lookAt(s, press.kind), { play: 'click' });
    case 'open':
      return step(openTopic(s, press.topic), { play: 'click' });
    case 'gun':
      return step(chooseGun(s, press.mount), { play: 'click' });
    case 'pick':
      return step(pick(s, press.id), { play: 'click' });
    case 'back':
      return s.refit?.topic ? step(goBack(s), { play: 'click' }) : step(s);
    case 'shut':
      return step(showRefit(s, false), { play: 'click' });
    case 'buy': {
      if (isBuying(s)) return step(s);
      const card = offered(s);
      if (!card || card.price > purse(s.me)) return step(s, { play: 'error' });
      // One that is owned already is only fitted. It is not shown as something new.
      return step(card.price ? awaitPrize(s, card) : s, { play: 'click' }, ...card.commands.map((send) => ({ send })));
    }
  }
}
