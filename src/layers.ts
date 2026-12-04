import { attack, closeContainer, showMenu, takeInHand, leaveBuild, openContainer, pickTool, press, putAwayGrenade, readyGrenade, select, startHold } from './actions.ts';
import { TOOL_ORDER } from './render/hud.ts';
import { action as keyAction } from './sim/game.ts';
import { nearContainer } from './sim/structures.ts';
import type { Hand, State } from './state.ts';
import { handsFree, hasGrenade, pick, planAt, pointerWorld } from './view.ts';

// What is in front of the player, the one on top first. A key or a click goes to the first that takes it.

/** One thing that can be in front of the player. Its handlers say whether they took the key or the click. */
export interface Layer {
  active(s: State): boolean;
  key?(s: State, code: string): boolean;
  click?(s: State): boolean;
}

/** Offer something to each active layer, the one on top first, until one takes it. */
export function offer(s: State, take: (layer: Layer) => boolean | undefined): void {
  for (const layer of LAYERS) if (layer.active(s) && take(layer)) return;
}

const containerLayer: Layer = {
  active: (s) => s.container !== null,
  key(s, code) {
    if (code !== 'Escape') return false;
    closeContainer(s);
    return true;
  },
  // With a container open the mouse works the panel, not the fists. In build mode it still plans.
  click: (s) => !s.build,
};

const detailLayer: Layer = {
  active: (s) => s.selected !== null,
  key(s, code) {
    if (code !== 'Escape') return false;
    select(s, null);
    return true;
  },
};

const buildLayer: Layer = {
  active: (s) => s.build !== null,
  // Build mode takes the keys that would otherwise fire guns.
  key(s, code) {
    const digit = /^Digit([1-9])$/.exec(code);
    if (digit) {
      const tool = TOOL_ORDER[Number(digit[1]) - 1];
      if (tool) {
        pickTool(s, tool);
        s.sound.play('click');
      }
      return true;
    }
    if (code === 'KeyQ') pickTool(s, null);
    if (code === 'Escape') {
      leaveBuild(s);
      s.sound.play('click');
    }
    return ['KeyQ', 'KeyE', 'Space', 'Escape'].includes(code);
  },
  click(s) {
    press(s);
    return true;
  },
};

// With the hammer in hand, a click sets out the chosen piece where the mouse is. A right click (see events.ts)
// opens the list of pieces. Escape puts the hammer away.
const hammerLayer: Layer = {
  active: (s) => s.hand === 'hammer',
  key(s, code) {
    if (code !== 'Escape') return false;
    // Escape puts the list away if it is open, and the hammer if not.
    if (s.menu) showMenu(s, false);
    else takeInHand(s, 'weapon');
    s.sound.play('click');
    return true;
  },
  click(s) {
    // A click beside the open list only puts it away.
    if (s.menu) {
      showMenu(s, false);
      return true;
    }
    const { x, y } = pointerWorld(s);
    // The same test the rules will make, so the sound says whether it will take.
    s.sound.play(planAt(s.game, s.piece, x, y).ok ? 'place' : 'error');
    s.net.command({ c: 'place', kind: s.piece, x, y });
    return true;
  },
};

// With a grenade in hand, a click throws it to where the mouse is. G again or Escape puts it away.
const grenadeLayer: Layer = {
  active: (s) => s.grenadeReady,
  key(s, code) {
    if (code !== 'KeyG' && code !== 'Escape') return false;
    putAwayGrenade(s);
    s.sound.play('click');
    return true;
  },
  click(s) {
    // The arm is still recovering from the last one: keep hold of this one.
    if (s.game.character.throwCooldown > 0) {
      s.sound.play('error');
      return true;
    }
    const { x, y } = pointerWorld(s);
    s.net.command({ c: 'throw', x, y });
    putAwayGrenade(s);
    return true;
  },
};

/** The number keys choose what is in hand. */
const HAND_KEYS: Record<string, Hand> = { Digit1: 'weapon', Digit2: 'hammer', Digit3: 'grenade' };

// Tap F for the context action. Hold it at the helm to dock or cast off when a
// harbour allows, and otherwise to jump overboard from anywhere aboard.
const worldLayer: Layer = {
  active: () => true,
  key(s, code) {
    const { game, net, sound } = s;
    const hand = HAND_KEYS[code];
    if (hand) {
      // Only with hands free, and a grenade only if there is one.
      const can = handsFree(s) && (hand !== 'grenade' || hasGrenade(s));
      if (can) takeInHand(s, hand);
      sound.play(can ? 'click' : 'error');
      return true;
    }
    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        if (game.character.atHelm && !game.player.mooring && game.player.sailNotch < 3) sound.play('sail');
        net.command({ c: 'sail', d: 1 });
        break;
      case 'KeyS':
      case 'ArrowDown':
        if (game.character.atHelm && game.player.sailNotch > 0) sound.play('sail');
        net.command({ c: 'sail', d: -1 });
        break;
      case 'KeyQ':
        net.command({ c: 'fire', side: 0 });
        break;
      case 'KeyE':
        net.command({ c: 'fire', side: 1 });
        break;
      case 'Space':
        net.command({ c: 'fire', side: 0 });
        net.command({ c: 'fire', side: 1 });
        break;
      case 'KeyG':
        // Take a grenade in hand, if there is one and somewhere to throw it from. Not in build mode: the mouse is planning.
        if (s.build) break;
        if (hasGrenade(s)) readyGrenade(s);
        sound.play(hasGrenade(s) ? 'click' : 'error');
        break;
      case 'KeyF':
        // Aboard, F waits to see if it is a tap or a hold. In the water there is
        // nothing to hold for, so it acts at once.
        if (game.character.aboard) startHold(s, 'KeyF', performance.now());
        else if (s.container) closeContainer(s);
        else if (nearContainer(game) && !keyAction(game)) {
          openContainer(s);
          sound.play('open');
        } else net.command({ c: 'interact' });
        break;
    }
    return true;
  },
  // A click on something selects it. On empty ground it is a punch (and puts the details away),
  // and on a monster it is both: you swing at it and see how it is doing.
  click(s) {
    const { x, y } = pointerWorld(s);
    const ref = pick(s, x, y);
    select(s, ref);
    if (ref) s.sound.play('click');
    if (!ref || ref.kind === 'monster') attack(s);
    return true;
  },
};

const LAYERS = [containerLayer, detailLayer, buildLayer, hammerLayer, grenadeLayer, worldLayer];
