import { chooseFiring, goBack, openMenu, openUnitMenu, pressDown, select, showRefit, shutUnitMenu } from './actions.ts';
import { step } from './outputs.ts';
import type { Output, Step } from './outputs.ts';
import type { State } from './state.ts';
import { SAIL_NOTCHES } from './sim/components/sails.ts';
import { orderMeant, ownUnderMouse, pointerWorld, secondaries, underPress } from './view.ts';

// What is in front of the player, the one on top first. A key or a click goes to the first that takes it.

/** One thing that can be in front of the player. A handler returns what the key or click comes to, or null if it is not its to take. */
export interface Layer {
  active(s: State): boolean;
  key?(s: State, code: string): Step | null;
  /** The left button going down, with shift held or not. */
  click?(s: State, shift: boolean): Step | null;
  /** The left button coming up. */
  release?(s: State): Step | null;
  /** A right click, with shift held or not. */
  rightClick?(s: State, shift: boolean): Step | null;
}

/** Offer something to each active layer, the one on top first, until one takes it. If none does, nothing happens. */
export function offer(s: State, take: (layer: Layer) => Step | null | undefined): Step {
  for (const layer of LAYERS) {
    const taken = layer.active(s) ? take(layer) : null;
    if (taken) return taken;
  }
  return step(s);
}

/** The number keys choose what a click fires: 1 is her guns, and 2 her secondary weapon, or the next of them if one is chosen already. */
const FIRING_KEYS = ['Digit1', 'Digit2'];

// With the refit screen up, Escape shuts the list and then the label that is open, then goes back to the menu of
// ships, and then puts the screen away, which R does at once. She can still be steered and her sails
// set behind it, but nothing is fired, since where it would go cannot be seen, and her helm is not left.
const refitLayer: Layer = {
  active: (s) => s.refit !== null,
  key(s, code) {
    if (code === 'Space' || code === 'KeyF' || FIRING_KEYS.includes(code)) return step(s);
    if (code !== 'KeyR' && code !== 'Escape') return null;
    const { topic, menu } = s.refit!;
    const next = code === 'KeyR' || menu ? showRefit(s, false) : topic ? goBack(s) : openMenu(s);
    return step(next, { play: 'click' });
  },
  click: (s) => step(s),
};

/** Carry one notch more sail, or one less. The sails are heard only if there is a notch to go. */
function sail(s: State, d: 1 | -1): Step {
  const { notch } = s.me.ship!.sails;
  const heard: Output[] = (d === 1 ? notch < SAIL_NOTCHES : notch > 0) ? [{ play: 'sail' }] : [];
  return step(s, ...heard, { send: { c: 'sail', d } });
}

// A click fires at the point under the mouse, from every gun of the lot chosen
// that is loaded and can bear on it. 1 chooses her guns. 2 chooses her secondary weapon, her
// torpedoes or her RPGs, and pressed again goes on to the next if she has more than one. This is
// how War Thunder does it: one button fires whichever weapon is selected.
// F leaves the helm, to command from above.
// R opens the refit screen, where her guns and the ship herself are changed. Space fires her secondary weapon at the same
// point without choosing it, and does nothing on a ship that has none. With more than one, it is the one that is chosen, or else the first.
const sailingLayer: Layer = {
  active: (s) => s.me.ship !== null,
  key(s, code) {
    if (FIRING_KEYS.includes(code)) {
      const others = secondaries(s);
      // Her guns are not among the others, so from them this is the first.
      const firing = code === 'Digit1' ? 'gun' : others[(others.indexOf(s.firing) + 1) % others.length];
      return step(firing ? chooseFiring(s, firing) : s, { play: firing ? 'click' : 'error' });
    }
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        return sail(s, 1);
      case 'KeyS':
      case 'ArrowDown':
        return sail(s, -1);
      case 'Space': {
        const others = secondaries(s);
        if (!others.length) return null;
        const { x, y } = pointerWorld(s);
        return step(s, { send: { c: 'fire', x, y, type: others.includes(s.firing) ? s.firing : others[0] } });
      }
      case 'KeyF':
        return step(s, { play: 'click' }, { send: { c: 'helm', ship: null } });
      case 'KeyR': {
        const opened = showRefit(s, true);
        // A ship that is sinking cannot be refitted, and the sound says so.
        return step(opened, { play: opened.refit ? 'open' : 'error' });
      }
    }
    return null;
  },
  click(s) {
    const { x, y } = pointerWorld(s);
    return step(s, { send: s.firing === 'gun' ? { c: 'fire', x, y } : { c: 'fire', x, y, type: s.firing } });
  },
};

// At no helm the player looks on from above and commands. The keys that sail a ship move the view instead,
// which is not done here but for as long as they are held (see panning in view.ts). A click selects the ship of
// theirs that is there, and a drag every one in the box, in place of what was selected, or with shift as well as it. A click on
// open water selects none. A right click on a ship of theirs brings up her menu, and anywhere else gives those
// that are selected an order, in place of the ones they have, or with shift after them (see orderMeant in
// view.ts for which).
const commandLayer: Layer = {
  active: (s) => s.me.ship === null,
  click: (s, shift) => step(pressDown(s, shift)),
  release(s) {
    if (!s.pressed) return null;
    const ids = underPress(s);
    return step(select(s, ids), ...(ids.length ? [{ play: 'click' } as const] : []));
  },
  rightClick(s, shift) {
    const own = ownUnderMouse(s);
    if (own) return step(openUnitMenu(s, own.id), { play: 'open' });
    if (!s.selected.length) return null;
    const order = orderMeant(s);
    return order ? step(s, { play: 'click' }, { send: { c: 'order', units: [...s.selected], order, queue: shift } }) : step(s, { play: 'error' });
  },
};

// A unit's menu is up. Escape shuts it, and so does a click anywhere else, which does what it would have done without it.
// Its buttons are not clicks on the world: see pressButton in handle.ts.
const unitMenuLayer: Layer = {
  active: (s) => s.unitMenu !== null,
  key: (s, code) => (code === 'Escape' ? step(shutUnitMenu(s), { play: 'click' }) : null),
  click: (s, shift) => commandLayer.click!(shutUnitMenu(s), shift),
  rightClick: (s, shift) => commandLayer.rightClick!(shutUnitMenu(s), shift) ?? step(shutUnitMenu(s)),
};

const LAYERS = [refitLayer, sailingLayer, unitMenuLayer, commandLayer];
