import { gunsToward } from '../sim/components/guns.ts';
import type { Lot } from '../sim/components/guns.ts';
import { SAIL_NOTCHES } from '../sim/components/sails.ts';
import { def } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { pointerWorld, secondaries } from '../view.ts';

// The strip along the bottom of the screen: which of her guns a click fires and how many are
// loaded, what is left of her hull, and her sails. How it looks is in hud.css.

/** Below this much of her hull, the bar is red. */
const LOW = 0.35;

const percent = (share: number) => `${Math.round(Math.max(0, Math.min(1, share)) * 50) * 2}%`;

const LOT_NAMES: Record<Lot, string> = { gun: 'Guns', tube: 'Torpedoes', rpg: 'RPG' };

/** One lot of guns: its key, its name, and a dot for each gun on the side the cursor is, filled if it is loaded. */
function slot(s: State, lot: Lot, key: string): string {
  const { x, y } = pointerWorld(s);
  const pips = gunsToward(s.me.ship!, x, y, lot).map((g) => `<span class="pip${g.loaded >= 1 ? ' ready' : ''}"></span>`);
  return `<div class="slot${s.firing === lot ? ' chosen' : ''}">${key}${LOT_NAMES[lot]}<span class="pips">${pips.join('')}</span></div>`;
}

/** What the strip reads now, as HTML. Empty while she is sinking, and when the player is at no helm. */
export function stripFor(s: State): string {
  const { ship } = s.me;
  if (!ship || ship.hull.sinking > 0) return '';
  const others = secondaries(s);
  // The keys are only worth showing where there is a choice.
  const guns = others.length ? slot(s, 'gun', '1 ') + others.map((lot) => slot(s, lot, '2 ')).join('') : slot(s, 'gun', '');
  const left = ship.health.hp / def(ship, 'health').max;
  const sails = Array.from({ length: SAIL_NOTCHES }, (_, i) =>
    `<span class="sail${i < ship.sails.notch ? ' ordered' : ''}"><i style="height:${percent(ship.sails.set * SAIL_NOTCHES - i)}"></i></span>`);
  return (
    `<div class="guns">${guns}</div>` +
    `<div class="ship">${ship.hull.aground ? '<span class="aground">Aground</span>' : ''}` +
    `<div class="hull${left < LOW ? ' low' : ''}"><i style="width:${percent(left)}"></i></div><div class="sails">${sails.join('')}</div></div>`
  );
}

/** What each strip is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<HTMLElement, string>();

/** Show the strip as the state has it. */
export function showStrip(strip: HTMLElement, s: State): void {
  const html = stripFor(s);
  if (shown.get(strip) === html) return;
  shown.set(strip, html);
  strip.innerHTML = html;
  strip.hidden = html === '';
}
