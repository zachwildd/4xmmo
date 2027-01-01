import { messagesFor } from '../src/render/messages.ts';
import { stripFor } from '../src/render/strip.ts';
import { addPlayer, createWorld } from '../src/sim/game.ts';
import type { KindId } from '../src/sim/kinds.ts';
import { defaults } from '../src/state.ts';
import type { State } from '../src/state.ts';
import { textToast, toastFor } from '../src/toasts.ts';

// The strip and the messages on a page of their own, for working on how they look without playing
// the game: the states that are hard to get to in play, side by side. They are built by the same
// functions and styled by the same stylesheet as the game's, and show ships made up here. Open
// /demo/ while `npm run dev` is running. It needs no game server, and is not part of the built
// client. The refit screen has its own page, ship.html.

/** A client's state. The mouse is a little to one side of the ship, so that the guns of that side are the ones shown. */
function made(kind: KindId): State {
  const game = createWorld(1);
  const me = addPlayer(game, 'You', kind);
  me.ship.sails.set = 0.5;
  const s = defaults(game, me.id, { width: 1280, height: 720, dpr: 1 }, 0, true);
  // Pointing away from the middle of the view along the way she faces across.
  const across = me.ship.heading + Math.PI / 2 + s.cam.turn;
  return { ...s, mouse: { x: 640 + Math.cos(across) * 200, y: 360 + Math.sin(across) * 200 } };
}

/** A box with the sea behind it, and the strip and the messages in it as they lie on the game's page. */
function show(name: string, s: State): void {
  const box = document.createElement('div');
  box.className = 'view';
  box.innerHTML = `<div class="strip">${stripFor(s)}</div><div class="messages">${messagesFor(s)}</div>`;
  find('fixed').append(Object.assign(document.createElement('h2'), { textContent: name }), box);
}

const find = (id: string) => document.getElementById(id)!;

// --- The states that are hard to get to --------------------------------------------------
{
  show('Brig', made('brig'));

  const loading = made('galleon');
  loading.me.ship!.guns.mounts.forEach((gun, i) => { if (i % 3) gun.reload = 4; });
  show('Galleon, some guns loading', loading);

  show('Destroyer, torpedoes chosen', { ...made('destroyer'), firing: 'tube' });

  const armed = made('brig');
  armed.me.ship!.guns.mounts.forEach((gun, i) => { if (i === 2 || i === 3) gun.gun = 'rpg'; });
  show('Brig with an RPG each side, chosen', { ...armed, firing: 'rpg' });

  const hurt = made('brig');
  hurt.me.ship!.health.hp = 22;
  hurt.me.ship!.hull.aground = true;
  hurt.me.ship!.sails.notch = 0;
  show('Brig, nearly sunk and aground, with messages', {
    ...hurt,
    toasts: [toastFor({ type: 'broke', what: 'rudder' } as never, 0)!, { ...textToast('+50 gold: your brig carries 450', 0), tone: 'good' }, textToast('Sound off', 0)],
  });
}

// --- What it is all made of --------------------------------------------------------------
{
  const root = Array.from(document.styleSheets).flatMap((sheet) => Array.from(sheet.cssRules)).find((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText === ':root')!;
  for (const name of Array.from(root.style)) {
    if (!name.startsWith('--')) continue;
    const value = root.style.getPropertyValue(name);
    const swatch = document.createElement('span');
    swatch.innerHTML = value.endsWith('px') ? `<span style="font-size:${value};font-weight:600">${name.slice(2)} ${value}</span>` : `<i style="background:${value}"></i>${name.slice(2)}`;
    find('swatches').append(swatch);
  }
}
