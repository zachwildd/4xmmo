import type { ButtonPress } from '../buttons.ts';
import type { Ship } from '../sim/components/hull.ts';
import { kindDef } from '../sim/kinds.ts';
import type { State } from '../state.ts';
import { menuUnit } from '../view.ts';

// The menu that a right click on a unit of the player's brings up where they clicked: what they can
// have that one unit do that is not an order to all that are selected. How it looks is in hud.css.

/** What is on the menu for a unit, from the top. Something only one sort of unit can do is a line here that asks what it is. */
function optionsFor(unit: Ship): { title: string; press: ButtonPress }[] {
  return [
    { title: 'Take the helm', press: { do: 'helm', ship: unit.id } },
  ];
}

/** The menu as HTML, or nothing while it is shut. */
export function unitMenuFor(s: State): string {
  const unit = menuUnit(s);
  if (!unit) return '';
  const { x, y } = s.unitMenu!;
  const buttons = optionsFor(unit).map(({ title, press }) => `<button data-press='${JSON.stringify(press)}'>${title}</button>`);
  return `<div style="--x:${Math.round(x)}px;--y:${Math.round(y)}px"><b>${kindDef(unit.kind).name}</b>${buttons.join('')}</div>`;
}

/** What is showing, so that it is only rewritten when that changes. */
const shown = new WeakMap<HTMLElement, string>();

/** Show the menu as the state has it. */
export function showUnitMenu(el: HTMLElement, s: State): void {
  const html = unitMenuFor(s);
  if (shown.get(el) === html) return;
  shown.set(el, html);
  el.innerHTML = html;
}
