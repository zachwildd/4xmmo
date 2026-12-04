import type { State } from './state.ts';
import { mode } from './view.ts';

// The bar of key hints along the bottom of the screen.

const HELP = {
  ship:
    '<b>W / S</b> raise / lower sails · <b>A / D</b> rudder · <b>Q / E</b> fire port / starboard · ' +
    '<b>Space</b> fire both · <b>F</b> leave the helm · <b>Hold F</b> dock / cast off / jump overboard · <b>Scroll</b> zoom',
  deck: '<b>W A S D</b> walk the deck · <b>F</b> take the helm (at the wheel) · <b>Hold F</b> jump overboard · <b>G</b> grenade · <b>Scroll</b> zoom',
  foot: '<b>W A S D</b> walk / swim · <b>Left click</b> attack toward the cursor · <b>F</b> climb aboard (when beside your ship) · <b>G</b> grenade · <b>Scroll</b> zoom',
};
const BUILD_HELP =
  '<b>1–5</b> pick · <b>Left click</b> place / mark · <b>Drag</b> move the view · <b>Right click</b> cancel a plan · <b>Q</b> empty hand · <b>B / Esc</b> leave build mode · <b>W A S D</b> still move';
const HAMMER_HELP = '<b>Left click</b> build the piece at the cursor · <b>Right click</b> choose a piece · <b>Middle click</b> remove · <b>1</b> or <b>Esc</b> put the hammer away · <b>W A S D</b> still move';
const GRENADE_HELP = '<b>Left click</b> throw the grenade to the cursor · <b>G / Esc</b> put it away · <b>W A S D</b> still move';

/** Show the hints for what the player is doing now. The server decides when you have boarded or taken the helm, so they follow what it says. */
export function showHelp(s: State): void {
  const hands = mode(s.game) === 'ship' ? '' : ' · <b>1 2 3</b> weapon / hammer / grenade';
  const text = s.build ? BUILD_HELP : s.grenadeReady ? GRENADE_HELP : s.hand === 'hammer' ? HAMMER_HELP : HELP[mode(s.game)] + hands + ' · <b>Hold B</b> build · <b>M</b> sound';
  const bar = s.dom.help;
  // The bar remembers what it is showing, so it is only rewritten when that changes.
  if (bar.dataset.shown === text) return;
  bar.dataset.shown = text;
  bar.innerHTML = text.replaceAll(' · ', ' &nbsp;·&nbsp; ');
  bar.hidden = false;
}
